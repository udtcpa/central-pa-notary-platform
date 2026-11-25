package com.centralpanotary.dispatch

import android.app.AlarmManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.content.ContextCompat
import com.centralpanotary.dispatch.core.DeliveryPlan
import com.centralpanotary.dispatch.core.DevicePermissions
import com.centralpanotary.dispatch.core.DevicePresence
import com.centralpanotary.dispatch.core.DispatchSession
import com.centralpanotary.dispatch.core.HeartbeatRequest
import com.centralpanotary.dispatch.core.HubEndpoints
import com.centralpanotary.dispatch.core.SessionEffect
import com.centralpanotary.dispatch.core.actualSurface
import com.centralpanotary.dispatch.core.closeMeansRevoked
import com.centralpanotary.dispatch.core.encodeHeartbeat
import com.centralpanotary.dispatch.core.encodeHello
import com.centralpanotary.dispatch.core.reconnectDelayMillis
import java.time.Instant
import java.util.ArrayDeque
import java.util.concurrent.Executors
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

/**
 * Holds the AlarmHub WebSocket. Acknowledging an alarm only reports status.
 * It does not confirm the appointment.
 */
class AlarmConnectionService : Service() {
    private lateinit var prefs: DispatchPrefs
    private lateinit var credentials: CredentialStore
    private lateinit var store: PersistentAlarmStore
    private lateinit var session: DispatchSession
    private lateinit var http: DeviceHttp
    private lateinit var notifier: AlarmNotifier
    private lateinit var ringer: AlarmRinger
    private lateinit var hub: Handler
    private val hubThread = HandlerThread("alarm-hub")
    private val main = Handler(Looper.getMainLooper())
    private val network = Executors.newSingleThreadExecutor()
    private val unsent = ArrayDeque<Pair<String, String>>()
    private var socket: WebSocket? = null
    private var attempt = 0
    private var stopping = false
    private var heartbeatQueued = false
    private var timeoutRunnable: Runnable? = null
    private var repeatRunnable: Runnable? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun onCreate() {
        super.onCreate()
        prefs = DispatchPrefs(this)
        credentials = CredentialStore(this)
        store = PersistentAlarmStore(this)
        http = DeviceHttp()
        notifier = AlarmNotifier(this)
        notifier.ensureChannels()
        ringer = AlarmRinger(this)
        session = DispatchSession(store = store, initialSettings = prefs.loadSettings())
        hubThread.start()
        hub = Handler(hubThread.looper)
        registerNetwork()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startInForeground()
        if (credentials.read() == null) {
            stopping = true
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        if (intent?.action == DispatchIntents.ACTION_FORGET) {
            forget()
            return START_NOT_STICKY
        }
        onHub {
            ensureSocket()
            when (intent?.action) {
                DispatchIntents.ACTION_ACK -> session.acknowledge(alarmId(intent), presence())
                DispatchIntents.ACTION_SNOOZE -> session.snooze(alarmId(intent), presence())
                DispatchIntents.ACTION_OPEN -> session.open(alarmId(intent), presence())
                DispatchIntents.ACTION_TIMEOUT -> session.timeout(alarmId(intent), presence())
                DispatchIntents.ACTION_LOCAL_TEST -> session.localTest(presence())
                DispatchIntents.ACTION_SNOOZE_DUE -> session.resumeSnooze(alarmId(intent), presence())
                DispatchIntents.ACTION_APPLY_SETTINGS -> {
                    session.configure(prefs.loadSettings())
                    emptyList()
                }
                else -> session.restore(presence())
            }
        }
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        stopping = true
        networkCallback?.let {
            getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(it)
        }
        socket?.cancel()
        ringer.stop()
        network.shutdownNow()
        hubThread.quitSafely()
        super.onDestroy()
    }

    private fun startInForeground() {
        val notification = notifier.statusNotification(prefs.isConnected())
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(
                AlarmNotifier.STATUS_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING,
            )
        } else {
            startForeground(AlarmNotifier.STATUS_ID, notification)
        }
    }

    private fun onHub(block: () -> List<SessionEffect>) {
        hub.post {
            val effects = try {
                block()
            } catch (error: Exception) {
                listOf(SessionEffect.IgnoredFrame(error.message ?: "error"))
            }
            main.post { apply(effects) }
        }
    }

    private fun apply(effects: List<SessionEffect>) {
        for (effect in effects) {
            when (effect) {
                is SessionEffect.Send -> socket?.send(effect.frame)
                is SessionEffect.StartRing -> startRing(effect)
                is SessionEffect.Queued -> notifier.post(
                    AlarmNotifier.notificationId(effect.alarmEventId),
                    notifier.alarmNotification(effect.alarmEventId, effect.title, effect.body, null, false),
                )
                SessionEffect.StopSound -> stopRing()
                is SessionEffect.Report -> enqueueReport(effect.alarmEventId, effect.body)
                is SessionEffect.OpenAdmin -> startActivity(
                    Intent(Intent.ACTION_VIEW, Uri.parse(effect.url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
                is SessionEffect.ScheduleSnooze -> scheduleSnooze(effect.alarmEventId, effect.untilIso)
                SessionEffect.WipeCredential -> forget()
                is SessionEffect.SettingsApplied -> prefs.saveSettings(effect.settings)
                is SessionEffect.IgnoredFrame -> Unit
            }
        }
    }

    private fun startRing(effect: SessionEffect.StartRing) {
        val surface = actualSurface(
            DeliveryPlan(
                audible = true,
                fullScreenIntent = effect.fullScreen,
                showInApp = effect.inApp,
                startConnectionService = false,
            ),
            notifier.fullScreenAllowed(),
        )
        ringer.start(effect.ringtoneUri, effect.vibration, effect.durationSeconds)
        val id = AlarmNotifier.notificationId(effect.alarmEventId)
        notifier.post(
            id,
            notifier.alarmNotification(
                effect.alarmEventId,
                effect.title,
                effect.body,
                effect.adminUrl,
                surface.fullScreen,
            ),
        )
        if (surface.fullScreen || effect.inApp) {
            startActivity(
                Intent(this, AlarmActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    .putExtra(DispatchIntents.EXTRA_ALARM_ID, effect.alarmEventId)
                    .putExtra(DispatchIntents.EXTRA_TITLE, effect.title)
                    .putExtra(DispatchIntents.EXTRA_BODY, effect.body)
                    .putExtra(DispatchIntents.EXTRA_ADMIN_URL, effect.adminUrl),
            )
        }
        armTimeout(effect.alarmEventId, effect.durationSeconds)
        armRepeat(effect)
    }

    private fun stopRing() {
        timeoutRunnable?.let { main.removeCallbacks(it) }
        repeatRunnable?.let { main.removeCallbacks(it) }
        ringer.stop()
    }

    private fun armTimeout(alarmEventId: String, seconds: Int) {
        timeoutRunnable?.let { main.removeCallbacks(it) }
        val run = Runnable {
            onHub { session.timeout(alarmEventId, presence()) }
        }
        timeoutRunnable = run
        main.postDelayed(run, seconds.coerceAtLeast(1) * 1000L)
    }

    private fun armRepeat(effect: SessionEffect.StartRing) {
        repeatRunnable?.let { main.removeCallbacks(it) }
        val interval = effect.repeatIntervalSeconds ?: return
        val run = object : Runnable {
            override fun run() {
                ringer.start(effect.ringtoneUri, effect.vibration, effect.durationSeconds)
                main.postDelayed(this, interval * 1000L)
            }
        }
        repeatRunnable = run
        main.postDelayed(run, interval * 1000L)
    }

    private fun scheduleSnooze(alarmEventId: String, untilIso: String) {
        val trigger = Instant.parse(untilIso).toEpochMilli()
        val pending = PendingIntent.getBroadcast(
            this,
            alarmEventId.hashCode(),
            Intent(this, SnoozeReceiver::class.java).putExtra(DispatchIntents.EXTRA_ALARM_ID, alarmEventId),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val alarms = getSystemService(AlarmManager::class.java)
        if (Build.VERSION.SDK_INT >= 31 && !alarms.canScheduleExactAlarms()) {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending)
        } else {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending)
        }
    }

    private fun enqueueReport(alarmEventId: String, body: String) {
        synchronized(unsent) { unsent.add(alarmEventId to body) }
        flushReports()
    }

    private fun flushReports() {
        val credential = credentials.read() ?: return
        network.execute {
            while (!stopping) {
                val next = synchronized(unsent) { unsent.poll() } ?: return@execute
                try {
                    http.postReport(credential.credential, next.first, next.second)
                } catch (_: Exception) {
                    synchronized(unsent) { unsent.addFirst(next) }
                    return@execute
                }
            }
        }
    }

    private fun ensureSocket() {
        if (stopping || socket != null) return
        val credential = credentials.read() ?: return
        val request = okhttp3.Request.Builder()
            .url(HubEndpoints.hubUrl())
            .header("Authorization", HubEndpoints.authorization(credential.credential))
            .header("Sec-WebSocket-Protocol", HubEndpoints.PROTOCOL)
            .build()
        socket = http.socketClient.newWebSocket(request, listener(credential.deviceId))
    }

    private fun listener(deviceId: String) = object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
            hub.post {
                attempt = 0
                session.connect()
                webSocket.send(encodeHello(deviceId, BuildConfig.VERSION_NAME))
                prefs.setConnected(true)
                main.post { notifier.post(AlarmNotifier.STATUS_ID, notifier.statusNotification(true)) }
                flushReports()
                pullPending()
                sendHeartbeat()
                queueHeartbeat()
            }
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            onHub { session.onHubText(text, presence()) }
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
            webSocket.close(code, null)
            hub.post {
                socket = null
                if (closeMeansRevoked(code)) {
                    val effects = session.onHubText("""{"op":"revoked"}""", presence())
                    main.post { apply(effects) }
                } else {
                    scheduleReconnect()
                }
            }
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
            hub.post {
                socket = null
                val code = response?.code
                if (code == 401 || code == 403) {
                    val effects = session.onHubText("""{"op":"revoked"}""", presence())
                    main.post { apply(effects) }
                } else {
                    scheduleReconnect()
                }
            }
        }
    }

    private fun scheduleReconnect() {
        if (stopping) return
        session.disconnect()
        prefs.setConnected(false)
        main.post { notifier.post(AlarmNotifier.STATUS_ID, notifier.statusNotification(false)) }
        val delay = reconnectDelayMillis(attempt)
        attempt += 1
        hub.postDelayed({ ensureSocket() }, delay)
    }

    private fun pullPending() {
        val credential = credentials.read() ?: return
        network.execute {
            try {
                val body = http.pending(credential.credential)
                onHub { session.reconcilePending(body, presence()) }
            } catch (_: Exception) {
                Unit
            }
        }
    }

    private fun sendHeartbeat() {
        val credential = credentials.read() ?: return
        val json = encodeHeartbeat(
            HeartbeatRequest(BuildConfig.VERSION_NAME, currentPermissions()),
        )
        network.execute {
            try {
                http.heartbeat(credential.credential, json)
            } catch (_: Exception) {
                Unit
            }
        }
    }

    private fun queueHeartbeat() {
        if (heartbeatQueued) return
        heartbeatQueued = true
        hub.postDelayed({
            heartbeatQueued = false
            if (!stopping && credentials.read() != null) {
                sendHeartbeat()
                queueHeartbeat()
            }
        }, 15 * 60 * 1000L)
    }

    private fun currentPermissions(): DevicePermissions {
        val notifications = if (Build.VERSION.SDK_INT >= 33) {
            ContextCompat.checkSelfPermission(this, android.Manifest.permission.POST_NOTIFICATIONS) ==
                android.content.pm.PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        val power = getSystemService(PowerManager::class.java)
        val manager = getSystemService(android.app.NotificationManager::class.java)
        return DevicePermissions(
            notifications = notifications,
            fullScreen = notifier.fullScreenAllowed(),
            batteryExempt = power.isIgnoringBatteryOptimizations(packageName),
            dndOverride = manager.isNotificationPolicyAccessGranted,
            channelImportance = notifier.channelImportance(),
            manufacturer = Build.MANUFACTURER.take(64),
            apiLevel = Build.VERSION.SDK_INT,
        )
    }

    private fun presence(): DevicePresence {
        val power = getSystemService(PowerManager::class.java)
        val keyguard = getSystemService(android.app.KeyguardManager::class.java)
        val app = application as DispatchApp
        return DevicePresence(
            screenOff = !power.isInteractive,
            keyguardLocked = keyguard.isKeyguardLocked,
            appInForeground = app.inForeground,
            connectionServiceRunning = true,
        )
    }

    private fun forget() {
        stopping = true
        socket?.cancel()
        socket = null
        credentials.clear()
        store.clear()
        ringer.stop()
        prefs.setConnected(false)
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun registerNetwork() {
        val connectivity = getSystemService(ConnectivityManager::class.java)
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                hub.post { if (socket == null) ensureSocket() }
            }
        }
        networkCallback = callback
        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        connectivity.registerNetworkCallback(request, callback)
    }

    private fun alarmId(intent: Intent): String =
        intent.getStringExtra(DispatchIntents.EXTRA_ALARM_ID).orEmpty()
}

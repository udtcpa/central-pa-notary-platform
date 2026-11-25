package com.centralpanotary.dispatch

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.centralpanotary.dispatch.core.AdminCopy

class AlarmNotifier(private val context: Context) {
    private val notifications = context.getSystemService(NotificationManager::class.java)

    fun ensureChannels() {
        val status = NotificationChannel(
            STATUS_CHANNEL,
            context.getString(R.string.status_channel),
            NotificationManager.IMPORTANCE_LOW,
        )
        val alarm = NotificationChannel(
            ALARM_CHANNEL,
            context.getString(R.string.alarm_channel),
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            setSound(null, null)
            enableVibration(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        notifications.createNotificationChannel(status)
        notifications.createNotificationChannel(alarm)
    }

    fun channelImportance(): Int = notifications.getNotificationChannel(ALARM_CHANNEL)?.importance ?: 0

    fun fullScreenAllowed(): Boolean =
        if (Build.VERSION.SDK_INT >= 34) notifications.canUseFullScreenIntent() else true

    fun statusNotification(connected: Boolean): Notification {
        val text = context.getString(if (connected) R.string.listening else R.string.reconnecting)
        val open = PendingIntent.getActivity(
            context,
            1,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(context, STATUS_CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.app_name))
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build()
    }

    fun alarmNotification(
        alarmEventId: String,
        title: String,
        body: String,
        adminUrl: String?,
        fullScreen: Boolean,
    ): Notification {
        val activity = alarmIntent(alarmEventId, title, body, adminUrl)
        val content = PendingIntent.getActivity(
            context,
            alarmEventId.hashCode(),
            activity,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = NotificationCompat.Builder(context, ALARM_CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText("$body\n\n${AdminCopy.ACK_DOES_NOT_CONFIRM}"))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(content)
            .setOngoing(true)
            .setAutoCancel(false)
        if (fullScreen) {
            builder.setFullScreenIntent(content, true)
        }
        return builder.build()
    }

    fun post(id: Int, notification: Notification) {
        notifications.notify(id, notification)
    }

    fun cancel(id: Int) {
        notifications.cancel(id)
    }

    private fun alarmIntent(alarmEventId: String, title: String, body: String, adminUrl: String?): Intent =
        Intent(context, AlarmActivity::class.java)
            .putExtra(DispatchIntents.EXTRA_ALARM_ID, alarmEventId)
            .putExtra(DispatchIntents.EXTRA_TITLE, title)
            .putExtra(DispatchIntents.EXTRA_BODY, body)
            .putExtra(DispatchIntents.EXTRA_ADMIN_URL, adminUrl)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

    companion object {
        const val STATUS_CHANNEL = "cpn_dispatch_status"
        const val ALARM_CHANNEL = "cpn_dispatch_alarm"
        const val STATUS_ID = 1

        fun notificationId(alarmEventId: String): Int = 10_000 + (alarmEventId.hashCode() and 0x0FFF)
    }
}

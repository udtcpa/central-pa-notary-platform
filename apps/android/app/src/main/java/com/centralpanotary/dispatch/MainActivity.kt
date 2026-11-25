package com.centralpanotary.dispatch

import android.content.Intent
import android.media.AudioManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.centralpanotary.dispatch.core.AdminCopy
import com.centralpanotary.dispatch.core.AlarmMode
import com.centralpanotary.dispatch.core.alarmVolumeWarning
import com.centralpanotary.dispatch.databinding.ActivityMainBinding

class MainActivity : AppCompatActivity() {
    private lateinit var binding: ActivityMainBinding
    private lateinit var prefs: DispatchPrefs
    private lateinit var credentials: CredentialStore
    private var rendering = false

    private val ringtone = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val uri = result.data?.let { data ->
            if (Build.VERSION.SDK_INT >= 33) {
                data.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                data.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI)
            }
        }
        val next = prefs.loadSettings().copy(ringtoneUri = uri?.toString())
        prefs.saveSettings(next)
        pushSettings()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        credentials = CredentialStore(this)
        if (credentials.read() == null) {
            startActivity(Intent(this, EnrollmentActivity::class.java))
            finish()
            return
        }
        prefs = DispatchPrefs(this)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        binding.disclaimer.text = AdminCopy.ACK_DOES_NOT_CONFIRM
        binding.limits.text = AdminCopy.CANNOT_OVERRIDE
        binding.volume.text = AdminCopy.VOLUME
        binding.enabled.setOnCheckedChangeListener { _, _ -> saveFromUi() }
        binding.mode.setOnCheckedChangeListener { _, _ -> saveFromUi() }
        binding.quiet.setOnCheckedChangeListener { _, _ -> saveFromUi() }
        binding.vibration.setOnCheckedChangeListener { _, _ -> saveFromUi() }
        binding.durationSeconds.setOnFocusChangeListener { _, hasFocus -> if (!hasFocus) saveFromUi() }
        binding.snoozeMinutes.setOnFocusChangeListener { _, hasFocus -> if (!hasFocus) saveFromUi() }
        binding.ringtone.setOnClickListener { pickRingtone() }
        binding.testAlarm.setOnClickListener {
            ContextCompat.startForegroundService(
                this,
                Intent(this, AlarmConnectionService::class.java).setAction(DispatchIntents.ACTION_LOCAL_TEST),
            )
        }
        binding.history.setOnClickListener { startActivity(Intent(this, HistoryActivity::class.java)) }
        binding.fullScreen.setOnClickListener { openFullScreenSettings() }
        binding.forget.setOnClickListener { confirmForget() }
    }

    override fun onResume() {
        super.onResume()
        if (credentials.read() == null) {
            startActivity(Intent(this, EnrollmentActivity::class.java))
            finish()
            return
        }
        ContextCompat.startForegroundService(this, Intent(this, AlarmConnectionService::class.java))
        render()
    }

    private fun render() {
        rendering = true
        val settings = prefs.loadSettings()
        binding.enabled.isChecked = settings.enabled
        binding.modeAll.isChecked = settings.mode == AlarmMode.ALL
        binding.modeAsap.isChecked = settings.mode == AlarmMode.ASAP_ONLY
        binding.quiet.isChecked = settings.quietMode
        binding.vibration.isChecked = settings.vibration
        if (!binding.durationSeconds.hasFocus()) {
            binding.durationSeconds.setText(settings.alarmDurationSeconds?.toString().orEmpty())
        }
        if (!binding.snoozeMinutes.hasFocus()) {
            binding.snoozeMinutes.setText(settings.snoozeMinutes?.toString().orEmpty())
        }
        val audio = getSystemService(AudioManager::class.java)
        val warning = alarmVolumeWarning(
            audio.getStreamVolume(AudioManager.STREAM_ALARM),
            audio.getStreamMaxVolume(AudioManager.STREAM_ALARM),
        )
        binding.volume.text = warning ?: AdminCopy.VOLUME
        binding.connection.text = if (prefs.isConnected()) {
            getString(R.string.listening)
        } else {
            getString(R.string.reconnecting)
        }
        val showFullScreen = Build.VERSION.SDK_INT >= 34 &&
            !getSystemService(android.app.NotificationManager::class.java).canUseFullScreenIntent()
        binding.fullScreen.visibility = if (showFullScreen) View.VISIBLE else View.GONE
        val device = credentials.read()
        binding.deviceSummary.text = device?.let {
            "This phone is ${it.label.ifBlank { it.deviceId }}. Revoke it from the admin dashboard to stop alarms on the server."
        }.orEmpty()
        rendering = false
    }

    private fun saveFromUi() {
        if (rendering) return
        val current = prefs.loadSettings()
        val next = current.copy(
            enabled = binding.enabled.isChecked,
            mode = if (binding.modeAsap.isChecked) AlarmMode.ASAP_ONLY else AlarmMode.ALL,
            quietMode = binding.quiet.isChecked,
            vibration = binding.vibration.isChecked,
            alarmDurationSeconds = binding.durationSeconds.text?.toString()?.toIntOrNull(),
            snoozeMinutes = binding.snoozeMinutes.text?.toString()?.toIntOrNull(),
        )
        prefs.saveSettings(next)
        pushSettings()
    }

    private fun pushSettings() {
        startService(
            Intent(this, AlarmConnectionService::class.java).setAction(DispatchIntents.ACTION_APPLY_SETTINGS),
        )
    }

    private fun pickRingtone() {
        val existing = prefs.loadSettings().ringtoneUri?.let(Uri::parse)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
        val intent = Intent(RingtoneManager.ACTION_RINGTONE_PICKER)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALARM)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, existing)
        ringtone.launch(intent)
    }

    private fun openFullScreenSettings() {
        if (Build.VERSION.SDK_INT >= 34) {
            startActivity(
                Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT)
                    .setData(Uri.parse("package:$packageName")),
            )
        }
    }

    private fun confirmForget() {
        AlertDialog.Builder(this)
            .setTitle(R.string.forget)
            .setMessage("This phone stops listening. The admin dashboard can revoke the device so the server stops sending alarms. Requests already stored are not deleted.")
            .setPositiveButton(R.string.forget) { _, _ ->
                startService(
                    Intent(this, AlarmConnectionService::class.java).setAction(DispatchIntents.ACTION_FORGET),
                )
                startActivity(Intent(this, EnrollmentActivity::class.java))
                finish()
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }
}

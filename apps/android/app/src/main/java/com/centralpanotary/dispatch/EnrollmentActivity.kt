package com.centralpanotary.dispatch

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.centralpanotary.dispatch.core.AdminCopy
import com.centralpanotary.dispatch.core.DeviceGuidance
import com.centralpanotary.dispatch.core.EnrollBlock
import com.centralpanotary.dispatch.core.EnrollmentBlocked
import com.centralpanotary.dispatch.core.EnrollmentFacts
import com.centralpanotary.dispatch.core.decideEnrollment
import com.centralpanotary.dispatch.core.enrollmentJson
import com.centralpanotary.dispatch.core.isOnePlus
import com.centralpanotary.dispatch.databinding.ActivityEnrollmentBinding

class EnrollmentActivity : AppCompatActivity() {
    private lateinit var binding: ActivityEnrollmentBinding
    private lateinit var prefs: DispatchPrefs
    private lateinit var credentials: CredentialStore
    private val http = DeviceHttp()
    private var enrolling = false
    private var rendering = false

    private val notifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        render()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        credentials = CredentialStore(this)
        if (credentials.read() != null) {
            openMain()
            return
        }
        prefs = DispatchPrefs(this)
        binding = ActivityEnrollmentBinding.inflate(layoutInflater)
        setContentView(binding.root)
        binding.limits.text = AdminCopy.CANNOT_OVERRIDE
        binding.deviceLabel.setText("${Build.MANUFACTURER} ${Build.MODEL}".trim())
        binding.allowBattery.setOnClickListener { requestBatteryExemption() }
        binding.allowNotifications.setOnClickListener {
            if (Build.VERSION.SDK_INT >= 33) {
                notifications.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
        binding.autoLaunch.setOnCheckedChangeListener { _, checked ->
            if (rendering) return@setOnCheckedChangeListener
            prefs.setAutoLaunchAcknowledged(checked)
            render()
        }
        val watcher = object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) = render()
        }
        binding.enrollmentCode.addTextChangedListener(watcher)
        binding.enroll.setOnClickListener { enroll() }
    }

    override fun onResume() {
        super.onResume()
        if (credentials.read() != null) {
            openMain()
            return
        }
        render()
    }

    private fun render() {
        rendering = true
        val facts = facts()
        val decision = decideEnrollment(facts)
        binding.guidanceTitle.text = decision.guidance.title
        binding.guidanceBody.text = decision.guidance.body
        binding.guidanceSteps.text = when (val guidance = decision.guidance) {
            is DeviceGuidance.OnePlus -> guidance.steps.joinToString("\n\n")
            else -> ""
        }
        binding.autoLaunch.visibility = if (isOnePlus(Build.MANUFACTURER)) View.VISIBLE else View.GONE
        binding.autoLaunch.isChecked = prefs.autoLaunchAcknowledged()
        val exempt = facts.batteryExempt
        binding.batteryStatus.text = if (exempt) {
            "Battery optimization is off for this app."
        } else {
            "Battery optimization exemption is required before enrollment."
        }
        binding.allowBattery.visibility = if (exempt) View.GONE else View.VISIBLE
        val notificationsGranted = facts.notificationsGranted
        binding.notificationStatus.text = if (notificationsGranted) {
            "Notifications are allowed."
        } else {
            "Notifications are required so the alarm can appear."
        }
        binding.allowNotifications.visibility = if (notificationsGranted) View.GONE else View.VISIBLE
        binding.enroll.isEnabled = decision.allowed && !enrolling
        if (!enrolling) {
            binding.error.text = decision.blocks.joinToString("\n") { blockLabel(it) }
        }
        rendering = false
    }

    private fun facts(): EnrollmentFacts {
        val power = getSystemService(PowerManager::class.java)
        val notificationsGranted = if (Build.VERSION.SDK_INT >= 33) {
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
                android.content.pm.PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        return EnrollmentFacts(
            batteryExempt = power.isIgnoringBatteryOptimizations(packageName),
            manufacturer = Build.MANUFACTURER,
            model = Build.MODEL,
            autoLaunchAcknowledged = prefs.autoLaunchAcknowledged(),
            notificationsGranted = notificationsGranted,
            enrollmentCode = binding.enrollmentCode.text?.toString().orEmpty(),
        )
    }

    private fun requestBatteryExemption() {
        val request = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
            .setData(Uri.parse("package:$packageName"))
        try {
            startActivity(request)
        } catch (_: Exception) {
            startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
    }

    private fun enroll() {
        val facts = facts()
        val label = binding.deviceLabel.text?.toString().orEmpty()
        val json = try {
            enrollmentJson(facts, label, BuildConfig.VERSION_NAME, Build.VERSION.RELEASE)
        } catch (blocked: EnrollmentBlocked) {
            binding.error.text = blocked.blocks.joinToString("\n") { blockLabel(it) }
            return
        }
        enrolling = true
        binding.enroll.isEnabled = false
        binding.error.text = ""
        Thread {
            try {
                val response = http.enroll(json)
                runOnUiThread {
                    credentials.save(response.deviceId, response.deviceCredential, label.ifBlank { Build.MODEL })
                    prefs.saveSettings(response.settings)
                    ContextCompat.startForegroundService(this, Intent(this, AlarmConnectionService::class.java))
                    openMain()
                }
            } catch (_: Exception) {
                runOnUiThread {
                    enrolling = false
                    binding.error.text = "Enrollment failed. Check the code and try again."
                    render()
                }
            }
        }.start()
    }

    private fun openMain() {
        startActivity(Intent(this, MainActivity::class.java))
        finish()
    }

    private fun blockLabel(block: EnrollBlock): String = when (block) {
        EnrollBlock.BATTERY_EXEMPTION -> "Allow unrestricted battery use before enrollment."
        EnrollBlock.ONEPLUS_AUTOLAUNCH_ACK -> "Confirm Auto-launch before enrollment."
        EnrollBlock.NOTIFICATIONS -> "Allow notifications before enrollment."
        EnrollBlock.CODE_TOO_SHORT -> "Enter the enrollment code from the admin dashboard."
    }
}

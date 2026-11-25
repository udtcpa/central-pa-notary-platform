package com.centralpanotary.dispatch

import android.content.Intent
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.centralpanotary.dispatch.core.AdminCopy
import com.centralpanotary.dispatch.databinding.ActivityAlarmBinding

class AlarmActivity : AppCompatActivity() {
    private lateinit var binding: ActivityAlarmBinding

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setShowWhenLocked(true)
        setTurnScreenOn(true)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        binding = ActivityAlarmBinding.inflate(layoutInflater)
        setContentView(binding.root)
        binding.disclaimer.text = AdminCopy.ACK_DOES_NOT_CONFIRM
        render(intent)
        binding.acknowledge.setOnClickListener { send(DispatchIntents.ACTION_ACK) }
        binding.snooze.setOnClickListener { send(DispatchIntents.ACTION_SNOOZE) }
        binding.open.setOnClickListener { send(DispatchIntents.ACTION_OPEN) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        render(intent)
    }

    private fun render(intent: Intent) {
        binding.title.text = intent.getStringExtra(DispatchIntents.EXTRA_TITLE) ?: getString(R.string.app_name)
        binding.body.text = intent.getStringExtra(DispatchIntents.EXTRA_BODY).orEmpty()
        val admin = intent.getStringExtra(DispatchIntents.EXTRA_ADMIN_URL)
        binding.open.visibility = if (admin.isNullOrBlank()) View.GONE else View.VISIBLE
    }

    private fun send(action: String) {
        val id = intent.getStringExtra(DispatchIntents.EXTRA_ALARM_ID).orEmpty()
        ContextCompat.startForegroundService(
            this,
            Intent(this, AlarmConnectionService::class.java)
                .setAction(action)
                .putExtra(DispatchIntents.EXTRA_ALARM_ID, id),
        )
        finish()
    }
}

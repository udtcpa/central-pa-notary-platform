package com.centralpanotary.dispatch

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
            intent.action != Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            return
        }
        if (CredentialStore(context).read() == null) return
        ContextCompat.startForegroundService(
            context,
            Intent(context, AlarmConnectionService::class.java),
        )
    }
}

class SnoozeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(DispatchIntents.EXTRA_ALARM_ID) ?: return
        ContextCompat.startForegroundService(
            context,
            Intent(context, AlarmConnectionService::class.java)
                .setAction(DispatchIntents.ACTION_SNOOZE_DUE)
                .putExtra(DispatchIntents.EXTRA_ALARM_ID, id),
        )
    }
}

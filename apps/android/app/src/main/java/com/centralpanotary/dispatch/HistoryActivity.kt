package com.centralpanotary.dispatch

import android.os.Bundle
import android.view.View
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.centralpanotary.dispatch.core.alarmBody
import com.centralpanotary.dispatch.core.alarmTitle
import com.centralpanotary.dispatch.databinding.ActivityHistoryBinding

class HistoryActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val binding = ActivityHistoryBinding.inflate(layoutInflater)
        setContentView(binding.root)
        val alarms = PersistentAlarmStore(this).all().sortedByDescending { it.event.createdAt }
        binding.empty.visibility = if (alarms.isEmpty()) View.VISIBLE else View.GONE
        for (alarm in alarms) {
            val row = TextView(this)
            row.text = "${alarmTitle(alarm.event)}\n${alarmBody(alarm.event)}\n${alarm.event.createdAt}"
            row.textSize = 16f
            row.setPadding(0, 24, 0, 24)
            binding.list.addView(row)
        }
    }
}

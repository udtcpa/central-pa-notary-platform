package com.centralpanotary.dispatch.core

import kotlinx.serialization.builtins.ListSerializer

interface AlarmStore {
    fun get(id: String): StoredAlarm?

    fun put(alarm: StoredAlarm)

    fun all(): List<StoredAlarm>

    fun clear()
}

class MemoryAlarmStore : AlarmStore {
    private val map = linkedMapOf<String, StoredAlarm>()

    override fun get(id: String): StoredAlarm? = map[id]

    override fun put(alarm: StoredAlarm) {
        map[alarm.event.alarmEventId] = alarm
    }

    override fun all(): List<StoredAlarm> = map.values.toList()

    override fun clear() {
        map.clear()
    }
}

fun exportAlarms(alarms: List<StoredAlarm>): String =
    apiJson.encodeToString(ListSerializer(StoredAlarm.serializer()), alarms)

fun importAlarms(json: String): List<StoredAlarm> =
    apiJson.decodeFromString(ListSerializer(StoredAlarm.serializer()), json)

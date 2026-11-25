package com.centralpanotary.dispatch

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKeys
import com.centralpanotary.dispatch.core.AlarmSettings
import com.centralpanotary.dispatch.core.AlarmStore
import com.centralpanotary.dispatch.core.StoredAlarm
import com.centralpanotary.dispatch.core.apiJson
import com.centralpanotary.dispatch.core.exportAlarms
import com.centralpanotary.dispatch.core.importAlarms
import kotlinx.serialization.encodeToString

class CredentialStore(context: Context) {
    private val prefs: SharedPreferences

    init {
        val masterKeyAlias = MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC)
        prefs = EncryptedSharedPreferences.create(
            "cpn_device_credential",
            masterKeyAlias,
            context,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    fun save(deviceId: String, credential: String, label: String) {
        prefs.edit()
            .putString(KEY_ID, deviceId)
            .putString(KEY_CREDENTIAL, credential)
            .putString(KEY_LABEL, label)
            .apply()
    }

    fun read(): DeviceCredential? {
        val id = prefs.getString(KEY_ID, null) ?: return null
        val credential = prefs.getString(KEY_CREDENTIAL, null) ?: return null
        val label = prefs.getString(KEY_LABEL, null).orEmpty()
        return DeviceCredential(id, credential, label)
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    private companion object {
        const val KEY_ID = "device_id"
        const val KEY_CREDENTIAL = "device_credential"
        const val KEY_LABEL = "label"
    }
}

data class DeviceCredential(val deviceId: String, val credential: String, val label: String)

class DispatchPrefs(context: Context) {
    private val prefs = context.getSharedPreferences("cpn_dispatch", Context.MODE_PRIVATE)

    fun loadSettings(): AlarmSettings {
        val raw = prefs.getString(KEY_SETTINGS, null) ?: return AlarmSettings()
        return try {
            apiJson.decodeFromString(AlarmSettings.serializer(), raw)
        } catch (_: Exception) {
            AlarmSettings()
        }
    }

    fun saveSettings(settings: AlarmSettings) {
        prefs.edit().putString(KEY_SETTINGS, apiJson.encodeToString(settings)).apply()
    }

    fun setConnected(connected: Boolean) {
        prefs.edit().putBoolean(KEY_CONNECTED, connected).apply()
    }

    fun isConnected(): Boolean = prefs.getBoolean(KEY_CONNECTED, false)

    fun setAutoLaunchAcknowledged(value: Boolean) {
        prefs.edit().putBoolean(KEY_AUTOLAUNCH, value).apply()
    }

    fun autoLaunchAcknowledged(): Boolean = prefs.getBoolean(KEY_AUTOLAUNCH, false)

    fun listen(listener: SharedPreferences.OnSharedPreferenceChangeListener) {
        prefs.registerOnSharedPreferenceChangeListener(listener)
    }

    fun unlisten(listener: SharedPreferences.OnSharedPreferenceChangeListener) {
        prefs.unregisterOnSharedPreferenceChangeListener(listener)
    }

    private companion object {
        const val KEY_SETTINGS = "settings"
        const val KEY_CONNECTED = "connected"
        const val KEY_AUTOLAUNCH = "auto_launch_ack"
    }
}

class PersistentAlarmStore(context: Context) : AlarmStore {
    private val prefs = context.getSharedPreferences("cpn_alarms", Context.MODE_PRIVATE)
    private val map = linkedMapOf<String, StoredAlarm>()
    private val lock = Any()

    init {
        val raw = prefs.getString(KEY, null)
        if (raw != null) {
            try {
                importAlarms(raw).forEach { map[it.event.alarmEventId] = it }
            } catch (_: Exception) {
                map.clear()
            }
        }
    }

    override fun get(id: String): StoredAlarm? = synchronized(lock) { map[id] }

    override fun put(alarm: StoredAlarm) {
        synchronized(lock) {
            map[alarm.event.alarmEventId] = alarm
            persist()
        }
    }

    override fun all(): List<StoredAlarm> = synchronized(lock) { map.values.toList() }

    override fun clear() {
        synchronized(lock) {
            map.clear()
            prefs.edit().remove(KEY).apply()
        }
    }

    private fun persist() {
        prefs.edit().putString(KEY, exportAlarms(map.values.toList())).apply()
    }

    private companion object {
        const val KEY = "alarms"
    }
}

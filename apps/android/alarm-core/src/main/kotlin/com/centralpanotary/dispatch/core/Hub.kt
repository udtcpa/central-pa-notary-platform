package com.centralpanotary.dispatch.core

import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/**
 * AlarmHub is a Cloudflare Durable Object WebSocket. The phone keeps one connection open.
 * There is no Firebase Cloud Messaging client and no FCM token.
 */
object HubEndpoints {
    const val API_HOST = "book.centralpanotary.com"
    const val ADMIN_HOST = "app.centralpanotary.com"
    const val HUB_PATH = "/api/device/alarm-hub"
    const val PROTOCOL = "cpn.alarm-hub.v1"
    const val AUTH_SCHEME = "Bearer"
    const val FOREGROUND_SERVICE_TYPE = "remoteMessaging"

    fun restBase(host: String = API_HOST): String = "https://$host"

    fun hubUrl(host: String = API_HOST): String = "wss://$host$HUB_PATH"

    fun authorization(credential: String): String = "$AUTH_SCHEME $credential"

    fun adminRequestUrl(requestId: String): String = "https://$ADMIN_HOST/requests/$requestId"
}

object DevicePaths {
    const val ENROLL = "/api/device/enroll"
    const val HEARTBEAT = "/api/device/heartbeat"
    const val SETTINGS = "/api/device/settings"
    const val PENDING = "/api/device/alerts/pending"

    fun report(alarmEventId: String): String = "/api/device/alerts/$alarmEventId/reports"

    fun requestCard(requestId: String): String = "/api/device/requests/$requestId"
}

data class OutboundCall(val method: String, val path: String, val body: String?)

/** True when a call would create or change an appointment. The alarm client must never do that. */
fun mutatesAppointment(call: OutboundCall): Boolean {
    if (call.path.startsWith("/api/public/requests")) return true
    if (call.path.startsWith("/api/admin/")) return true
    if (call.path.contains("/actions")) return true
    if (call.method == "POST" && call.path == "/api/public/requests") return true
    return false
}

sealed class HubInbound {
    data class Welcome(
        val serverTime: String,
        val settings: AlarmSettings?,
        val pending: List<AlarmEvent>,
    ) : HubInbound()

    data class Alarm(val event: AlarmEvent) : HubInbound()

    data class Ping(val id: String) : HubInbound()

    data class Settings(val settings: AlarmSettings) : HubInbound()

    data object Revoked : HubInbound()

    data object Ignored : HubInbound()
}

fun encodeHello(deviceId: String, appVersion: String): String = buildJsonObject {
    put("op", "hello")
    put("device_id", deviceId)
    put("app_version", appVersion)
    put("protocol", HubEndpoints.PROTOCOL)
}.toString()

fun encodePong(id: String): String = buildJsonObject {
    put("op", "pong")
    put("id", id)
}.toString()

fun parseHub(frame: String): HubInbound {
    val obj = apiJson.parseToJsonElement(frame).jsonObject
    val op = obj.string("op") ?: throw IllegalArgumentException("missing op")
    return when (op) {
        "alarm" -> HubInbound.Alarm(
            apiJson.decodeFromJsonElement(AlarmEvent.serializer(), obj.require("event")),
        )
        "welcome" -> HubInbound.Welcome(
            serverTime = obj.string("server_time") ?: throw IllegalArgumentException("missing server_time"),
            settings = obj["settings"]?.takeUnless { it is JsonNull }?.let {
                apiJson.decodeFromJsonElement(AlarmSettings.serializer(), it)
            },
            pending = obj["pending"]?.let { element ->
                if (element is JsonNull) {
                    emptyList()
                } else {
                    element.jsonArray.map {
                        apiJson.decodeFromJsonElement(AlarmEvent.serializer(), it)
                    }
                }
            } ?: emptyList(),
        )
        "ping" -> HubInbound.Ping(obj.string("id") ?: throw IllegalArgumentException("missing ping id"))
        "settings" -> HubInbound.Settings(
            apiJson.decodeFromJsonElement(AlarmSettings.serializer(), obj.require("settings")),
        )
        "revoked" -> HubInbound.Revoked
        else -> HubInbound.Ignored
    }
}

fun parsePending(body: String): PendingResponse = apiJson.decodeFromString(PendingResponse.serializer(), body)

fun encodeHeartbeat(request: HeartbeatRequest): String = apiJson.encodeToString(request)

/** Close codes that mean the credential is no longer valid. Anything else should reconnect. */
fun closeMeansRevoked(code: Int): Boolean = code == 4401 || code == 4403 || code == 1008

/** Backoff for a dropped AlarmHub socket. Capped so a long outage still retries. */
fun reconnectDelayMillis(attempt: Int): Long {
    val shift = attempt.coerceIn(0, 5)
    return (1_000L shl shift).coerceAtMost(30_000L)
}

private fun JsonObject.require(name: String) =
    this[name] ?: throw IllegalArgumentException("missing $name")

private fun JsonObject.string(name: String): String? = this[name]?.jsonPrimitive?.content

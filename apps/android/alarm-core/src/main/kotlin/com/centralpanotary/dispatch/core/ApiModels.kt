package com.centralpanotary.dispatch.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** JSON used for the device REST API and AlarmHub text frames. Unknown fields are ignored. */
val apiJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    encodeDefaults = true
}

@Serializable
enum class AlarmMode {
    @SerialName("all") ALL,
    @SerialName("asap_only") ASAP_ONLY,
}

@Serializable
enum class AlarmType {
    @SerialName("new_request") NEW_REQUEST,
    @SerialName("realert") REALERT,
    @SerialName("test") TEST,
}

@Serializable
enum class AlarmPriority {
    @SerialName("asap") ASAP,
    @SerialName("normal") NORMAL,
}

@Serializable
enum class AlarmStatus {
    @SerialName("sent") SENT,
    @SerialName("delivered") DELIVERED,
    @SerialName("rang") RANG,
    @SerialName("suppressed_mode") SUPPRESSED_MODE,
    @SerialName("suppressed_disabled") SUPPRESSED_DISABLED,
    @SerialName("stale") STALE,
    @SerialName("snoozed") SNOOZED,
    @SerialName("timed_out") TIMED_OUT,
    @SerialName("acknowledged") ACKNOWLEDGED,
    @SerialName("opened") OPENED,
}

/** Statuses the device is allowed to report. There is no appointment status in this set. */
@Serializable
enum class ReportStatus {
    @SerialName("delivered") DELIVERED,
    @SerialName("rang") RANG,
    @SerialName("suppressed_mode") SUPPRESSED_MODE,
    @SerialName("suppressed_disabled") SUPPRESSED_DISABLED,
    @SerialName("stale") STALE,
    @SerialName("snoozed") SNOOZED,
    @SerialName("timed_out") TIMED_OUT,
    @SerialName("acknowledged") ACKNOWLEDGED,
    @SerialName("opened") OPENED,
}

fun reportRank(status: ReportStatus): Int = when (status) {
    ReportStatus.DELIVERED -> 1
    ReportStatus.RANG,
    ReportStatus.SUPPRESSED_MODE,
    ReportStatus.SUPPRESSED_DISABLED,
    ReportStatus.STALE,
    -> 2
    ReportStatus.SNOOZED -> 3
    ReportStatus.TIMED_OUT -> 4
    ReportStatus.ACKNOWLEDGED -> 5
    ReportStatus.OPENED -> 6
}

@Serializable
enum class ServiceType {
    @SerialName("mobile") MOBILE,
    @SerialName("public_meetup") PUBLIC_MEETUP,
    @SerialName("ultimate_detailing") ULTIMATE_DETAILING,
    @SerialName("ron") RON,
}

@Serializable
enum class TimingType {
    @SerialName("asap") ASAP,
    @SerialName("already_here") ALREADY_HERE,
    @SerialName("later_today") LATER_TODAY,
    @SerialName("future") FUTURE,
}

fun serviceLabel(type: ServiceType): String = when (type) {
    ServiceType.MOBILE -> "Mobile notary"
    ServiceType.PUBLIC_MEETUP -> "Public meetup"
    ServiceType.ULTIMATE_DETAILING -> "Ultimate Detailing"
    ServiceType.RON -> "Remote online notarization"
}

fun timingLabel(type: TimingType): String = when (type) {
    TimingType.ASAP -> "ASAP"
    TimingType.ALREADY_HERE -> "Already here"
    TimingType.LATER_TODAY -> "Later today"
    TimingType.FUTURE -> "Future"
}

/**
 * Numeric defaults when alarm settings omit them (spec Q-ALARM-1).
 * The server stores NULL to mean "use the app default".
 */
object AlarmDefaults {
    const val REPEAT_INTERVAL_SECONDS = 30
    const val MAX_REALERTS = 5
    const val DURATION_SECONDS = 60
    const val SNOOZE_MINUTES = 5
}

@Serializable
data class AlarmSettings(
    val enabled: Boolean = true,
    val mode: AlarmMode = AlarmMode.ALL,
    @SerialName("quiet_mode") val quietMode: Boolean = false,
    @SerialName("ringtone_uri") val ringtoneUri: String? = null,
    val vibration: Boolean = true,
    @SerialName("repeat_enabled") val repeatEnabled: Boolean = true,
    @SerialName("repeat_interval_seconds") val repeatIntervalSeconds: Int? = null,
    @SerialName("max_realerts") val maxRealerts: Int? = null,
    @SerialName("alarm_duration_seconds") val alarmDurationSeconds: Int? = null,
    @SerialName("snooze_minutes") val snoozeMinutes: Int? = null,
    @SerialName("availability_mode") val availabilityMode: String? = null,
)

fun AlarmSettings.effectiveDurationSeconds(): Int =
    (alarmDurationSeconds ?: AlarmDefaults.DURATION_SECONDS).coerceAtLeast(1)

fun AlarmSettings.effectiveSnoozeMinutes(): Int =
    (snoozeMinutes ?: AlarmDefaults.SNOOZE_MINUTES).coerceAtLeast(1)

fun AlarmSettings.effectiveRepeatIntervalSeconds(): Int? =
    if (!repeatEnabled) {
        null
    } else {
        (repeatIntervalSeconds ?: AlarmDefaults.REPEAT_INTERVAL_SECONDS).coerceAtLeast(1)
    }

fun AlarmSettings.effectiveMaxRealerts(): Int = maxRealerts ?: AlarmDefaults.MAX_REALERTS

@Serializable
data class AlarmRequestSummary(
    @SerialName("request_reference") val requestReference: String? = null,
    @SerialName("service_type") val serviceType: ServiceType? = null,
    @SerialName("timing_type") val timingType: TimingType? = null,
    @SerialName("customer_first_name") val customerFirstName: String? = null,
    @SerialName("received_at") val receivedAt: String? = null,
    @SerialName("admin_url") val adminUrl: String? = null,
)

@Serializable
data class AlarmEvent(
    @SerialName("alarm_event_id") val alarmEventId: String,
    @SerialName("request_id") val requestId: String? = null,
    val type: AlarmType,
    val attempt: Int = 1,
    @SerialName("idempotency_key") val idempotencyKey: String? = null,
    val priority: AlarmPriority = AlarmPriority.NORMAL,
    val status: AlarmStatus = AlarmStatus.SENT,
    @SerialName("status_rank") val statusRank: Int = 0,
    @SerialName("created_at") val createdAt: String,
    @SerialName("snoozed_until") val snoozedUntil: String? = null,
    val request: AlarmRequestSummary? = null,
    @SerialName("local_only") val localOnly: Boolean = false,
)

fun AlarmEvent.isWellFormed(): Boolean = when (type) {
    AlarmType.TEST -> requestId == null && attempt >= 1
    AlarmType.NEW_REQUEST -> requestId != null && attempt == 1
    AlarmType.REALERT -> requestId != null && attempt >= 2
}

@Serializable
data class AlarmReport(
    val status: ReportStatus,
    @SerialName("device_occurred_at") val deviceOccurredAt: String,
    @SerialName("client_report_id") val clientReportId: String,
    @SerialName("snoozed_until") val snoozedUntil: String? = null,
    val details: Map<String, String>? = null,
)

@Serializable
data class DevicePermissions(
    val notifications: Boolean,
    @SerialName("full_screen") val fullScreen: Boolean,
    @SerialName("battery_exempt") val batteryExempt: Boolean,
    @SerialName("dnd_override") val dndOverride: Boolean,
    @SerialName("channel_importance") val channelImportance: Int? = null,
    val manufacturer: String? = null,
    @SerialName("api_level") val apiLevel: Int? = null,
)

@Serializable
data class HeartbeatRequest(
    @SerialName("app_version") val appVersion: String,
    val permissions: DevicePermissions,
)

@Serializable
data class EnrollmentRequest(
    @SerialName("enrollment_code") val enrollmentCode: String,
    val label: String,
    @SerialName("app_version") val appVersion: String,
    @SerialName("os_version") val osVersion: String,
    val model: String,
)

@Serializable
data class EnrollmentResponse(
    @SerialName("device_id") val deviceId: String,
    @SerialName("device_credential") val deviceCredential: String,
    val settings: AlarmSettings = AlarmSettings(),
)

@Serializable
data class PendingResponse(
    val alerts: List<AlarmEvent> = emptyList(),
    @SerialName("server_time") val serverTime: String? = null,
)

@Serializable
data class StoredAlarm(
    val event: AlarmEvent,
    val localRank: Int = 0,
    val snoozedUntil: String? = null,
    val ringInProgress: Boolean = false,
)

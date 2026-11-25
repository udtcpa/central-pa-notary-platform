package com.centralpanotary.dispatch.core

import java.time.Instant

enum class RingOutcome {
    RING,
    SUPPRESSED_MODE,
    SUPPRESSED_DISABLED,
}

/**
 * Whether this event should make a sound.
 * A local test (the in-app button) always rings. A server test rings unless alarms are disabled.
 * ASAP-only suppresses normal and realert requests. Quiet mode suppresses request alarms.
 */
fun evaluate(settings: AlarmSettings, event: AlarmEvent): RingOutcome {
    if (event.localOnly) return RingOutcome.RING
    if (!settings.enabled) return RingOutcome.SUPPRESSED_DISABLED
    if (event.type == AlarmType.TEST) return RingOutcome.RING
    if (settings.quietMode) return RingOutcome.SUPPRESSED_MODE
    if (settings.mode == AlarmMode.ASAP_ONLY && event.priority != AlarmPriority.ASAP) {
        return RingOutcome.SUPPRESSED_MODE
    }
    return RingOutcome.RING
}

fun suppressReason(settings: AlarmSettings, event: AlarmEvent): String =
    if (settings.quietMode && event.priority == AlarmPriority.ASAP) {
        "quiet"
    } else if (settings.quietMode) {
        "quiet"
    } else {
        "asap_only"
    }

data class DevicePresence(
    val screenOff: Boolean,
    val keyguardLocked: Boolean,
    val appInForeground: Boolean,
    val connectionServiceRunning: Boolean,
)

data class DeliveryPlan(
    val keepStored: Boolean = true,
    val audible: Boolean,
    val fullScreenIntent: Boolean,
    val showInApp: Boolean,
    val startConnectionService: Boolean,
    val foregroundServiceType: String = HubEndpoints.FOREGROUND_SERVICE_TYPE,
    /** The client never claims it can override Do Not Disturb or every OEM limit. */
    val overridesDoNotDisturb: Boolean = false,
)

fun planDelivery(presence: DevicePresence, outcome: RingOutcome): DeliveryPlan {
    val audible = outcome == RingOutcome.RING
    val covered = presence.screenOff || presence.keyguardLocked || !presence.appInForeground
    return DeliveryPlan(
        keepStored = true,
        audible = audible,
        fullScreenIntent = audible && covered,
        showInApp = audible && !covered,
        startConnectionService = !presence.connectionServiceRunning,
        foregroundServiceType = HubEndpoints.FOREGROUND_SERVICE_TYPE,
        overridesDoNotDisturb = false,
    )
}

data class SurfaceResult(
    val fullScreen: Boolean,
    val notificationOnly: Boolean,
    val promisedOverride: Boolean = false,
)

/** When the OS has not granted full-screen intents, fall back to a notification. Do not promise more. */
fun actualSurface(plan: DeliveryPlan, fullScreenIntentAllowed: Boolean): SurfaceResult {
    val full = plan.fullScreenIntent && fullScreenIntentAllowed
    return SurfaceResult(
        fullScreen = full,
        notificationOnly = plan.audible && plan.fullScreenIntent && !fullScreenIntentAllowed,
        promisedOverride = false,
    )
}

fun plusMinutes(isoUtc: String, minutes: Int): String =
    Instant.parse(isoUtc).plusSeconds(minutes * 60L).toString()

fun isBeforeIso(earlier: String, later: String): Boolean =
    Instant.parse(earlier).isBefore(Instant.parse(later))

fun alarmTitle(event: AlarmEvent): String = when {
    event.type == AlarmType.TEST -> "Test alarm"
    event.priority == AlarmPriority.ASAP -> "ASAP request"
    else -> "New request"
}

fun alarmBody(event: AlarmEvent): String {
    if (event.type == AlarmType.TEST) {
        return "This is a test. No appointment is created."
    }
    val summary = event.request
    val who = summary?.customerFirstName ?: "Customer"
    val ref = summary?.requestReference?.let { " #$it" }.orEmpty()
    val service = summary?.serviceType?.let { serviceLabel(it) } ?: "Notary request"
    val timing = summary?.timingType?.let { timingLabel(it) }
    return if (timing == null) "$who$ref · $service" else "$who$ref · $service · $timing"
}

fun adminUrl(event: AlarmEvent): String? {
    if (event.type == AlarmType.TEST || event.requestId == null) return null
    return event.request?.adminUrl ?: HubEndpoints.adminRequestUrl(event.requestId)
}

/** Warn when the alarm stream is under half. Media volume does not carry this alert. */
fun alarmVolumeWarning(current: Int, max: Int): String? {
    if (max <= 0 || current * 2 < max) return AdminCopy.VOLUME
    return null
}

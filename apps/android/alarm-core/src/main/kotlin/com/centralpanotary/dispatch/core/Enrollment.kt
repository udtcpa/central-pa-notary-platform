package com.centralpanotary.dispatch.core

import kotlinx.serialization.encodeToString

enum class EnrollBlock {
    BATTERY_EXEMPTION,
    ONEPLUS_AUTOLAUNCH_ACK,
    NOTIFICATIONS,
    CODE_TOO_SHORT,
}

data class EnrollmentFacts(
    val batteryExempt: Boolean,
    val manufacturer: String,
    val model: String,
    val autoLaunchAcknowledged: Boolean,
    val notificationsGranted: Boolean,
    val enrollmentCode: String,
)

sealed class DeviceGuidance {
    abstract val title: String
    abstract val body: String

    data class Pixel(override val title: String, override val body: String) : DeviceGuidance()

    data class OnePlus(
        override val title: String,
        override val body: String,
        val steps: List<String>,
    ) : DeviceGuidance()

    data class Other(override val title: String, override val body: String) : DeviceGuidance()
}

data class EnrollmentDecision(
    val allowed: Boolean,
    val blocks: List<EnrollBlock>,
    val guidance: DeviceGuidance,
)

class EnrollmentBlocked(val blocks: List<EnrollBlock>) : Exception(
    "enrollment blocked: ${blocks.joinToString(",")}",
)

fun isOnePlus(manufacturer: String): Boolean =
    manufacturer.trim().equals("OnePlus", ignoreCase = true)

fun isPixel(manufacturer: String, model: String): Boolean =
    manufacturer.trim().equals("Google", ignoreCase = true) &&
        model.contains("Pixel", ignoreCase = true)

fun isNordN200(model: String): Boolean {
    val trimmed = model.trim()
    return trimmed.equals("DE2117", ignoreCase = true) ||
        trimmed.equals("DE2118", ignoreCase = true) ||
        trimmed.contains("N200", ignoreCase = true)
}

fun guidanceFor(manufacturer: String, model: String): DeviceGuidance {
    if (isOnePlus(manufacturer)) {
        val title = if (isNordN200(model)) "OnePlus Nord N200 5G" else "OnePlus"
        return DeviceGuidance.OnePlus(
            title = title,
            body = AdminCopy.ONEPLUS_INTRO,
            steps = AdminCopy.ONEPLUS_STEPS,
        )
    }
    if (isPixel(manufacturer, model)) {
        val title = model.trim().ifEmpty { "Pixel" }
        return DeviceGuidance.Pixel(title = title, body = AdminCopy.PIXEL_NOTE)
    }
    val title = listOf(manufacturer.trim(), model.trim()).filter { it.isNotEmpty() }.joinToString(" ")
    return DeviceGuidance.Other(title = title.ifEmpty { "This phone" }, body = AdminCopy.OTHER_NOTE)
}

/**
 * Battery-optimization exemption is required on every phone.
 * OnePlus also requires the administrator to confirm Auto-launch before the code is sent.
 */
fun decideEnrollment(facts: EnrollmentFacts): EnrollmentDecision {
    val blocks = mutableListOf<EnrollBlock>()
    if (!facts.batteryExempt) blocks += EnrollBlock.BATTERY_EXEMPTION
    if (isOnePlus(facts.manufacturer) && !facts.autoLaunchAcknowledged) {
        blocks += EnrollBlock.ONEPLUS_AUTOLAUNCH_ACK
    }
    if (!facts.notificationsGranted) blocks += EnrollBlock.NOTIFICATIONS
    if (facts.enrollmentCode.trim().length < 8) blocks += EnrollBlock.CODE_TOO_SHORT
    return EnrollmentDecision(
        allowed = blocks.isEmpty(),
        blocks = blocks,
        guidance = guidanceFor(facts.manufacturer, facts.model),
    )
}

fun enrollmentJson(
    facts: EnrollmentFacts,
    label: String,
    appVersion: String,
    osVersion: String,
): String {
    val decision = decideEnrollment(facts)
    if (!decision.allowed) throw EnrollmentBlocked(decision.blocks)
    val body = EnrollmentRequest(
        enrollmentCode = facts.enrollmentCode.trim(),
        label = label.trim().ifEmpty { "${facts.manufacturer.trim()} ${facts.model.trim()}".trim() },
        appVersion = appVersion,
        osVersion = osVersion,
        model = facts.model.trim(),
    )
    return apiJson.encodeToString(body)
}

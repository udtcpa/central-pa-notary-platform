package com.centralpanotary.dispatch.core

import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * Spec v1.2 section 25 items that belong to the Android client:
 * source, administrator instructions, the AlarmHub API the client speaks,
 * security of the credential flow, and automated acceptance coverage.
 */
class SpecV12Section25Test {
    @Test
    fun section25_sourceDocumentsTheHubAndRejectsFirebase() {
        val readme = text("apps/android/README.md")
        val protocol = text("apps/android/ALARM_HUB.md")
        assertTrue(compact(readme).contains(compact(AdminCopy.TRANSPORT)))
        assertTrue(readme.contains("AlarmHub"))
        assertTrue(protocol.contains(HubEndpoints.hubUrl()))
        assertTrue(protocol.contains(HubEndpoints.PROTOCOL))
        assertTrue(protocol.contains("Authorization: Bearer"))
        assertTrue(protocol.contains("remoteMessaging"))
        assertTrue(Regex("\"op\"\\s*:\\s*\"alarm\"").containsMatchIn(protocol))
        assertTrue(protocol.contains(DevicePaths.PENDING))
        assertFalse(readme.contains("com.google.firebase"))
        assertFalse(protocol.contains("com.google.firebase"))
        val gradle = text("apps/android/app/build.gradle.kts") + text("apps/android/alarm-core/build.gradle.kts")
        assertFalse(gradle.contains("firebase", ignoreCase = true))
        assertFalse(gradle.contains("google-services"))
        val root = androidRoot()
        assertFalse(Files.exists(root.resolve("google-services.json")))
        assertFalse(Files.exists(root.resolve("app/google-services.json")))
    }

    @Test
    fun section25_manifestUsesRemoteMessagingAndLockScreenFlags() {
        val manifest = text("apps/android/app/src/main/AndroidManifest.xml")
        assertTrue(manifest.contains("android:foregroundServiceType=\"remoteMessaging\""))
        assertTrue(manifest.contains("android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING"))
        assertTrue(manifest.contains("android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS"))
        assertTrue(manifest.contains("android:showWhenLocked=\"true\""))
        assertTrue(manifest.contains("android:turnScreenOn=\"true\""))
        assertFalse(manifest.contains("firebase", ignoreCase = true))
        assertEquals("remoteMessaging", HubEndpoints.FOREGROUND_SERVICE_TYPE)
    }

    @Test
    fun section25_administratorCopyCoversEnrollmentAndTheTwoPhones() {
        val readme = compact(text("apps/android/README.md"))
        assertTrue(readme.contains(compact(AdminCopy.ACK_DOES_NOT_CONFIRM)))
        assertTrue(readme.contains(compact(AdminCopy.CANNOT_OVERRIDE)))
        assertTrue(readme.contains(compact(AdminCopy.VOLUME)))
        assertTrue(readme.contains(compact(AdminCopy.PIXEL_NOTE)))
        assertTrue(readme.contains(compact(AdminCopy.ONEPLUS_INTRO)))
        AdminCopy.ONEPLUS_STEPS.forEach { step -> assertTrue(readme.contains(compact(step)), step) }
        assertTrue(readme.contains("Pixel 11 Pro XL"))
        assertTrue(readme.contains("OnePlus Nord N200 5G"))
        assertTrue(readme.contains("battery", ignoreCase = true))
    }

    @Test
    fun section25_enrollmentOmitsFcmAndRequiresBatteryExemption() {
        val pixel = EnrollmentFacts(
            batteryExempt = true,
            manufacturer = "Google",
            model = "Pixel 11 Pro XL",
            autoLaunchAcknowledged = false,
            notificationsGranted = true,
            enrollmentCode = "enroll-code-1008",
        )
        val json = enrollmentJson(pixel, label = "Desk phone", appVersion = "1.0.0", osVersion = "16")
        assertFalse(json.contains("fcm"))
        assertFalse(json.contains("firebase", ignoreCase = true))
        val parsed = apiJson.parseToJsonElement(json).jsonObject
        assertEquals("enroll-code-1008", parsed.getValue("enrollment_code").jsonPrimitive.content)
        assertEquals("Pixel 11 Pro XL", parsed.getValue("model").jsonPrimitive.content)

        val blocked = pixel.copy(batteryExempt = false)
        val decision = decideEnrollment(blocked)
        assertFalse(decision.allowed)
        assertTrue(decision.blocks.contains(EnrollBlock.BATTERY_EXEMPTION))
        assertIs<DeviceGuidance.Pixel>(decision.guidance)
        assertFailsWith<EnrollmentBlocked> {
            enrollmentJson(blocked, "Desk phone", "1.0.0", "16")
        }

        val nord = EnrollmentFacts(
            batteryExempt = true,
            manufacturer = "OnePlus",
            model = "DE2117",
            autoLaunchAcknowledged = false,
            notificationsGranted = true,
            enrollmentCode = "enroll-code-1008",
        )
        val nordDecision = decideEnrollment(nord)
        assertFalse(nordDecision.allowed)
        assertTrue(nordDecision.blocks.contains(EnrollBlock.ONEPLUS_AUTOLAUNCH_ACK))
        val guidance = assertIs<DeviceGuidance.OnePlus>(nordDecision.guidance)
        assertEquals("OnePlus Nord N200 5G", guidance.title)
        assertEquals(AdminCopy.ONEPLUS_STEPS, guidance.steps)

        val ready = nord.copy(autoLaunchAcknowledged = true)
        assertTrue(decideEnrollment(ready).allowed)
        val nordJson = enrollmentJson(ready, "Van phone", "1.0.0", "12")
        assertFalse(nordJson.contains("fcm"))
    }

    @Test
    fun section25_revocationStopsTheAlarmWithoutDeletingTheRequest() {
        val session = DispatchSession(
            ids = queueIds("01ARZ3NDEKTSV4RRFFQ69G5FD1", "01ARZ3NDEKTSV4RRFFQ69G5FD2"),
            clock = { "2026-11-25T01:41:00Z" },
        )
        val presence = DevicePresence(false, false, true, true)
        session.onHubText(alarmFrame("01ARZ3NDEKTSV4RRFFQ69G5FAV", "01ARZ3NDEKTSV4RRFFQ69G5FB1"), presence)
        val effects = session.onHubText("""{"op":"revoked"}""", presence)
        assertTrue(effects.any { it is SessionEffect.WipeCredential })
        assertTrue(effects.any { it is SessionEffect.StopSound })
        assertTrue(session.revoked)
        assertEquals("01ARZ3NDEKTSV4RRFFQ69G5FB1", session.stored().single().event.requestId)
        assertTrue(session.outbound.none { it.method == "DELETE" })
        assertNoAppointmentMutation(session.outbound)
        assertTrue(session.onHubText(alarmFrame("01ARZ3NDEKTSV4RRFFQ69G5FAW", "01ARZ3NDEKTSV4RRFFQ69G5FB2"), presence).isEmpty())
    }

    @Test
    fun section25_hubHelloUsesTheBearerSocketNotFcm() {
        val hello = encodeHello("01ARZ3NDEKTSV4RRFFQ69G5FC1", "1.0.0")
        assertTrue(hello.contains(HubEndpoints.PROTOCOL))
        assertFalse(hello.contains("fcm"))
        assertEquals("wss://book.centralpanotary.com/api/device/alarm-hub", HubEndpoints.hubUrl())
        assertEquals("Bearer secret-credential", HubEndpoints.authorization("secret-credential"))
        assertTrue(closeMeansRevoked(4401))
        assertFalse(closeMeansRevoked(1000))
        val pong = encodePong("ping-1")
        assertTrue(pong.contains("\"op\":\"pong\""))
    }
}

private fun text(relative: String): String = Files.readString(androidFile(relative))

private fun compact(value: String): String = value.replace(Regex("\\s+"), " ").trim()

private fun androidFile(relative: String): Path {
    var dir: Path? = Path.of("").toAbsolutePath()
    while (dir != null) {
        val candidate = dir.resolve(relative)
        if (Files.exists(candidate)) return candidate
        dir = dir.parent
    }
    error("not found: $relative")
}

private fun androidRoot(): Path = androidFile("apps/android/app/src/main/AndroidManifest.xml").parent.parent.parent.parent

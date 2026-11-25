package com.centralpanotary.dispatch.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AlarmBehaviorTest {
    private val clock = "2026-11-25T01:41:00Z"
    private val atDesk = DevicePresence(false, false, true, true)

    @Test
    fun nullServerNumbersUseTheAppDefaults() {
        val session = DispatchSession(
            ids = queueIds(
                "01ARZ3NDEKTSV4RRFFQ69G5FD1",
                "01ARZ3NDEKTSV4RRFFQ69G5FD2",
                "01ARZ3NDEKTSV4RRFFQ69G5FD3",
            ),
            clock = { clock },
        )
        val ring = session.onHubText(
            alarmFrame("01ARZ3NDEKTSV4RRFFQ69G5FAV", "01ARZ3NDEKTSV4RRFFQ69G5FB1"),
            atDesk,
        ).filterIsInstance<SessionEffect.StartRing>().single()
        assertEquals(AlarmDefaults.DURATION_SECONDS, ring.durationSeconds)
        assertEquals(AlarmDefaults.REPEAT_INTERVAL_SECONDS, ring.repeatIntervalSeconds)
        val snoozed = session.snooze(ring.alarmEventId, atDesk)
        val until = snoozed.filterIsInstance<SessionEffect.ScheduleSnooze>().single().untilIso
        assertEquals("2026-11-25T01:46:00Z", until)
        assertEquals(AlarmDefaults.MAX_REALERTS, AlarmSettings().effectiveMaxRealerts())
    }

    @Test
    fun serverSuppressedEventIsStoredWithoutRinging() {
        val session = DispatchSession(ids = queueIds("01ARZ3NDEKTSV4RRFFQ69G5FD1"), clock = { clock })
        val frame = """{"op":"alarm","event":${eventJson(
            "01ARZ3NDEKTSV4RRFFQ69G5FAV",
            "01ARZ3NDEKTSV4RRFFQ69G5FB1",
            status = "suppressed_mode",
            rank = 2,
        )}}"""
        val effects = session.onHubText(frame, atDesk)
        assertTrue(effects.none { it is SessionEffect.StartRing })
        assertTrue(session.outbound.isEmpty())
        assertEquals(1, session.stored().size)
    }

    @Test
    fun welcomeCanSwitchThePhoneToAsapOnly() {
        val session = DispatchSession(ids = queueIds("01ARZ3NDEKTSV4RRFFQ69G5FD1", "01ARZ3NDEKTSV4RRFFQ69G5FD2"), clock = { clock })
        val frame = """
            {"op":"welcome","server_time":"$clock","settings":{"enabled":true,"mode":"asap_only","quiet_mode":false,"vibration":true,"repeat_enabled":true},"pending":[${eventJson("01ARZ3NDEKTSV4RRFFQ69G5FAV", "01ARZ3NDEKTSV4RRFFQ69G5FB1")}]}
        """.trim()
        val effects = session.onHubText(frame, atDesk)
        assertTrue(effects.any { it is SessionEffect.SettingsApplied })
        assertEquals(AlarmMode.ASAP_ONLY, session.settings.mode)
        assertTrue(effects.none { it is SessionEffect.StartRing })
        assertEquals(1, session.stored().size)
    }

    @Test
    fun ulidsMatchTheApiPattern() {
        val pattern = Regex("^[0-9A-HJKMNP-TV-Z]{26}$")
        repeat(20) {
            assertTrue(pattern.matches(Ulids.next()))
        }
        val sample = Ulids.generate(1_700_000_000_000L, ByteArray(10) { 0 })
        assertTrue(pattern.matches(sample))
    }

    @Test
    fun reconnectBackoffCapsAtThirtySeconds() {
        assertEquals(1_000L, reconnectDelayMillis(0))
        assertEquals(2_000L, reconnectDelayMillis(1))
        assertEquals(30_000L, reconnectDelayMillis(8))
    }

    @Test
    fun volumeWarningUsesTheAlarmStream() {
        assertEquals(AdminCopy.VOLUME, alarmVolumeWarning(current = 1, max = 10))
        assertNull(alarmVolumeWarning(current = 5, max = 10))
    }

    @Test
    fun heartbeatBodyHasThePermissionFlagsAndNoFcmToken() {
        val body = encodeHeartbeat(
            HeartbeatRequest(
                appVersion = "1.0.0",
                permissions = DevicePermissions(
                    notifications = true,
                    fullScreen = true,
                    batteryExempt = true,
                    dndOverride = false,
                    channelImportance = 4,
                    manufacturer = "Google",
                    apiLevel = 36,
                ),
            ),
        )
        assertTrue(body.contains("\"battery_exempt\":true"))
        assertTrue(body.contains("\"manufacturer\":\"Google\""))
        assertFalse(body.contains("fcm"))
    }

    @Test
    fun pixelDoesNotRequireAutoLaunchAndOnePlusDoes() {
        val pixel = decideEnrollment(
            EnrollmentFacts(true, "Google", "Pixel 11 Pro XL", autoLaunchAcknowledged = false, true, "12345678"),
        )
        assertTrue(pixel.allowed)
        val onePlus = decideEnrollment(
            EnrollmentFacts(true, "ONEPLUS", "Nord N200 5G", autoLaunchAcknowledged = false, true, "12345678"),
        )
        assertFalse(onePlus.allowed)
        assertEquals("OnePlus Nord N200 5G", onePlus.guidance.title)
    }
}

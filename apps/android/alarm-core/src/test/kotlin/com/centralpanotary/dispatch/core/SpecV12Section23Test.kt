package com.centralpanotary.dispatch.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * Spec v1.2 section 23, Android notifications, criteria 35–40.
 * These tests exercise the client. They do not create appointments.
 */
class SpecV12Section23Test {
    private val clock = "2026-11-25T01:41:00Z"
    private val requestId = "01ARZ3NDEKTSV4RRFFQ69G5FB1"
    private val alarmId = "01ARZ3NDEKTSV4RRFFQ69G5FAV"
    private val atDesk = DevicePresence(
        screenOff = false,
        keyguardLocked = false,
        appInForeground = true,
        connectionServiceRunning = true,
    )

    @Test
    fun criterion35_supportedRequestTriggersTheAlarm() {
        val session = session()
        val effects = session.onHubText(alarmFrame(alarmId, requestId), atDesk)

        assertTrue(effects.any { it is SessionEffect.StartRing })
        val statuses = reportStatuses(session)
        assertTrue(statuses.contains(ReportStatus.DELIVERED))
        assertTrue(statuses.contains(ReportStatus.RANG))
        assertEquals(requestId, session.stored().single().event.requestId)
        assertNoAppointmentMutation(session.outbound)
    }

    @Test
    fun criterion36_acknowledgeDoesNotConfirmTheAppointment() {
        val session = session()
        session.onHubText(alarmFrame(alarmId, requestId), atDesk)
        val effects = session.acknowledge(alarmId, atDesk)

        val report = effects.filterIsInstance<SessionEffect.Report>().single()
        val json = apiJson.parseToJsonElement(report.body).jsonObject
        assertEquals("acknowledged", json.getValue("status").jsonPrimitive.content)
        assertEquals(
            setOf("status", "device_occurred_at", "client_report_id"),
            json.keys,
        )
        assertEquals(reportRank(ReportStatus.ACKNOWLEDGED), session.stored().single().localRank)
        assertTrue(effects.any { it is SessionEffect.StopSound })
        assertNoAppointmentMutation(session.outbound)

        val opener = session()
        opener.onHubText(alarmFrame(alarmId, requestId), atDesk)
        val opened = opener.open(alarmId, atDesk)
        val openReport = opened.filterIsInstance<SessionEffect.Report>().single()
        val openJson = apiJson.parseToJsonElement(openReport.body).jsonObject
        assertEquals("opened", openJson.getValue("status").jsonPrimitive.content)
        val admin = opened.filterIsInstance<SessionEffect.OpenAdmin>().single()
        assertEquals(HubEndpoints.adminRequestUrl(requestId), admin.url)
        assertFalse(admin.url.contains("/api/"))
        assertNoAppointmentMutation(opener.outbound)
    }

    @Test
    fun criterion37_disconnectDoesNotLoseTheRequest() {
        val session = session()
        session.connect()
        session.onHubText(alarmFrame(alarmId, requestId), atDesk)
        session.disconnect()

        assertFalse(session.connected)
        assertEquals(requestId, session.stored().single().event.requestId)

        val restored = DispatchSession(
            ids = queueIds(
                "01ARZ3NDEKTSV4RRFFQ69G5FD9",
                "01ARZ3NDEKTSV4RRFFQ69G5FE1",
                "01ARZ3NDEKTSV4RRFFQ69G5FE2",
            ),
            clock = { clock },
            initialAlarms = importAlarms(session.export()),
        )
        restored.disconnect()
        assertEquals(requestId, restored.stored().single().event.requestId)

        restored.reconcilePending("""{"alerts":[],"server_time":"$clock"}""", atDesk)
        assertEquals(1, restored.stored().size)

        val secondId = "01ARZ3NDEKTSV4RRFFQ69G5FAW"
        val secondRequest = "01ARZ3NDEKTSV4RRFFQ69G5FB2"
        restored.reconcilePending(
            """{"alerts":[${eventJson(secondId, secondRequest)}],"server_time":"$clock"}""",
            atDesk,
        )
        val ids = restored.stored().map { it.event.requestId }.toSet()
        assertEquals(setOf(requestId, secondRequest), ids)
        assertNoAppointmentMutation(restored.outbound)

        val resumed = DispatchSession(
            ids = queueIds("01ARZ3NDEKTSV4RRFFQ69G5FD8"),
            clock = { clock },
            initialAlarms = importAlarms(session.export()),
        )
        val rings = resumed.restore(atDesk).filterIsInstance<SessionEffect.StartRing>()
        assertEquals(alarmId, rings.single().alarmEventId)
        assertEquals(requestId, resumed.stored().single().event.requestId)
    }

    @Test
    fun criterion38_duplicateAlertDoesNotCreateAnAppointment() {
        val session = session()
        val frame = alarmFrame(alarmId, requestId)
        val first = session.onHubText(frame, atDesk)
        val second = session.onHubText(frame, atDesk)

        assertEquals(1, first.count { it is SessionEffect.StartRing })
        assertTrue(second.isEmpty())
        assertEquals(1, session.stored().size)
        assertEquals(1, reportStatuses(session).count { it == ReportStatus.RANG })
        assertNoAppointmentMutation(session.outbound)

        val realertId = "01ARZ3NDEKTSV4RRFFQ69G5FAX"
        session.onHubText(
            alarmFrame(realertId, requestId, type = "realert", attempt = 2),
            atDesk,
        )
        assertEquals(setOf(alarmId, realertId), session.stored().map { it.event.alarmEventId }.toSet())
        assertEquals(requestId, session.stored().map { it.event.requestId }.toSet().single())
        assertNoAppointmentMutation(session.outbound)
    }

    @Test
    fun criterion39_lockScreenAndBackgroundUseFullScreenIntent() {
        val locked = DevicePresence(false, keyguardLocked = true, appInForeground = false, connectionServiceRunning = true)
        val screenOff = DevicePresence(true, keyguardLocked = true, appInForeground = false, connectionServiceRunning = true)
        val background = DevicePresence(false, keyguardLocked = false, appInForeground = false, connectionServiceRunning = true)
        val serviceDown = DevicePresence(true, true, appInForeground = false, connectionServiceRunning = false)

        for (presence in listOf(locked, screenOff, background)) {
            val plan = planDelivery(presence, RingOutcome.RING)
            assertTrue(plan.audible)
            assertTrue(plan.fullScreenIntent)
            assertTrue(plan.keepStored)
            assertEquals("remoteMessaging", plan.foregroundServiceType)
            assertFalse(plan.overridesDoNotDisturb)
        }

        val inApp = planDelivery(atDesk, RingOutcome.RING)
        assertTrue(inApp.showInApp)
        assertFalse(inApp.fullScreenIntent)

        val down = planDelivery(serviceDown, RingOutcome.RING)
        assertTrue(down.startConnectionService)
        assertTrue(down.keepStored)
        assertTrue(down.fullScreenIntent)

        val denied = actualSurface(planDelivery(locked, RingOutcome.RING), fullScreenIntentAllowed = false)
        assertFalse(denied.fullScreen)
        assertTrue(denied.notificationOnly)
        assertFalse(denied.promisedOverride)

        val session = session()
        val effect = session.onHubText(alarmFrame(alarmId, requestId), locked)
            .filterIsInstance<SessionEffect.StartRing>()
            .single()
        assertTrue(effect.fullScreen)
        assertEquals("remoteMessaging", effect.foregroundServiceType)
        assertEquals(requestId, session.stored().single().event.requestId)
    }

    @Test
    fun criterion40_asapOnlySuppressesNormalAndRingsAsap() {
        val session = session()
        session.configure(AlarmSettings(mode = AlarmMode.ASAP_ONLY))

        val normal = session.onHubText(alarmFrame(alarmId, requestId, priority = "normal"), atDesk)
        assertTrue(normal.none { it is SessionEffect.StartRing })
        val suppressed = reportStatuses(session)
        assertTrue(suppressed.contains(ReportStatus.SUPPRESSED_MODE))
        val body = session.outbound.last().body!!
        assertTrue(body.contains("\"reason\":\"asap_only\""))
        assertEquals(requestId, session.stored().single().event.requestId)

        val asapId = "01ARZ3NDEKTSV4RRFFQ69G5FAW"
        val asapRequest = "01ARZ3NDEKTSV4RRFFQ69G5FB2"
        val asap = session.onHubText(
            alarmFrame(asapId, asapRequest, priority = "asap"),
            atDesk,
        )
        assertTrue(asap.any { it is SessionEffect.StartRing })
        assertEquals(2, session.stored().size)
        assertNoAppointmentMutation(session.outbound)
    }

    @Test
    fun quietModeAndDisabledAlarmsKeepTheRequest() {
        val quiet = session()
        quiet.configure(AlarmSettings(quietMode = true))
        quiet.onHubText(alarmFrame(alarmId, requestId, priority = "asap"), atDesk)
        assertEquals(listOf(ReportStatus.DELIVERED, ReportStatus.SUPPRESSED_MODE), reportStatuses(quiet))
        assertTrue(quiet.outbound.last().body!!.contains("\"reason\":\"quiet\""))
        assertEquals(1, quiet.stored().size)

        val off = session()
        off.configure(AlarmSettings(enabled = false))
        val effects = off.onHubText(alarmFrame(alarmId, requestId), atDesk)
        assertTrue(effects.none { it is SessionEffect.StartRing })
        assertTrue(reportStatuses(off).contains(ReportStatus.SUPPRESSED_DISABLED))
        assertEquals(requestId, off.stored().single().event.requestId)
    }

    @Test
    fun malformedFrameDoesNotDropStoredRequests() {
        val session = session()
        session.onHubText(alarmFrame(alarmId, requestId), atDesk)
        val effects = session.onHubText("{", atDesk)
        assertIs<SessionEffect.IgnoredFrame>(effects.single())
        assertEquals(requestId, session.stored().single().event.requestId)
        val missingRequest = session.onHubText(
            alarmFrame("01ARZ3NDEKTSV4RRFFQ69G5FAY", requestId = null, type = "new_request"),
            atDesk,
        )
        assertIs<SessionEffect.IgnoredFrame>(missingRequest.single())
        assertEquals(1, session.stored().size)
    }

    private fun session(): DispatchSession = DispatchSession(
        ids = queueIds(
            "01ARZ3NDEKTSV4RRFFQ69G5FD1",
            "01ARZ3NDEKTSV4RRFFQ69G5FD2",
            "01ARZ3NDEKTSV4RRFFQ69G5FD3",
            "01ARZ3NDEKTSV4RRFFQ69G5FD4",
            "01ARZ3NDEKTSV4RRFFQ69G5FD5",
            "01ARZ3NDEKTSV4RRFFQ69G5FD6",
        ),
        clock = { clock },
    )

    private fun reportStatuses(session: DispatchSession): List<ReportStatus> =
        session.outbound.map { call ->
            val status = apiJson.parseToJsonElement(call.body!!).jsonObject.getValue("status").jsonPrimitive.content
            apiJson.decodeFromString(ReportStatus.serializer(), "\"$status\"")
        }
}

fun assertNoAppointmentMutation(calls: List<OutboundCall>) {
    for (call in calls) {
        assertFalse(mutatesAppointment(call), call.path)
        if (call.method == "POST") {
            assertTrue(
                call.path.startsWith("/api/device/alerts/") && call.path.endsWith("/reports"),
                call.path,
            )
        }
    }
}

fun queueIds(vararg ids: String): IdSource {
    val queue = ArrayDeque(ids.toList())
    return IdSource { queue.removeFirst() }
}

fun alarmFrame(
    id: String,
    requestId: String?,
    type: String = "new_request",
    attempt: Int = 1,
    priority: String = "normal",
): String = """{"op":"alarm","event":${eventJson(id, requestId, type, attempt, priority)}}"""

fun eventJson(
    id: String,
    requestId: String?,
    type: String = "new_request",
    attempt: Int = 1,
    priority: String = "normal",
    status: String = "sent",
    rank: Int = 0,
): String {
    val requestIdJson = if (requestId == null) "null" else "\"$requestId\""
    val summary = if (requestId == null) {
        "null"
    } else {
        """{"request_reference":"1008","service_type":"mobile","timing_type":"asap","customer_first_name":"Ada","received_at":"2026-11-25T01:41:00Z","admin_url":"https://app.centralpanotary.com/requests/$requestId"}"""
    }
    val key = if (requestId == null) {
        ""
    } else {
        ""","idempotency_key":"$requestId:01ARZ3NDEKTSV4RRFFQ69G5FC1:$type:$attempt""""
    }
    return """{"alarm_event_id":"$id","request_id":$requestIdJson,"type":"$type","attempt":$attempt$key,"priority":"$priority","status":"$status","status_rank":$rank,"created_at":"2026-11-25T01:41:00Z","request":$summary}"""
}

package com.centralpanotary.dispatch.core

import java.time.Instant
import kotlinx.serialization.encodeToString

sealed class SessionEffect {
    data class Send(val frame: String) : SessionEffect()

    data class StartRing(
        val alarmEventId: String,
        val fullScreen: Boolean,
        val inApp: Boolean,
        val ringtoneUri: String?,
        val vibration: Boolean,
        val durationSeconds: Int,
        val repeatIntervalSeconds: Int?,
        val title: String,
        val body: String,
        val adminUrl: String?,
        val foregroundServiceType: String,
    ) : SessionEffect()

    data class Queued(
        val alarmEventId: String,
        val title: String,
        val body: String,
    ) : SessionEffect()

    data object StopSound : SessionEffect()

    data class Report(val alarmEventId: String, val body: String) : SessionEffect()

    data class OpenAdmin(val url: String) : SessionEffect()

    data class ScheduleSnooze(val alarmEventId: String, val untilIso: String) : SessionEffect()

    data object WipeCredential : SessionEffect()

    data class SettingsApplied(val settings: AlarmSettings) : SessionEffect()

    data class IgnoredFrame(val reason: String) : SessionEffect()
}

/**
 * One phone's alarm session. The store is the source of truth across disconnects.
 * Nothing in this class calls an endpoint that creates or confirms an appointment.
 */
class DispatchSession(
    private val store: AlarmStore = MemoryAlarmStore(),
    private val ids: IdSource = Ulids,
    private val clock: () -> String = { Instant.now().toString() },
    initialSettings: AlarmSettings = AlarmSettings(),
    initialAlarms: List<StoredAlarm> = emptyList(),
) {
    var settings: AlarmSettings = initialSettings
        private set

    val outbound = mutableListOf<OutboundCall>()

    var connected: Boolean = false
        private set

    var revoked: Boolean = false
        private set

    private var activeRing: String? = null
    private val ringQueue = ArrayDeque<String>()

    init {
        initialAlarms.forEach { store.put(it) }
    }

    fun stored(): List<StoredAlarm> = store.all()

    fun export(): String = exportAlarms(store.all())

    fun connect() {
        if (!revoked) connected = true
    }

    /** Dropping the socket does not drop stored requests. */
    fun disconnect() {
        connected = false
    }

    fun configure(next: AlarmSettings) {
        settings = next
    }

    fun onHubText(frame: String, presence: DevicePresence): List<SessionEffect> {
        if (revoked) return emptyList()
        return try {
            when (val msg = parseHub(frame)) {
                is HubInbound.Alarm -> ingest(msg.event, presence)
                is HubInbound.Welcome -> {
                    val applied = msg.settings?.let {
                        settings = it
                        listOf<SessionEffect>(SessionEffect.SettingsApplied(it))
                    }.orEmpty()
                    applied + msg.pending.flatMap { ingest(it, presence) }
                }
                is HubInbound.Ping -> listOf(SessionEffect.Send(encodePong(msg.id)))
                is HubInbound.Settings -> {
                    settings = msg.settings
                    listOf(SessionEffect.SettingsApplied(msg.settings))
                }
                HubInbound.Revoked -> onRevoked()
                HubInbound.Ignored -> emptyList()
            }
        } catch (error: Exception) {
            listOf(SessionEffect.IgnoredFrame(error.message ?: "bad frame"))
        }
    }

    fun reconcilePending(body: String, presence: DevicePresence): List<SessionEffect> {
        if (revoked) return emptyList()
        val pending = parsePending(body)
        return pending.alerts.flatMap { ingest(it, presence) }
    }

    fun restore(presence: DevicePresence): List<SessionEffect> {
        if (revoked) return emptyList()
        val effects = mutableListOf<SessionEffect>()
        for (alarm in store.all()) {
            val until = alarm.snoozedUntil
            val terminal = alarm.localRank >= reportRank(ReportStatus.ACKNOWLEDGED)
            if (terminal) continue
            if (alarm.ringInProgress && activeRing != alarm.event.alarmEventId) {
                effects += startRing(store.get(alarm.event.alarmEventId) ?: alarm, presence)
            } else if (until != null && alarm.localRank == reportRank(ReportStatus.SNOOZED)) {
                effects += if (isBeforeIso(clock(), until)) {
                    listOf(SessionEffect.ScheduleSnooze(alarm.event.alarmEventId, until))
                } else {
                    startRing(store.get(alarm.event.alarmEventId) ?: alarm, presence)
                }
            }
        }
        return effects
    }

    fun acknowledge(alarmEventId: String, presence: DevicePresence): List<SessionEffect> =
        userStop(alarmEventId, ReportStatus.ACKNOWLEDGED, snoozedUntil = null, presence = presence)

    fun open(alarmEventId: String, presence: DevicePresence): List<SessionEffect> {
        val effects = userStop(alarmEventId, ReportStatus.OPENED, null, presence).toMutableList()
        val url = store.get(alarmEventId)?.event?.let { adminUrl(it) }
        if (url != null) effects += SessionEffect.OpenAdmin(url)
        return effects
    }

    fun snooze(alarmEventId: String, presence: DevicePresence): List<SessionEffect> {
        val until = plusMinutes(clock(), settings.effectiveSnoozeMinutes())
        val effects = userStop(alarmEventId, ReportStatus.SNOOZED, until, presence).toMutableList()
        val stored = store.get(alarmEventId)
        if (stored != null) {
            store.put(stored.copy(snoozedUntil = until, ringInProgress = false))
            effects += SessionEffect.ScheduleSnooze(alarmEventId, until)
        }
        return effects
    }

    fun timeout(alarmEventId: String, presence: DevicePresence): List<SessionEffect> =
        userStop(alarmEventId, ReportStatus.TIMED_OUT, null, presence)

    /** AlarmManager fired a snooze. Ring again unless the alarm was already acknowledged. */
    fun resumeSnooze(alarmEventId: String, presence: DevicePresence): List<SessionEffect> {
        if (revoked) return emptyList()
        val stored = store.get(alarmEventId) ?: return emptyList()
        if (stored.localRank >= reportRank(ReportStatus.ACKNOWLEDGED)) return emptyList()
        val until = stored.snoozedUntil
        if (until != null && isBeforeIso(clock(), until)) {
            return listOf(SessionEffect.ScheduleSnooze(alarmEventId, until))
        }
        return startRing(stored, presence)
    }

    fun localTest(presence: DevicePresence): List<SessionEffect> {
        val now = clock()
        val event = AlarmEvent(
            alarmEventId = "local-test-$now",
            requestId = null,
            type = AlarmType.TEST,
            attempt = 1,
            priority = AlarmPriority.NORMAL,
            status = AlarmStatus.SENT,
            statusRank = 0,
            createdAt = now,
            localOnly = true,
        )
        return ingest(event, presence)
    }

    private fun onRevoked(): List<SessionEffect> {
        revoked = true
        connected = false
        activeRing = null
        ringQueue.clear()
        store.all().filter { it.ringInProgress }.forEach {
            store.put(it.copy(ringInProgress = false))
        }
        return listOf(SessionEffect.StopSound, SessionEffect.WipeCredential)
    }

    private fun ingest(event: AlarmEvent, presence: DevicePresence): List<SessionEffect> {
        if (!event.isWellFormed()) {
            return listOf(SessionEffect.IgnoredFrame("malformed alarm ${event.alarmEventId}"))
        }
        val existing = store.get(event.alarmEventId)
        if (existing != null) {
            return recoverIfUnheard(existing, presence)
        }
        var stored = StoredAlarm(
            event = event,
            localRank = 0,
            snoozedUntil = event.snoozedUntil,
        )
        store.put(stored)
        if (event.localOnly) {
            return startRing(stored, presence)
        }
        if (event.status == AlarmStatus.ACKNOWLEDGED || event.status == AlarmStatus.OPENED ||
            event.statusRank >= reportRank(ReportStatus.ACKNOWLEDGED)
        ) {
            store.put(stored.copy(localRank = maxOf(event.statusRank, reportRank(ReportStatus.ACKNOWLEDGED))))
            return emptyList()
        }
        if (event.status == AlarmStatus.SUPPRESSED_MODE ||
            event.status == AlarmStatus.SUPPRESSED_DISABLED ||
            event.status == AlarmStatus.STALE ||
            event.status == AlarmStatus.TIMED_OUT
        ) {
            store.put(stored.copy(localRank = maxOf(stored.localRank, event.statusRank)))
            return emptyList()
        }
        if (event.status == AlarmStatus.SNOOZED) {
            stored = stored.copy(localRank = reportRank(ReportStatus.SNOOZED))
            store.put(stored)
            val until = event.snoozedUntil
            return if (until != null && isBeforeIso(clock(), until)) {
                listOf(SessionEffect.ScheduleSnooze(event.alarmEventId, until))
            } else {
                startRing(stored, presence)
            }
        }
        val effects = mutableListOf<SessionEffect>()
        stored = emitReport(stored, ReportStatus.DELIVERED, details = null, snoozedUntil = null, effects = effects)
        when (evaluate(settings, event)) {
            RingOutcome.RING -> effects += startRing(stored, presence)
            RingOutcome.SUPPRESSED_MODE -> {
                emitReport(
                    stored,
                    ReportStatus.SUPPRESSED_MODE,
                    mapOf("reason" to suppressReason(settings, event)),
                    null,
                    effects,
                )
            }
            RingOutcome.SUPPRESSED_DISABLED -> {
                emitReport(stored, ReportStatus.SUPPRESSED_DISABLED, null, null, effects)
            }
        }
        return effects
    }

    private fun recoverIfUnheard(existing: StoredAlarm, presence: DevicePresence): List<SessionEffect> {
        val id = existing.event.alarmEventId
        val terminal = existing.localRank >= reportRank(ReportStatus.ACKNOWLEDGED)
        val heard = existing.localRank >= reportRank(ReportStatus.RANG) && !existing.ringInProgress
        if (terminal || heard) return emptyList()
        if (activeRing == id || ringQueue.contains(id)) return emptyList()
        if (existing.ringInProgress || existing.localRank < reportRank(ReportStatus.RANG)) {
            if (evaluate(settings, existing.event) != RingOutcome.RING && !existing.ringInProgress) {
                return emptyList()
            }
            return startRing(existing, presence)
        }
        return emptyList()
    }

    private fun startRing(stored: StoredAlarm, presence: DevicePresence): List<SessionEffect> {
        val id = stored.event.alarmEventId
        val plan = planDelivery(presence, RingOutcome.RING)
        val effect = SessionEffect.StartRing(
            alarmEventId = id,
            fullScreen = plan.fullScreenIntent,
            inApp = plan.showInApp,
            ringtoneUri = settings.ringtoneUri,
            vibration = settings.vibration,
            durationSeconds = settings.effectiveDurationSeconds(),
            repeatIntervalSeconds = settings.effectiveRepeatIntervalSeconds(),
            title = alarmTitle(stored.event),
            body = alarmBody(stored.event),
            adminUrl = adminUrl(stored.event),
            foregroundServiceType = plan.foregroundServiceType,
        )
        val current = store.get(id) ?: stored
        if (activeRing == null) {
            activeRing = id
            store.put(current.copy(ringInProgress = true))
            val effects = mutableListOf<SessionEffect>(effect)
            if (!current.event.localOnly) {
                emitReport(
                    store.get(id) ?: current,
                    ReportStatus.RANG,
                    null,
                    null,
                    effects,
                )
            }
            return effects
        }
        if (activeRing != id && !ringQueue.contains(id)) {
            ringQueue.add(id)
        }
        return listOf(SessionEffect.Queued(id, effect.title, effect.body))
    }

    private fun userStop(
        id: String,
        status: ReportStatus,
        snoozedUntil: String?,
        presence: DevicePresence,
    ): List<SessionEffect> {
        val stored = store.get(id) ?: return emptyList()
        val effects = mutableListOf<SessionEffect>()
        if (!stored.event.localOnly) {
            val updated = emitReport(stored, status, null, snoozedUntil, effects)
            store.put(updated.copy(ringInProgress = false, snoozedUntil = snoozedUntil ?: updated.snoozedUntil))
        } else {
            val rank = reportRank(status)
            if (rank > stored.localRank) {
                store.put(
                    stored.copy(
                        localRank = rank,
                        ringInProgress = false,
                        snoozedUntil = snoozedUntil ?: stored.snoozedUntil,
                    ),
                )
            } else {
                store.put(stored.copy(ringInProgress = false))
            }
        }
        if (activeRing == id) {
            activeRing = null
            effects += SessionEffect.StopSound
            val nextId = ringQueue.removeFirstOrNull()
            if (nextId != null) {
                val next = store.get(nextId)
                if (next != null) effects += startRing(next, presence)
            }
        } else {
            ringQueue.remove(id)
        }
        return effects
    }

    private fun emitReport(
        stored: StoredAlarm,
        status: ReportStatus,
        details: Map<String, String>?,
        snoozedUntil: String?,
        effects: MutableList<SessionEffect>,
    ): StoredAlarm {
        val rank = reportRank(status)
        if (rank <= stored.localRank) return stored
        val report = AlarmReport(
            status = status,
            deviceOccurredAt = clock(),
            clientReportId = ids.next(),
            snoozedUntil = snoozedUntil,
            details = details,
        )
        val body = apiJson.encodeToString(report)
        val path = DevicePaths.report(stored.event.alarmEventId)
        outbound += OutboundCall("POST", path, body)
        effects += SessionEffect.Report(stored.event.alarmEventId, body)
        val updated = stored.copy(
            localRank = rank,
            snoozedUntil = snoozedUntil ?: stored.snoozedUntil,
        )
        store.put(updated)
        return updated
    }
}

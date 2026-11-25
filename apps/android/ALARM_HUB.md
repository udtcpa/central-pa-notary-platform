# AlarmHub client protocol

The Android app receives dispatch alarms on a Cloudflare Durable Object WebSocket named AlarmHub. It does not use Firebase Cloud Messaging, and it does not send an `fcm_token`.

The published device OpenAPI still lists `fcm_token` as required on `POST /api/device/enroll`. This client omits that field. The hub is the push path. Pending alerts remain the reconnect backfill. This document is the client contract. It does not change `apps/api`.

## Socket

`wss://book.centralpanotary.com/api/device/alarm-hub`

Headers:

- `Authorization: Bearer <device_credential>`
- `Sec-WebSocket-Protocol: cpn.alarm-hub.v1`

The Durable Object must select subprotocol `cpn.alarm-hub.v1`.

REST stays on `https://book.centralpanotary.com`. The admin deep link is `https://app.centralpanotary.com/requests/{request_id}` and is opened in the browser. That link is not an API call, and it does not confirm the appointment.

The connection is held by a foreground service of type `remoteMessaging` (`FOREGROUND_SERVICE_REMOTE_MESSAGING` on API 34+). On older releases, including the OnePlus Nord N200 5G, the same service runs without that start argument. The manifest still declares `remoteMessaging`.

## Client frames

Hello, sent after the socket opens:

```json
{ "op": "hello", "device_id": "<ulid>", "app_version": "1.0.0", "protocol": "cpn.alarm-hub.v1" }
```

Pong, in reply to a JSON ping:

```json
{ "op": "pong", "id": "<same id>" }
```

## Server frames

Welcome:

```json
{ "op": "welcome", "server_time": "2026-11-25T01:41:00Z", "settings": {}, "pending": [] }
```

`settings` and `pending` may be omitted. Settings use the `AlarmSettings` object from the device API. Pending items use `AlarmEvent`.

Ping:

```json
{ "op": "ping", "id": "1" }
```

Alarm:

```json
{
  "op": "alarm",
  "event": {
    "alarm_event_id": "<ulid>",
    "request_id": "<ulid>",
    "type": "new_request",
    "attempt": 1,
    "priority": "normal",
    "status": "sent",
    "status_rank": 0,
    "created_at": "2026-11-25T01:41:00Z"
  }
}
```

`type` is `new_request`, `realert`, or `test`. A test event has `request_id` null. A `new_request` has attempt 1 and a request id. A `realert` has attempt 2 or more and a request id.

Settings push:

```json
{ "op": "settings", "settings": { "enabled": true, "mode": "asap_only", "quiet_mode": false } }
```

Revoke:

```json
{ "op": "revoked" }
```

Close codes `4401`, `4403`, and `1008` also mean the credential is dead. Any other close is a drop: the client keeps its local alarm store and reconnects with backoff from 1 second to 30 seconds.

Unknown `op` values are ignored.

## Reports

The client reports through `POST /api/device/alerts/{alarm_event_id}/reports` with `Authorization: Bearer`.

Body fields are only `status`, `device_occurred_at`, `client_report_id`, and sometimes `snoozed_until` and `details`. `status` is one of `delivered`, `rang`, `suppressed_mode`, `suppressed_disabled`, `stale`, `snoozed`, `timed_out`, `acknowledged`, `opened`.

Acknowledging or opening does not change the appointment. The client never calls `POST /api/public/requests` or any `/api/admin/` route.

`GET /api/device/alerts/pending` runs after the socket opens and after a reconnect. An empty list does not delete alarms already stored on the phone. The same `alarm_event_id` is not a second appointment and does not start a second ring while that alarm is already active.

`POST /api/device/heartbeat` sends `app_version` and `permissions` (`notifications`, `full_screen`, `battery_exempt`, `dnd_override`, plus optional `channel_importance`, `manufacturer`, `api_level`). It does not replace the on-device alarm policy. A welcome or settings frame does.

## Foreground and enrollment

Enrollment is refused on the phone until battery optimization is disabled for CPN Dispatch. OnePlus phones also require the administrator to confirm Auto-launch. The Pixel 11 Pro XL has no auto-launch list.

The service type is `remoteMessaging`, not Firebase. The app does not claim it can override Do Not Disturb or every manufacturer limit.

# CPN Dispatch

Private Android companion for Central PA Notary LLC. It rings when a customer submits an appointment request. It is not the admin website, and it does not confirm appointments.

## Transport

The dispatch connection runs as a foreground service of type remoteMessaging so the AlarmHub WebSocket can stay connected while the screen is off. There is no Firebase Cloud Messaging dependency.

AlarmHub is a Cloudflare Durable Object WebSocket at `wss://book.centralpanotary.com/api/device/alarm-hub`. The protocol is `cpn.alarm-hub.v1`. See [ALARM_HUB.md](ALARM_HUB.md).

The phone enrolls with `POST /api/device/enroll` and then keeps that socket open. Status reports go to `POST /api/device/alerts/{alarm_event_id}/reports`. After a disconnect the phone loads `GET /api/device/alerts/pending` and merges by alarm event id. The enrollment JSON does not include an FCM token.

## Phones

Use the administrator's Pixel 11 Pro XL and OnePlus Nord N200 5G.

Pixel 11 Pro XL runs stock Android and has no auto-launch list. Allow the battery-optimization exemption when prompted. Allow notifications and full-screen alerts so a locked or dark screen can show the alarm. Raise the alarm volume, not the media volume.

OxygenOS stops apps that are not allowed to auto-launch. Turn on Auto-launch for CPN Dispatch before enrolling this phone.

- Open Settings → Apps → App management → CPN Dispatch → Auto-launch and turn it on. On some OxygenOS versions the list is under Settings → Apps → Special app access → Auto-launch.
- Open Settings → Battery → Battery optimization → CPN Dispatch → Don't optimize. The in-app battery exemption is still required before enrollment.
- On the OnePlus Nord N200 5G, also allow background activity for CPN Dispatch under App info → Battery usage. Lock the app in Recents if that control is available.

## Enrollment

Battery-optimization exemption is required before enrollment. The enroll button stays off until the phone is ignoring battery optimizations. On OnePlus, the Auto-launch confirmation is also required before the code is sent.

The device credential is stored with the Android Keystore (`EncryptedSharedPreferences`). Revoking the device in the admin dashboard closes AlarmHub. The app wipes the local credential and stops ringing. The request itself stays on the server.

## Alarms

Acknowledging or stopping the alarm does not accept or confirm the appointment.

The on-device switches are the policy for this phone: all requests or ASAP only, quiet mode, vibration, ringtone, duration, and snooze. ASAP-only mode suppresses a normal request and still rings an ASAP request. Quiet mode records the request without ringing. Turning alarms off reports `suppressed_disabled`. A settings frame from AlarmHub replaces the on-device policy. A heartbeat does not.

A dropped connection does not delete requests. A duplicate alarm frame does not create another appointment. This app never calls an endpoint that creates or confirms an appointment.

Lock screen, screen off, and a closed app use a full-screen intent when the OS allows it. The alarm activity is shown over the lock screen (`showWhenLocked`, `turnScreenOn`). If that permission is denied, the app posts a high-priority notification and does not pretend it can override Do Not Disturb.

This phone can still silence an alarm with Do Not Disturb, a low alarm volume, or a manufacturer battery limit. The app does not override every device setting. If the alert does not sound, the request stays stored on the server and on this device.

Turn up the alarm volume, not the media volume. Use the phone's sound settings if a test alarm is too quiet.

The test-alarm button plays on this phone only. It does not create an appointment. Notification history is the on-device list. Server-side device revocation is done in the admin dashboard.

When the server leaves a number empty, the app uses these defaults: repeat every 30 seconds, ring for 60 seconds, snooze for 5 minutes, and expect at most 5 server re-alerts.

## Build and test

```bash
cd apps/android
./gradlew :alarm-core:test
./gradlew :app:assembleDebug
```

`alarm-core` is plain Kotlin. Those tests cover spec v1.2 section 23 criteria 35–40 and the section 25 items that belong to this client: source, administrator instructions, the AlarmHub API, no Firebase, and the acceptance behavior. Hearing the alarm on a Pixel 11 Pro XL and a OnePlus Nord N200 5G is still a check on those phones.

The debug APK is signed with the debug key. Release signing uses a keystore the business controls. Do not commit that keystore.

This directory is the Android client only. It does not change `apps/api`, `apps/web`, or migrations.

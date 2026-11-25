package com.centralpanotary.dispatch.core

/** Strings the enrollment and alarm screens show. Tests and the README use the same sentences. */
object AdminCopy {
    const val ACK_DOES_NOT_CONFIRM =
        "Acknowledging or stopping the alarm does not accept or confirm the appointment."

    const val CANNOT_OVERRIDE =
        "This phone can still silence an alarm with Do Not Disturb, a low alarm volume, or a manufacturer battery limit. The app does not override every device setting. If the alert does not sound, the request stays stored on the server and on this device."

    const val VOLUME =
        "Turn up the alarm volume, not the media volume. Use the phone's sound settings if a test alarm is too quiet."

    const val ONEPLUS_INTRO =
        "OxygenOS stops apps that are not allowed to auto-launch. Turn on Auto-launch for CPN Dispatch before enrolling this phone."

    val ONEPLUS_STEPS = listOf(
        "Open Settings → Apps → App management → CPN Dispatch → Auto-launch and turn it on. On some OxygenOS versions the list is under Settings → Apps → Special app access → Auto-launch.",
        "Open Settings → Battery → Battery optimization → CPN Dispatch → Don't optimize. The in-app battery exemption is still required before enrollment.",
        "On the OnePlus Nord N200 5G, also allow background activity for CPN Dispatch under App info → Battery usage. Lock the app in Recents if that control is available.",
    )

    const val PIXEL_NOTE =
        "Pixel 11 Pro XL runs stock Android and has no auto-launch list. Allow the battery-optimization exemption when prompted. Allow notifications and full-screen alerts so a locked or dark screen can show the alarm. Raise the alarm volume, not the media volume."

    const val OTHER_NOTE =
        "Allow the battery-optimization exemption before enrollment. Allow notifications. The app cannot override every manufacturer battery setting."

    const val TRANSPORT =
        "The dispatch connection runs as a foreground service of type remoteMessaging so the AlarmHub WebSocket can stay connected while the screen is off. There is no Firebase Cloud Messaging dependency."
}

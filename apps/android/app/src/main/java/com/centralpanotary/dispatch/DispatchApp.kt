package com.centralpanotary.dispatch

import android.app.Application

class DispatchApp : Application() {
    var startedActivities: Int = 0
        private set

    val inForeground: Boolean
        get() = startedActivities > 0

    override fun onCreate() {
        super.onCreate()
        registerActivityLifecycleCallbacks(
            object : ActivityLifecycleCallbacks {
                override fun onActivityStarted(activity: android.app.Activity) {
                    startedActivities += 1
                }

                override fun onActivityStopped(activity: android.app.Activity) {
                    startedActivities = (startedActivities - 1).coerceAtLeast(0)
                }

                override fun onActivityCreated(activity: android.app.Activity, savedInstanceState: android.os.Bundle?) = Unit
                override fun onActivityResumed(activity: android.app.Activity) = Unit
                override fun onActivityPaused(activity: android.app.Activity) = Unit
                override fun onActivitySaveInstanceState(activity: android.app.Activity, outState: android.os.Bundle) = Unit
                override fun onActivityDestroyed(activity: android.app.Activity) = Unit
            },
        )
    }
}

object DispatchIntents {
    const val EXTRA_ALARM_ID = "alarm_event_id"
    const val EXTRA_TITLE = "title"
    const val EXTRA_BODY = "body"
    const val EXTRA_ADMIN_URL = "admin_url"
    const val ACTION_ACK = "com.centralpanotary.dispatch.ACK"
    const val ACTION_SNOOZE = "com.centralpanotary.dispatch.SNOOZE"
    const val ACTION_OPEN = "com.centralpanotary.dispatch.OPEN"
    const val ACTION_TIMEOUT = "com.centralpanotary.dispatch.TIMEOUT"
    const val ACTION_LOCAL_TEST = "com.centralpanotary.dispatch.LOCAL_TEST"
    const val ACTION_APPLY_SETTINGS = "com.centralpanotary.dispatch.APPLY_SETTINGS"
    const val ACTION_FORGET = "com.centralpanotary.dispatch.FORGET"
    const val ACTION_SNOOZE_DUE = "com.centralpanotary.dispatch.SNOOZE_DUE"
}

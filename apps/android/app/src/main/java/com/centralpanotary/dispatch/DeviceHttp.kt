package com.centralpanotary.dispatch

import com.centralpanotary.dispatch.core.AlarmSettings
import com.centralpanotary.dispatch.core.DevicePaths
import com.centralpanotary.dispatch.core.EnrollmentResponse
import com.centralpanotary.dispatch.core.HubEndpoints
import com.centralpanotary.dispatch.core.apiJson
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

class DeviceHttpException(val status: Int) : Exception("HTTP $status")

class DeviceHttp(
    private val client: OkHttpClient = OkHttpClient.Builder()
        .pingInterval(30, TimeUnit.SECONDS)
        .build(),
) {
    val socketClient: OkHttpClient = client

    fun enroll(json: String): EnrollmentResponse {
        val body = call("POST", DevicePaths.ENROLL, json, credential = null)
        return apiJson.decodeFromString(EnrollmentResponse.serializer(), body)
    }

    fun heartbeat(credential: String, json: String): AlarmSettings {
        val body = call("POST", DevicePaths.HEARTBEAT, json, credential)
        return apiJson.decodeFromString(AlarmSettings.serializer(), body)
    }

    fun settings(credential: String): AlarmSettings {
        val body = call("GET", DevicePaths.SETTINGS, null, credential)
        return apiJson.decodeFromString(AlarmSettings.serializer(), body)
    }

    fun pending(credential: String): String = call("GET", DevicePaths.PENDING, null, credential)

    fun postReport(credential: String, alarmEventId: String, json: String) {
        call("POST", DevicePaths.report(alarmEventId), json, credential)
    }

    private fun call(method: String, path: String, json: String?, credential: String?): String {
        val builder = Request.Builder().url(HubEndpoints.restBase() + path)
        if (credential != null) {
            builder.header("Authorization", HubEndpoints.authorization(credential))
        }
        when (method) {
            "POST" -> builder.post((json ?: "{}").toRequestBody(JSON))
            "GET" -> builder.get()
            else -> error("unsupported method")
        }
        client.newCall(builder.build()).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw DeviceHttpException(response.code)
            return text
        }
    }

    private companion object {
        val JSON = "application/json; charset=utf-8".toMediaType()
    }
}

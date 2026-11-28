package com.himalayancuisine.tablet

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** Talks to the website's /api/print address with the printing key. */
class Api(private val prefs: Prefs) {
    class ApiError(message: String) : Exception(message)

    private fun open(method: String): HttpURLConnection =
        (URL("${prefs.siteUrl}/api/print").openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 10000
            readTimeout = 15000
            useCaches = false
            setRequestProperty("Authorization", "Bearer ${prefs.printKey}")
            setRequestProperty("Accept", "application/json")
            setRequestProperty("User-Agent", "HimalayanOrders/1.0 (Android)")
        }

    private fun read(c: HttpURLConnection): JSONObject {
        val code = c.responseCode
        val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
        val json = try { JSONObject(text) } catch (e: Exception) { JSONObject() }
        if (code !in 200..299) throw ApiError(json.optString("error").ifBlank { "Website answered $code" })
        return json
    }

    /** Tickets to print and alerts to sound. */
    fun queue(): JSONObject = open("GET").let { c -> try { read(c) } finally { c.disconnect() } }

    /** Tells the website a ticket printed, so it never prints twice. */
    fun printed(type: String, id: String) {
        val c = open("POST")
        try {
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(JSONObject().put("type", type).put("id", id).toString().toByteArray()) }
            read(c)
        } finally { c.disconnect() }
    }
}

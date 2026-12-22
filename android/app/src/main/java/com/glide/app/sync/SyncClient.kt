package com.glide.app.sync

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * The phone's side: asks the TV behind [code] who it is, then sends it the copy. [routes] are ways
 * to open a connection, tried in turn until one connects (Wi-Fi first: a phone may prefer mobile
 * data when the Wi-Fi has no internet).
 */
class SyncClient(private val code: SyncCode, private val routes: List<(URL) -> HttpURLConnection>) {

    fun hello(): String = code.open(post("hello", ByteArray(0), 10_000), "hello")

    /** Resolves with the TV's answer, which comes after it has saved. */
    fun send(text: String): String =
        code.open(post("send", code.seal(text, "send"), SyncServer.ANSWER_MS.toInt() + 15_000), "result")

    private fun post(what: String, body: ByteArray, readMs: Int): ByteArray {
        val http = connect(URL("http://${code.address.hostAddress}:${code.port}/${code.id}/$what"), body.size, readMs)
        try {
            http.outputStream.use { it.write(body) }
            if (http.responseCode != 200) throw IOException("The TV answered ${http.responseCode}")
            return http.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    out.write(buffer, 0, n)
                    if (out.size() > MAX_ANSWER) throw IOException("Answer too long")
                }
                out.toByteArray()
            }
        } finally {
            http.disconnect()
        }
    }

    private fun connect(url: URL, length: Int, readMs: Int): HttpURLConnection {
        var failed: IOException? = null
        for (route in routes) {
            try {
                return route(url).apply {
                    requestMethod = "POST"
                    doOutput = true
                    useCaches = false
                    instanceFollowRedirects = false
                    connectTimeout = 5_000
                    readTimeout = readMs
                    setFixedLengthStreamingMode(length) // Also stops a silent second send.
                    connect()
                }
            } catch (e: IOException) {
                failed = e
            }
        }
        throw failed ?: IOException("No network")
    }

    private companion object { const val MAX_ANSWER = 64 * 1024 }
}

package com.glide.app.net

import android.util.Log
import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.net.InetAddress
import java.net.UnknownHostException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * Some internet providers' DNS refuses addon hosts that other DNS servers resolve. Phones often
 * use Private DNS so they never notice; TVs don't. When the system lookup fails with
 * UnknownHostException, ask Cloudflare (then Google) over HTTPS instead.
 *
 * ponytail: a provider that answers with a fake block-page address instead of failing is not covered.
 */
object FallbackDns : Dns {
    private const val TAG = "GlideNet"
    private const val TTL_MS = 10 * 60 * 1000L
    private val cache = ConcurrentHashMap<String, Pair<Long, List<InetAddress>>>()

    // The DoH URLs are IP literals, so this client's own DNS never recurses into us.
    private val doh = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.SECONDS)
        .build()

    /** Shared by the player so every playback reuses one connection pool. */
    val playerClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .dns(this)
            .followRedirects(true)
            .followSslRedirects(true)
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(8, TimeUnit.SECONDS)
            .build()
    }

    override fun lookup(hostname: String): List<InetAddress> {
        try {
            return Dns.SYSTEM.lookup(hostname)
        } catch (e: UnknownHostException) {
            cache[hostname]?.takeIf { System.currentTimeMillis() - it.first < TTL_MS }?.let { return it.second }
            val found = query("https://1.1.1.1/dns-query?name=$hostname&type=A", hostname)
                .ifEmpty { query("https://8.8.8.8/resolve?name=$hostname&type=A", hostname) }
            Log.w(TAG, if (found.isEmpty()) "dns fallback $hostname: failed" else "dns fallback $hostname: ${found.size} addresses")
            if (found.isEmpty()) throw e
            cache[hostname] = System.currentTimeMillis() to found
            return found
        }
    }

    private fun query(url: String, host: String): List<InetAddress> = try {
        doh.newCall(Request.Builder().url(url).header("accept", "application/dns-json").build()).execute().use {
            if (it.isSuccessful) parseAnswers(host, it.body!!.string()) else emptyList()
        }
    } catch (_: Exception) {
        emptyList()
    }

    /** DoH JSON answer to addresses: only A records (type 1); CNAMEs and the rest are skipped. */
    internal fun parseAnswers(host: String, json: String): List<InetAddress> {
        val answers = JSONObject(json).optJSONArray("Answer") ?: return emptyList()
        return (0 until answers.length()).mapNotNull {
            val a = answers.getJSONObject(it)
            if (a.optInt("type") != 1) null
            else a.optString("data").takeIf { d -> d.isNotEmpty() }?.let { d -> InetAddress.getByName(d) }
        }
    }
}

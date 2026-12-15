package com.glide.app.net

import android.os.SystemClock
import com.glide.app.Trace
import okhttp3.Interceptor
import okhttp3.Response

/** React Native's fetch and image requests: logged only when slow or failed (`[img]`, host only). */
object SlowRequests : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        if (!Trace.on) return chain.proceed(chain.request())
        val host = chain.request().url.host
        val at = SystemClock.elapsedRealtime()
        try {
            val r = chain.proceed(chain.request())
            val ms = SystemClock.elapsedRealtime() - at
            if (ms > 1500 || !r.isSuccessful) Trace.log("img", "http $host ${r.code} ${r.body?.contentLength()} bytes headers $ms ms${Trace.slow(ms, 1500)}")
            return r
        } catch (e: java.io.IOException) {
            Trace.log("img", "http $host failed ${SystemClock.elapsedRealtime() - at} ms ${e.javaClass.simpleName}")
            throw e
        }
    }
}

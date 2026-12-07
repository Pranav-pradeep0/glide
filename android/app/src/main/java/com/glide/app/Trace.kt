package com.glide.app

import android.content.Context
import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Test-build diagnostics: one timeline of loading, buffering, speed and source choices, from the
 * player and from JS, in logcat (tag GlideTrace) and in a file kept on the phone:
 * `adb pull /sdcard/Android/data/com.glide.player.test/files/trace.log`. Off in the Play build.
 * Links are cut to their host and file name (no tokens). ponytail: two 4 MB files, then the oldest goes.
 */
object Trace {
    val on = BuildConfig.BUILD_TYPE != "release"
    private const val MAX_BYTES = 4L shl 20
    private var file: File? = null
    private val writer = Executors.newSingleThreadExecutor()
    private val time = SimpleDateFormat("MM-dd HH:mm:ss.SSS", Locale.US)

    fun init(context: Context) {
        if (on) file = context.getExternalFilesDir(null)?.let { File(it, "trace.log") }
    }

    fun log(area: String, msg: String) {
        if (!on) return
        val line = "${time.format(Date())} [$area] $msg"
        Log.w("GlideTrace", line)
        val f = file ?: return
        writer.execute {
            try {
                if (f.length() > MAX_BYTES) f.renameTo(File(f.parentFile, "trace.old.log"))
                f.appendText(line + "\n")
            } catch (_: Exception) { }
        }
    }

    /** A link without its query or token-like path parts: host and file name, and its [tag]. */
    fun link(url: String?): String {
        val u = android.net.Uri.parse(url ?: return "-")
        val name = u.lastPathSegment?.let { if (it.length > 60) it.take(60) + "…" else it } ?: ""
        return "${u.host}/$name#${tag(url)}"
    }

    /** Four characters from the whole link (FNV-1a over UTF-16, as trace.ts's): links sharing a host and name told apart. */
    fun tag(url: String): String {
        var h = 0x811c9dc5.toInt()
        for (c in url) h = (h xor c.code) * 0x01000193
        return (h.toUInt().toLong() % 1679616).toString(36).padStart(4, '0')
    }
}

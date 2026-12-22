package com.glide.app

import android.app.ActivityManager
import android.content.Context
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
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
        if (!on) return
        file = context.getExternalFilesDir(null)?.let { File(it, "trace.log") }
        // JS CPU profile of any screen, from adb (test builds only):
        // am broadcast -a com.glide.PROFILE -p <package> --ez start true|false
        androidx.core.content.ContextCompat.registerReceiver(context.applicationContext, object : android.content.BroadcastReceiver() {
            override fun onReceive(c: Context, i: android.content.Intent) = profile(c, i.getBooleanExtra("start", true))
        }, android.content.IntentFilter("com.glide.PROFILE"), androidx.core.content.ContextCompat.RECEIVER_EXPORTED)
    }

    /** Hermes sampling profile on, or saved as profile-<time>.cpuprofile in the app's files dir. */
    fun profile(context: Context, start: Boolean) {
        if (!on) return
        try {
            if (start) {
                com.facebook.hermes.instrumentation.HermesSamplingProfiler.enable()
                log("profile", "on")
            } else {
                val f = File(context.getExternalFilesDir(null), "profile-" + System.currentTimeMillis() + ".cpuprofile")
                com.facebook.hermes.instrumentation.HermesSamplingProfiler.dumpSampledTraceToFile(f.path)
                com.facebook.hermes.instrumentation.HermesSamplingProfiler.disable()
                log("profile", "saved " + f.name)
            }
        } catch (t: Throwable) {
            log("profile", "error $t")
        }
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

    /** " slow" when [ms] is over [limit]: the suffix greppable lines share. */
    fun slow(ms: Long, limit: Long) = if (ms > limit) " slow" else ""

    private val marks = java.util.concurrent.ConcurrentHashMap<String, Long>()

    /** App start timeline: [name] reached, in ms since the process started; the first time only. */
    fun mark(name: String) {
        if (!on || android.os.Build.VERSION.SDK_INT < 24) return
        val ms = SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime()
        if (marks.putIfAbsent(name, ms) != null) return
        log("start", "$name $ms ms")
        if (name == "ready") log("start", "summary ${marks.entries.sortedBy { it.value }.joinToString(" ") { "${it.key}=${it.value}" }} slow=${ms > 4000}")
    }

    /** `[mem]` line for [label], off the calling thread: JVM heap, native heap, free system memory. */
    fun mem(context: Context, label: String) {
        if (!on) return
        val app = context.applicationContext
        Thread {
            val rt = Runtime.getRuntime()
            val info = ActivityManager.MemoryInfo().also { app.getSystemService(ActivityManager::class.java).getMemoryInfo(it) }
            log("mem", "$label java=${(rt.totalMemory() - rt.freeMemory()) shr 20}MB native=${Debug.getNativeHeapAllocatedSize() shr 20}MB avail=${info.availMem shr 20}MB low=${info.lowMemory}")
        }.start()
    }

    private val main by lazy { Handler(Looper.getMainLooper()) }
    @Volatile private var watch: Thread? = null

    /** Main-thread stalls while the activity is resumed: a ping posted every 500 ms; one answered over 250 ms late is logged. */
    fun jankStart() {
        if (!on || watch != null) return
        watch = Thread {
            try {
                while (true) {
                    val sent = SystemClock.elapsedRealtime()
                    val done = java.util.concurrent.CountDownLatch(1)
                    main.post { done.countDown() }
                    done.await()
                    val late = SystemClock.elapsedRealtime() - sent
                    if (late > 250) log("jank", "main thread blocked $late ms")
                    Thread.sleep(500)
                }
            } catch (_: InterruptedException) { }
        }.apply { isDaemon = true; start() }
    }

    fun jankStop() {
        watch?.interrupt()
        watch = null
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

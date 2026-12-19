package com.glide.app.player

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultRendererCapabilitiesList
import androidx.media3.exoplayer.RendererCapabilities
import androidx.media3.exoplayer.dash.manifest.DashManifest
import androidx.media3.exoplayer.hls.HlsManifest
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.TrackGroupArray
import androidx.media3.exoplayer.source.UnrecognizedInputFormatException
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.mp4.Mp4Extractor
import androidx.media3.inspector.MetadataRetriever
import com.glide.app.LowMemory
import com.glide.app.Trace
import com.glide.app.net.FallbackDns
import com.google.common.util.concurrent.FutureCallback
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import java.util.Locale
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit

/**
 * Tries links before Play trusts them (docs/ux-overhaul.md §4), with the player's own reader: the
 * same client, headers, redirect memory, range guard and MKV index fix, no decoding. Owns the whole
 * queue; JS only hands it ordered links and hears the results, in one event at most once a second.
 * Everything here runs on one background thread ([h]); callers only post to it.
 */
@OptIn(UnstableApi::class)
object LinkChecker {
    const val EVENT = "glideLinkChecks"
    /** A link with no answer in 15 s: unknown, never recommended (the player itself waits while data comes). */
    private const val TIMEOUT_MS = 15_000L
    /**
     * A server's silence: a check gives up on one request after this, not the player's 60 s. A read
     * stopped by the wall timer still holds the reader until its request ends: with 60 s, PenguPlay
     * links that hang 70-105 s filled every reader slot and no check finished for minutes (2026-12-19).
     */
    private const val REQUEST_MS = 8_000L
    private const val PER_HOST = 2
    /** A server that refused for a limit of its own (HTTP 429, PixelDrain's codes): no checks start on it this long. */
    private const val REST_MS = 60_000L
    /** A refusal that may be the server's mood, not the link's: asked once more after this. */
    private const val RETRY_MS = 2_000L
    /** A refused link is checked again after this (rank.ts FAIL_MS); a working or unknown result is kept [KEEP_MS]; a dead one for the session. */
    private const val FAIL_MS = 2 * 60_000L
    private const val KEEP_MS = 10 * 60_000L
    /** Smaller than any film or episode: an addon's placeholder clip ("not cached", "expired"). */
    // ponytail: fixed floor; a short or very compressed episode under this would read as dead.
    private const val PLACEHOLDER_BYTES = 20_000_000L
    private const val EMIT_MS = 1_000L

    class Link(val url: String, val headers: Map<String, String>, val kind: String?)
    private class Job(val net: String, val link: Link) {
        val url get() = link.url
        val key = "$net ${link.url}"
        val host = Uri.parse(link.url).host ?: ""
    }
    private class Entry(val fields: Map<String, Any>, val at: Long)

    private sealed interface Out {
        class Result(val fields: Map<String, Any>) : Out
        data object Cancel : Out
        data object AsHls : Out
        data object Again : Out
    }

    /** One try at a link (a check can take two: as HLS, or after a refusal). */
    private class Run(val job: Job, val t00: Long, val hls: Boolean = false, val retried: Boolean = false) {
        var t0 = 0L
        var done = false
        var retriever: MetadataRetriever? = null
        @Volatile var startMs = -1L
        @Volatile var total = 0L
        val timeout = Runnable { trace(this, "no answer in ${TIMEOUT_MS / 1000} s: unknown"); finish(this, Out.Result(emptyMap())) }
    }

    private val thread = HandlerThread("link-check", Process.THREAD_PRIORITY_BACKGROUND).apply { start() }
    private val h = Handler(thread.looper)
    private lateinit var app: Context
    private var emitter: ((Map<String, Any?>) -> Unit)? = null
    private var started = false

    private val results = HashMap<String, Entry>()
    private val queue = ArrayList<Job>()
    private val running = HashMap<String, Run>()
    private val rest = HashMap<String, Long>()
    private val nets = HashSet<String>()
    private var holds = 0
    // 3 on the 1 GB TV: checks wait on servers, not on the device (the 12-16 trial ran 3 at once, 10 MB for 35 links).
    private val slots get() = if (LowMemory.on) 3 else 4

    /** Results since the last event: net, then url. */
    private var changed = HashMap<String, HashMap<String, Map<String, Any>>>()
    private var lastEmit = 0L
    private var emitScheduled = false

    private val client by lazy {
        FallbackDns.playerClient.newBuilder()
            .connectTimeout(REQUEST_MS, TimeUnit.MILLISECONDS)
            .readTimeout(REQUEST_MS, TimeUnit.MILLISECONDS).build()
    }

    /** The player's own decoders, asked which exact formats they play (created once, kept). */
    private val caps by lazy {
        runCatching { DefaultRendererCapabilitiesList.Factory(playerRenderers(app)).createRendererCapabilitiesList().rendererCapabilities }.getOrNull()
    }

    private val iso2: Map<String, String> by lazy {
        val out = HashMap<String, String>()
        for (two in Locale.getISOLanguages()) { runCatching { out[Locale(two).isO3Language] = two } }
        // Matroska and MP4 also use these bibliographic codes.
        out.putAll(mapOf("fre" to "fr", "ger" to "de", "chi" to "zh", "dut" to "nl", "gre" to "el", "cze" to "cs", "rum" to "ro", "slo" to "sk", "per" to "fa"))
        out
    }

    // ---- API (any thread) ----

    /** A new React instance (or a reload) takes over the events; a hold left by the old one is let go. */
    fun attach(context: Context, emit: (Map<String, Any?>) -> Unit) = h.post {
        app = context.applicationContext
        emitter = emit
        holds = 0
        // Our [slots] limit the checks; a read still ending after its timeout must not block new ones.
        if (!started) { started = true; MetadataRetriever.setMaximumParallelRetrievals(slots * 3) }
    }

    /** The new order wins: queued ones not in `links` keep their order after it. Links with a fresh result, or running, are skipped. */
    fun checkLinks(net: String, links: List<Link>) = h.post {
        nets += net
        val now = SystemClock.elapsedRealtime()
        results.entries.removeIf { now - it.value.at > ttl(it.value.fields) }
        val pos = HashMap<String, Int>()
        links.forEachIndexed { i, l ->
            val job = Job(net, l)
            pos[job.key] = i
            if (job.key !in results && job.key !in running && queue.none { it.key == job.key }) queue.add(job)
        }
        val order = queue.partition { it.key in pos }
        queue.clear()
        queue.addAll(order.first.sortedBy { pos[it.key] })
        queue.addAll(order.second)
        pump()
    }

    /** The page that asked is gone: checks still waiting are dropped (running ones finish). */
    fun cancelWaiting() = h.post {
        if (queue.isNotEmpty()) Trace.log("links", "dropped ${queue.size} waiting checks")
        queue.clear()
    }

    /** The user asked for these links to be checked again: their results are forgotten on every connection. */
    fun forgetLinks(urls: Set<String>) = h.post {
        results.keys.removeIf { it.substringAfter(' ') in urls }
    }

    /** This link failed to play: refused on every connection seen; `host`: the server refused for a limit of its own. */
    fun markFailed(url: String, net: String, host: String?) = h.post {
        Trace.log("links", "failed, skipped for 2 min: ${Trace.link(url)}${if (host != null) " (and every link on $host)" else ""}")
        nets += net
        for (n in nets) commit(n, url, mapOf("ok" to false, "refused" to true))
        if (host != null) rest(host)
    }

    /** A video loads or plays: running checks stop (asked again after, first) and none start until every hold is released. */
    fun hold() = h.post {
        if (++holds != 1) return@post
        Trace.log("links", "held for a video (running ${running.size}, waiting ${queue.size})")
        running.values.toList().asReversed().forEach { finish(it, Out.Cancel) }
    }

    fun release() = h.post {
        if (holds > 0 && --holds == 0) { Trace.log("links", "released (waiting ${queue.size})"); pump() }
    }

    /** Every result now, by connection and URL (for JS on start). */
    fun results(): Map<String, Map<String, Map<String, Any>>> {
        val task = FutureTask {
            val out = HashMap<String, HashMap<String, Map<String, Any>>>()
            for ((key, e) in results) out.getOrPut(key.substringBefore(' ')) { HashMap() }[key.substringAfter(' ')] = e.fields
            out as Map<String, Map<String, Map<String, Any>>>
        }
        h.post(task)
        return runCatching { task.get(2, TimeUnit.SECONDS) }.getOrDefault(emptyMap())
    }

    // ---- queue (on [h]) ----

    private fun ttl(f: Map<String, Any>) = if (f["refused"] == true) FAIL_MS else if (f["ok"] == false) Long.MAX_VALUE else KEEP_MS

    private fun rest(host: String) {
        Trace.log("links", "$host is past its limit: its links wait ${REST_MS / 1000} s")
        rest[host] = SystemClock.elapsedRealtime() + REST_MS
        h.postDelayed({ pump() }, REST_MS + 100)
    }

    private fun pump() {
        if (holds > 0) return
        val now = SystemClock.elapsedRealtime()
        while (running.size < slots) {
            val i = queue.indexOfFirst { j -> (rest[j.host] ?: 0L) <= now && running.values.count { it.job.host == j.host } < PER_HOST }
            if (i < 0) return
            val job = queue.removeAt(i)
            Trace.log("links", "check start ${Trace.link(job.url)} (waiting: ${queue.size})")
            val run = Run(job, now)
            running[job.key] = run
            attempt(run)
        }
    }

    private fun commit(net: String, url: String, fields: Map<String, Any>) {
        results["$net $url"] = Entry(fields, SystemClock.elapsedRealtime())
        changed.getOrPut(net) { HashMap() }[url] = fields
        if (emitScheduled) return
        emitScheduled = true
        h.postDelayed({ emit() }, maxOf(0L, lastEmit + EMIT_MS - SystemClock.elapsedRealtime()))
    }

    private fun emit() {
        emitScheduled = false
        val send = emitter
        if (send == null || changed.isEmpty()) return
        lastEmit = SystemClock.elapsedRealtime()
        val out = changed
        changed = HashMap()
        send(out)
    }

    // ---- one check (on [h]) ----

    private fun attempt(run: Run) {
        val link = run.job.link
        run.t0 = SystemClock.elapsedRealtime()
        val counter = object : TransferListener {
            override fun onTransferInitializing(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {}
            override fun onTransferStart(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {
                if (!isNetwork) return
                // The server's first answer: what "starts in seconds" means (rank.ts START_LIMIT_MS).
                if (run.startMs < 0) run.startMs = SystemClock.elapsedRealtime() - run.t0
                if (run.total == 0L) run.total = totalOf(source)
            }
            override fun onBytesTransferred(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean, bytesTransferred: Int) {}
            override fun onTransferEnd(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {}
        }
        try {
            // As the player's addon path: the same client, name, headers and wrappers (not Tail: 2 MB more).
            val http = OkHttpDataSource.Factory(client)
                .setUserAgent(System.getProperty("http.agent"))
                .setDefaultRequestProperties(link.headers)
                .setTransferListener(counter)
            if (link.headers.keys.none { it.equals("User-Agent", ignoreCase = true) }) {
                http.setUserAgent("Glide/${com.glide.app.BuildConfig.VERSION_NAME} (Android)")
            }
            val checked = { AddonSource.Checked(AddonSource.RangeGuard(http.createDataSource()), AddonSource.landed) }
            val source = DataSource.Factory { MkvIndexSource(checked(), checked, AddonSource.mkvIndex) }
            val mime = if (run.hls || link.kind == "hls") MimeTypes.APPLICATION_M3U8 else if (link.kind == "dash") MimeTypes.APPLICATION_MPD else null
            val factory = DefaultMediaSourceFactory(source, DefaultExtractorsFactory().setMp4ExtractorFlags(Mp4Extractor.FLAG_OMIT_TRACK_SAMPLE_TABLE))
                .setLoadErrorHandlingPolicy(DefaultLoadErrorHandlingPolicy(1))
            val retriever = MetadataRetriever.Builder(app, MediaItem.Builder().setUri(link.url).setMimeType(mime).build())
                .setMediaSourceFactory(factory).build()
            run.retriever = retriever
            h.postDelayed(run.timeout, TIMEOUT_MS)
            run.then(retriever.retrieveTimeline()) { timeline ->
                run.then(retriever.retrieveTrackGroups()) { groups -> finish(run, Out.Result(found(run, timeline, groups))) }
            }
        } catch (e: Throwable) {
            finish(run, classify(run, e))
        }
    }

    private fun <T> Run.then(future: ListenableFuture<T>, next: (T) -> Unit) = Futures.addCallback(future, object : FutureCallback<T> {
        @Suppress("UNCHECKED_CAST")
        override fun onSuccess(result: T?) { h.post { if (!done) next(result as T) } }
        override fun onFailure(t: Throwable) { h.post { finish(this@then, classify(this@then, t)) } }
    }, MoreExecutors.directExecutor())

    private fun finish(run: Run, out: Out) {
        if (run.done) return
        run.done = true
        h.removeCallbacks(run.timeout)
        run.retriever?.let { runCatching { it.close() } }
        val job = run.job
        when (out) {
            Out.AsHls -> { val next = Run(job, run.t00, hls = true); running[job.key] = next; attempt(next); return }
            // The slot is kept through the wait; a hold cancels the waiting run like any other.
            Out.Again -> {
                val next = Run(job, run.t00, run.hls, retried = true)
                running[job.key] = next
                h.postDelayed({ if (!next.done) attempt(next) }, RETRY_MS)
                return
            }
            Out.Cancel -> { running.remove(job.key); queue.add(0, job); Trace.log("links", "paused by a video, asked again later: ${Trace.link(job.url)}") }
            is Out.Result -> {
                running.remove(job.key)
                (out.fields["limited"] as? String)?.let { rest(it) }
                commit(job.net, job.url, out.fields)
            }
        }
        pump()
    }

    private fun totalOf(source: DataSource): Long {
        val http = source as? HttpDataSource ?: return 0
        val range = http.responseHeaders["Content-Range"]?.firstOrNull()
        Regex("/(\\d+)\\s*$").find(range ?: "")?.groupValues?.get(1)?.toLongOrNull()?.let { return it }
        return if (http.responseCode == 200) http.responseHeaders["Content-Length"]?.firstOrNull()?.toLongOrNull() ?: 0 else 0
    }

    /** What is known of a link so far: how long the check took, how soon the server answered, its size, where it landed. */
    private fun base(run: Run, ok: Boolean?, stream: Boolean = false): HashMap<String, Any> {
        val f = HashMap<String, Any>()
        if (ok != null) f["ok"] = ok
        f["ms"] = SystemClock.elapsedRealtime() - run.t00
        if (run.startMs >= 0) f["startMs"] = run.startMs
        if (run.total > 0 && !stream) f["bytes"] = run.total
        AddonSource.landed[Uri.parse(run.job.url)]?.let { f["media"] = it.toString() }
        return f
    }

    private fun classify(run: Run, t: Throwable): Out {
        val chain = generateSequence(t) { it.cause }.take(10).toList()
        val http = chain.filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()
        val unknown = Out.Result(emptyMap())
        trace(run, "${t.javaClass.simpleName}: ${t.message?.take(100)}")
        return when {
            chain.any { it is AddonSource.NotReady } -> Out.Result(base(run, false))
            // The server sends the whole file for a jump: it plays from the start but can't skip.
            chain.any { it is AddonSource.NoRanges } -> Out.Result(base(run, true).apply { if (!PlayerErrorPolicy.isHomeNetwork(run.job.url)) put("noIndex", true) })
            chain.any { it is UnrecognizedInputFormatException } -> if (run.hls) Out.Result(base(run, false)) else Out.AsHls
            http == null -> unknown
            // The server's own limit: asking again only lengthens it; all its links wait.
            http.responseCode == 429 || PlayerErrorPolicy.limitedHost(http) != null ->
                Out.Result(base(run, false).apply { put("refused", true); put("limited", http.dataSpec.uri.host ?: run.job.host) })
            http.responseCode == 403 || http.responseCode >= 500 ->
                if (run.retried) Out.Result(base(run, false).apply { put("refused", true) }) else Out.Again
            http.responseCode == 408 -> unknown
            else -> Out.Result(base(run, false))
        }
    }

    /** The reader's findings as the fields JS reads (field names as rank.ts LinkCheck); only what is known. */
    private fun found(run: Run, timeline: Timeline, groups: TrackGroupArray): Map<String, Any> {
        val window = Timeline.Window()
        if (!timeline.isEmpty) timeline.getWindow(0, window)
        val stream = when (window.manifest) { is HlsManifest -> "hls"; is DashManifest -> "dash"; else -> null }
        val f = base(run, true, stream != null)
        stream?.let { f["stream"] = it }
        if (stream == null && !window.isSeekable && !PlayerErrorPolicy.isHomeNetwork(run.job.url)) f["noIndex"] = true
        val seconds = if (window.durationUs != C.TIME_UNSET) window.durationUs / 1e6 else 0.0
        if (seconds > 0) f["minutes"] = seconds / 60
        val bytes = f["bytes"] as? Long ?: 0L
        if (bytes > 0 && seconds > 0) f["bitrate"] = bytes * 8 / seconds
        if (stream == null && bytes in 1 until PLACEHOLDER_BYTES) f["ok"] = false

        val video = ArrayList<Format>()
        val audio = ArrayList<Format>()
        val languages = LinkedHashSet<String>()
        for (i in 0 until groups.length) {
            val g = groups[i]
            when (g.type) {
                // A master playlist lists its streams as formats of one group: the sharpest is what plays.
                C.TRACK_TYPE_VIDEO -> video.add((0 until g.length).map { g.getFormat(it) }.maxBy { it.height })
                C.TRACK_TYPE_AUDIO -> { audio.add(g.getFormat(0)); language(g.getFormat(0).language)?.let { languages.add(it) } }
            }
        }
        video.firstOrNull()?.let { v ->
            if (v.width > 0 && v.height > 0) { f["width"] = v.width; f["height"] = v.height }
            when {
                v.sampleMimeType == MimeTypes.VIDEO_H265 -> "HEVC"
                v.sampleMimeType == MimeTypes.VIDEO_H264 -> "H.264"
                v.sampleMimeType == MimeTypes.VIDEO_AV1 -> "AV1"
                v.sampleMimeType == MimeTypes.VIDEO_DOLBY_VISION -> when (v.codecs?.take(4)) { "dvhe", "dvh1" -> "HEVC"; "dvav", "dva1" -> "H.264"; "dav1" -> "AV1"; else -> null }
                else -> null
            }?.let { f["codec"] = it }
            val dv = v.sampleMimeType == MimeTypes.VIDEO_DOLBY_VISION
            val transfer = v.colorInfo?.colorTransfer
            if (dv || (transfer != null && transfer != Format.NO_VALUE)) f["hdr"] = dv || transfer == C.COLOR_TRANSFER_ST2084 || transfer == C.COLOR_TRANSFER_HLG
            // Dolby Vision profile 5 has no HDR10 or HLG picture under it: wrong colours on other screens.
            if (dv && v.codecs?.matches(Regex("dv(he|h1)\\.05.*")) == true) f["dvOnly"] = true
            if (stream == "hls") video.maxOfOrNull { it.bitrate }?.takeIf { it > 0 }?.let { f["bitrate"] = it.toLong() }
        }
        if (languages.isNotEmpty()) f["audio"] = languages.toList()
        // Plays: every video track's first format, and at least one audio format, are ones the player's own decoders handle.
        if (caps != null) {
            val bad = video.filterNot(::handled) + (if (audio.isNotEmpty() && audio.none(::handled)) audio else emptyList())
            f["plays"] = bad.isEmpty()
            if (bad.isNotEmpty()) trace(run, "does not play: ${bad.joinToString { "${it.sampleMimeType} ${it.codecs ?: ""} ${it.width}x${it.height}".trim() }}")
        }
        trace(run, f.entries.joinToString(" ") { "${it.key}=${it.value}" })
        return f
    }

    private fun handled(format: Format) = caps?.any {
        runCatching { RendererCapabilities.getFormatSupport(it.supportsFormat(format)) == C.FORMAT_HANDLED }.getOrDefault(false)
    } ?: true

    /** ISO 639-1 from a track's language (two or three letters, maybe with a region); null for none or "und". */
    private fun language(tag: String?): String? {
        val l = tag?.lowercase()?.substringBefore('-')?.substringBefore('_') ?: return null
        return if (l.length == 2) l else iso2[l]
    }

    private fun trace(run: Run, what: String) = Trace.log("links", "CHECK ${Trace.link(run.job.url)} after ${SystemClock.elapsedRealtime() - run.t00}ms: $what")
}

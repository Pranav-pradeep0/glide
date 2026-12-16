package com.glide.app.player

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.inspector.MetadataRetriever
import com.glide.app.Trace
import com.glide.app.net.FallbackDns
import com.google.common.util.concurrent.FutureCallback
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.MoreExecutors
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

/**
 * Test builds only: opens a link with the player's own reader (the same data path as
 * GlidePlayerView, no decoding, no picture) and reports what it finds, how long it took and how many
 * bytes it read. A measuring trial next to the JS link test (linkProbe.ts); changes nothing else.
 */
@UnstableApi
object LinkProbe {
    private const val TIMEOUT_MS = 15_000L
    private val main = Handler(Looper.getMainLooper())
    /** Running probes: each ends itself with the given error. */
    private val running = ConcurrentHashMap.newKeySet<(String) -> Unit>()

    fun probe(context: Context, url: String, headers: Map<String, String>, kind: String?, done: (Map<String, Any?>) -> Unit) {
        if (!Trace.on) { done(mapOf("error" to "off")); return }
        val t0 = SystemClock.elapsedRealtime()
        val bytes = AtomicLong()
        val opens = AtomicInteger()
        val counter = object : TransferListener {
            override fun onTransferInitializing(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {}
            override fun onTransferStart(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) { if (isNetwork) opens.incrementAndGet() }
            override fun onBytesTransferred(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean, bytesTransferred: Int) { if (isNetwork) bytes.addAndGet(bytesTransferred.toLong()) }
            override fun onTransferEnd(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {}
        }
        // As the player's addon path: the same client, timeouts, name, headers and wrappers (not Tail: 2 MB more).
        val client = FallbackDns.playerClient.newBuilder()
            .connectTimeout(AddonSource.TIMEOUT_MS.toLong(), TimeUnit.MILLISECONDS)
            .readTimeout(AddonSource.TIMEOUT_MS.toLong(), TimeUnit.MILLISECONDS).build()
        val http = OkHttpDataSource.Factory(client)
            .setUserAgent(System.getProperty("http.agent"))
            .setDefaultRequestProperties(headers)
            .setTransferListener(counter)
        if (headers.keys.none { it.equals("User-Agent", ignoreCase = true) }) {
            http.setUserAgent("Glide/${com.glide.app.BuildConfig.VERSION_NAME} (Android)")
        }
        val landed = ConcurrentHashMap<Uri, Uri>()
        val checked = { AddonSource.Checked(AddonSource.RangeGuard(http.createDataSource()), landed) }
        val index = ConcurrentHashMap<Uri, Pair<Long, ByteArray>>()
        val source = DataSource.Factory { MkvIndexSource(checked(), checked, index) }
        val item = MediaItem.Builder().setUri(url).setMimeType(
            when (kind) { "hls" -> MimeTypes.APPLICATION_M3U8; "dash" -> MimeTypes.APPLICATION_MPD; else -> null },
        ).build()
        val retriever = MetadataRetriever.Builder(context, item)
            .setMediaSourceFactory(DefaultMediaSourceFactory(source, DefaultExtractorsFactory()).setLoadErrorHandlingPolicy(PlayerErrorPolicy.loadPolicy))
            .build()

        val finished = AtomicBoolean()
        lateinit var end: (String) -> Unit
        val found = HashMap<String, Any?>()
        fun finish(error: String?) {
            if (!finished.compareAndSet(false, true)) return
            running.remove(end)
            main.removeCallbacksAndMessages(end)
            runCatching { retriever.close() }
            found["ms"] = SystemClock.elapsedRealtime() - t0
            found["bytes"] = bytes.get()
            found["opens"] = opens.get()
            if (error != null) found["error"] = error
            done(found)
        }
        end = { finish(it) }
        running.add(end)
        main.postAtTime({ finish("timeout") }, end, SystemClock.uptimeMillis() + TIMEOUT_MS)
        fun fail(e: Throwable) = finish("${e.javaClass.simpleName}: ${e.message}".take(100))

        Futures.addCallback(retriever.retrieveTimeline(), object : FutureCallback<Timeline> {
            override fun onSuccess(timeline: Timeline?) {
                if (timeline == null) return finish("no timeline")
                val window = Timeline.Window()
                if (!timeline.isEmpty) {
                    timeline.getWindow(0, window)
                    found["seekable"] = window.isSeekable
                    if (window.durationUs != C.TIME_UNSET) found["durationSec"] = window.durationUs / 1_000_000
                }
                Futures.addCallback(retriever.retrieveTrackGroups(), object : FutureCallback<androidx.media3.exoplayer.source.TrackGroupArray> {
                    override fun onSuccess(groups: androidx.media3.exoplayer.source.TrackGroupArray?) {
                        var audio = 0; var text = 0; var video: String? = null
                        for (i in 0 until (groups?.length ?: 0)) {
                            val f = groups!![i].getFormat(0)
                            when (androidx.media3.common.MimeTypes.getTrackType(f.sampleMimeType)) {
                                C.TRACK_TYPE_VIDEO -> if (video == null) {
                                    val hdr = when (f.colorInfo?.colorTransfer) {
                                        C.COLOR_TRANSFER_ST2084 -> "pq"; C.COLOR_TRANSFER_HLG -> "hlg"
                                        null, Format.NO_VALUE -> "?"; else -> "sdr"
                                    }
                                    video = "${f.sampleMimeType} ${f.codecs ?: "-"} ${f.width}x${f.height} hdr=$hdr"
                                }
                                C.TRACK_TYPE_AUDIO -> audio++
                                C.TRACK_TYPE_TEXT -> text++
                            }
                        }
                        found["video"] = video
                        found["audio"] = audio
                        found["text"] = text
                        finish(null)
                    }
                    override fun onFailure(t: Throwable) = fail(t)
                }, MoreExecutors.directExecutor())
            }
            override fun onFailure(t: Throwable) = fail(t)
        }, MoreExecutors.directExecutor())
    }

    /** The page is left or a video starts: every running probe ends as "cancelled". */
    fun cancelAll() = running.toList().forEach { it("cancelled") }
}

package com.glide.app.player

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import java.io.FileNotFoundException
import java.io.IOException
import java.net.URI

/**
 * Sources from addons (docs/addons.md 4.1, 8.1). Debrid links redirect to the real file, or,
 * when it isn't ready, to a short "still downloading" clip on the addon's own host
 * (`/videos/downloading_v3.mp4`). Glide refuses the clip and says the source isn't ready.
 */
object AddonSource {
    /** Debrid services can take up to about 2 minutes to resolve; media3's default is 8 s. */
    const val TIMEOUT_MS = 60_000

    /** A connection unread for this long is not trusted again ([RangeGuard.read]). */
    const val IDLE_MS = 30_000L

    private fun <K, V> lru(max: Int): MutableMap<K, V> = java.util.Collections.synchronizedMap(
        object : LinkedHashMap<K, V>(16, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<K, V>?) = size > max
        },
    )

    /**
     * What a link check read, kept for the player (one per process, newest 200 links): where each link
     * landed ([Checked]) and each MKV's second table of contents ([MkvIndexSource]). Play on a checked
     * link skips the redirect walk and the index read.
     */
    val landed: MutableMap<Uri, Uri> = lru(200)
    val mkvIndex: MutableMap<Uri, Pair<Long, ByteArray>> = lru(200)

    private val PLACEHOLDER = Regex("/videos/[a-z_]+_v\\d+\\.mp4$")

    /** Where the redirects ended: a placeholder clip on the host that was asked. */
    fun isPlaceholder(requested: String, final: String): Boolean {
        val a = runCatching { URI(requested) }.getOrNull() ?: return false
        val b = runCatching { URI(final) }.getOrNull() ?: return false
        return a.host != null && a.host.equals(b.host, ignoreCase = true) && PLACEHOLDER.containsMatchIn(b.rawPath.orEmpty())
    }

    /**
     * A FileNotFoundException, so media3 doesn't retry the load: the real file isn't there yet,
     * and asking again only fetches the clip again. GlidePlayerView reports it as `addon_not_ready`.
     */
    class NotReady : FileNotFoundException("addon source not ready")

    /** The server sent the whole file when asked to start partway: it can't skip. GlidePlayerView reports `source_no_ranges`. */
    class NoRanges : FileNotFoundException("server ignores byte ranges")

    /** Skips this short are cheap even from the file's start (a header read just past the first). */
    private const val SMALL_SKIP = 2L shl 20

    /**
     * Stops a read the server answered from the file's start (HTTP 200 to a range): media3 would
     * download and throw away everything before the spot, in open(), with nothing on screen. A
     * film's index sits at its end: 391 MB went that way on one resume. Media3 reports the
     * transfer's start before it skips, so the read stops at the headers. Home-network servers
     * are left alone: plenty of simple ones ignore ranges, and there the skip is quick and free.
     */
    @OptIn(UnstableApi::class)
    class RangeGuard(
        private val inner: DataSource,
        private val exempt: (String) -> Boolean = PlayerErrorPolicy::isHomeNetwork,
        private val now: () -> Long = android.os.SystemClock::elapsedRealtime,
    ) : DataSource by inner {
        private var usedAt = 0L

        init {
            inner.addTransferListener(object : androidx.media3.datasource.TransferListener {
                override fun onTransferInitializing(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {}
                override fun onTransferStart(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {
                    if (dataSpec.position > SMALL_SKIP && (source as? HttpDataSource)?.responseCode == 200 &&
                        !exempt(dataSpec.uri.toString())
                    ) {
                        com.glide.app.Trace.log("http", "server sent the whole file when asked from ${dataSpec.position / 1024}KB: stopped ${com.glide.app.Trace.link(source.uri?.toString())}")
                        throw NoRanges() // Kotlin: a checked exception here is fine; open() passes it on wrapped
                    }
                }
                override fun onBytesTransferred(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean, bytesTransferred: Int) {}
                override fun onTransferEnd(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {}
            })
        }

        /** Unwrapped, so media3's own retries skip it (it never retries a FileNotFoundException). */
        override fun open(dataSpec: DataSpec): Long = try {
            inner.open(dataSpec).also { usedAt = now() }
        } catch (e: IOException) {
            throw (e.cause as? NoRanges) ?: e
        }

        /**
         * A paused film stops reading once its buffer is full, and servers drop a connection nobody reads.
         * Often without a word: the next read then waited out the whole [TIMEOUT_MS], longer than the
         * buffer lasts, and the film stalled a minute after every long pause (TV log, 2026-12-23). So a
         * connection left alone for [IDLE_MS] is given up at once, and media3 asks again from the same
         * place while the buffer still plays. Only where the server can start from the middle.
         */
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            if (now() - usedAt > IDLE_MS && startsAnywhere()) throw IOException("left idle, asking again")
            return inner.read(buffer, offset, length).also { usedAt = now() }
        }

        private fun startsAnywhere() = (inner as? HttpDataSource)?.responseCode == 206 ||
            inner.responseHeaders.any { (k, v) -> k.equals("Accept-Ranges", ignoreCase = true) && "bytes" in v }

        override fun getResponseHeaders(): Map<String, List<String>> = inner.responseHeaders
    }

    /**
     * Checks the final address after the first open; everything else goes straight through.
     * Where a link landed is kept in [landed] (one per player): the player opens a file again
     * on every seek, and some addons' links bounce through redirects taking seconds each, so a
     * film that reads its index at the end took 40 s to start. A landing that stops answering
     * (expired) is forgotten and the link asked again.
     */
    @OptIn(UnstableApi::class)
    class Checked(private val inner: DataSource, private val landed: MutableMap<Uri, Uri>) : DataSource by inner {
        override fun open(dataSpec: DataSpec): Long {
            val t0 = android.os.SystemClock.elapsedRealtime()
            val at = "at ${dataSpec.position / 1024}KB"
            fun ms() = android.os.SystemClock.elapsedRealtime() - t0
            landed[dataSpec.uri]?.let { to ->
                try {
                    return inner.open(dataSpec.withUri(to)).also {
                        com.glide.app.Trace.log("http", "open $at (known landing ${com.glide.app.Trace.link(to.toString())}) ${ms()}ms length=${it / 1024}KB")
                    }
                } catch (e: IOException) {
                    com.glide.app.Trace.log("http", "open $at known landing failed after ${ms()}ms: ${e.javaClass.simpleName} ${e.message?.take(100)}; asking the link again")
                    inner.close()
                    landed.remove(dataSpec.uri)
                }
            }
            val length = try { inner.open(dataSpec) } catch (e: IOException) {
                com.glide.app.Trace.log("http", "open $at FAILED after ${ms()}ms: ${e.javaClass.simpleName} ${e.message?.take(100)}")
                throw e
            }
            val final = inner.uri
            com.glide.app.Trace.log("http", "open $at ${ms()}ms length=${length / 1024}KB${if (final != null && final != dataSpec.uri) " via redirect to ${com.glide.app.Trace.link(final.toString())}" else ""}")
            if (final != null && isPlaceholder(dataSpec.uri.toString(), final.toString())) {
                inner.close()
                throw NotReady()
            }
            if (final != null && final != dataSpec.uri) landed[dataSpec.uri] = final
            return length
        }

        override fun getResponseHeaders(): Map<String, List<String>> = inner.responseHeaders
    }

    /** A file this big gets its end fetched alongside its start ([Tail]). */
    private const val TAIL_MIN_FILE = 64L shl 20
    /** The end fetched: a film's index (MKV Cues, a late MP4 moov) is well within it. */
    const val TAIL_BYTES = 2 shl 20

    /** A file's end, fetched while its start is read; null when that failed. */
    class TailBytes(val start: Long) {
        private val done = java.util.concurrent.CountDownLatch(1)
        @Volatile private var bytes: ByteArray? = null
        fun finish(b: ByteArray?) { bytes = b; done.countDown() }
        fun await(): ByteArray? { done.await(TIMEOUT_MS.toLong(), java.util.concurrent.TimeUnit.MILLISECONDS); return bytes }
    }

    /**
     * Fetches a big file's end while its start is read. A film's index sits at its end, so the
     * player opens the start, then the end, then the place to play, one after the other; on a slow
     * host (PixelDrain: ~3 s before each answer) that was 9 s before a frame. The end is asked for
     * when the start opens, on a second connection, and the player's read of it comes from memory.
     * Anything that doesn't fit (a read before the fetched part, a failed fetch) goes to the server.
     */
    @OptIn(UnstableApi::class)
    class Tail(
        private val inner: DataSource,
        private val second: () -> DataSource,
        private val tails: MutableMap<Uri, TailBytes>,
    ) : DataSource by inner {
        private var mem: ByteArray? = null
        private var memPos = 0
        private var memEnd = 0
        private var memUri: Uri? = null

        override fun open(dataSpec: DataSpec): Long {
            tails[dataSpec.uri]?.let { t ->
                if (dataSpec.position >= t.start) {
                    val b = t.await()
                    val off = dataSpec.position - t.start
                    if (b != null && off < b.size) {
                        mem = b
                        memPos = off.toInt()
                        memEnd = if (dataSpec.length == C.LENGTH_UNSET.toLong()) b.size else minOf(b.size.toLong(), off + dataSpec.length).toInt()
                        memUri = dataSpec.uri
                        com.glide.app.Trace.log("http", "open at ${dataSpec.position / 1024}KB from the fetched end (${(memEnd - memPos) / 1024}KB)")
                        return (memEnd - memPos).toLong()
                    }
                }
            }
            val length = inner.open(dataSpec)
            if (dataSpec.position == 0L && length >= TAIL_MIN_FILE && dataSpec.uri !in tails) {
                val t = TailBytes(length - TAIL_BYTES)
                tails[dataSpec.uri] = t
                val uri = dataSpec.uri
                Thread({ t.finish(fetch(second(), DataSpec.Builder().setUri(uri).setPosition(t.start).setLength(TAIL_BYTES.toLong()).setHttpRequestHeaders(dataSpec.httpRequestHeaders).build())) }, "glide-tail").start()
            }
            return length
        }

        private fun fetch(ds: DataSource, spec: DataSpec): ByteArray? = try {
            val t0 = android.os.SystemClock.elapsedRealtime()
            ds.open(spec)
            val out = ByteArray(TAIL_BYTES)
            var n = 0
            while (n < out.size) {
                val r = ds.read(out, n, out.size - n)
                if (r == C.RESULT_END_OF_INPUT) break
                n += r
            }
            com.glide.app.Trace.log("http", "fetched the end alongside the start: ${n / 1024}KB in ${android.os.SystemClock.elapsedRealtime() - t0}ms")
            if (n == out.size) out else null
        } catch (e: IOException) {
            com.glide.app.Trace.log("http", "fetching the end alongside the start failed: ${e.javaClass.simpleName} ${e.message?.take(100)}")
            null
        } finally {
            runCatching { ds.close() }
        }

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            val b = mem ?: return inner.read(buffer, offset, length)
            if (memPos >= memEnd) return C.RESULT_END_OF_INPUT
            val n = minOf(length, memEnd - memPos)
            System.arraycopy(b, memPos, buffer, offset, n)
            memPos += n
            return n
        }

        override fun getUri(): Uri? = if (mem != null) memUri else inner.uri

        override fun getResponseHeaders(): Map<String, List<String>> = if (mem != null) emptyMap() else inner.responseHeaders

        override fun close() {
            if (mem != null) { mem = null; memUri = null } else inner.close()
        }
    }
}

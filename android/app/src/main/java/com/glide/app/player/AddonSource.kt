package com.glide.app.player

import android.net.Uri
import androidx.annotation.OptIn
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
    ) : DataSource by inner {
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
            inner.open(dataSpec)
        } catch (e: IOException) {
            throw (e.cause as? NoRanges) ?: e
        }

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
}

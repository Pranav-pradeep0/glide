package com.glide.app.player

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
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
            landed[dataSpec.uri]?.let { to ->
                try {
                    return inner.open(dataSpec.withUri(to))
                } catch (e: IOException) {
                    inner.close()
                    landed.remove(dataSpec.uri)
                }
            }
            val length = inner.open(dataSpec)
            val final = inner.uri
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

package com.glide.app.player

import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Tracks
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy

/**
 * What to do with a playback failure. Pure, so the decision can be tested without a player.
 *
 * A source or IO failure leaves ExoPlayer in STATE_IDLE permanently: playback is dead until
 * something calls prepare() again. ExoPlayer's own DefaultLoadErrorHandlingPolicy has
 * already retried the load before the error surfaces, so retrying here is a last resort --
 * bounded, and only for failures that can actually change their mind.
 */
object PlayerErrorPolicy {

    const val MAX_IO_RETRIES = 3

    /**
     * A server that refused a link (400, 403, 404, 410 ...) or broke on it (500, 502: Flix-Streams
     * down all evening) says the same a second later. media3 retried ~4-8 s before giving up; now
     * it fails at once and the app moves to the next source. 408, 429 and 503 (busy, try later)
     * still retry.
     */
    fun refused(e: Throwable): Boolean =
        (e as? HttpDataSource.InvalidResponseCodeException)?.responseCode?.let { it in 400..599 && it != 408 && it != 429 && it != 503 } == true

    /**
     * PixelDrain's refusals for its own limits (pixeldrain.net/api): too many downloads at once or from
     * this address, a captcha wanted, a transfer cap, hotlinking. The server, not the link, says no:
     * none of its links will play for a while.
     */
    private val LIMITS = Regex("captcha_required|max_concurrent_downloads|download_limited|transfer_limit_exceeded|download_limit_exceeded|hotlink_detected")

    /** The host that refused for a limit of its own, or null. */
    fun limitedHost(e: HttpDataSource.InvalidResponseCodeException): String? =
        e.dataSpec.uri.host?.takeIf { e.responseCode == 403 && LIMITS.containsMatchIn(String(e.responseBody, Charsets.UTF_8)) }

    /** The last max(60 s, 3%) of a file: a read error there ends it (VideoPlayerScreen does the same). */
    fun brokenTail(positionMs: Long, durationMs: Long): Boolean =
        durationMs > 0 && durationMs - positionMs < maxOf(60_000L, durationMs * 3 / 100)

    val loadPolicy: LoadErrorHandlingPolicy = object : DefaultLoadErrorHandlingPolicy() {
        override fun getRetryDelayMsFor(info: LoadErrorHandlingPolicy.LoadErrorInfo): Long =
            if (refused(info.exception)) C.TIME_UNSET else super.getRetryDelayMsFor(info)
    }

    /** A link to a server on this device (Stremio's `127.0.0.1:11470`): its app, not the network, serves it. */
    fun isLoopback(uri: String?): Boolean {
        val host = runCatching { java.net.URI(uri).host }.getOrNull()?.trim('[', ']') ?: return false
        return host == "localhost" || host.startsWith("127.") || host == "::1"
    }

    /** A server on this device or the home network (a private address or a `.local` name). */
    fun isHomeNetwork(uri: String?): Boolean {
        val host = runCatching { java.net.URI(uri).host }.getOrNull()?.trim('[', ']')?.lowercase() ?: return false
        return isLoopback(uri) || host.endsWith(".local") || !host.contains('.') && !host.contains(':') ||
            Regex("""^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)""").containsMatchIn(host) ||
            host.contains(':') && (host.startsWith("fd") || host.startsWith("fe80"))
    }

    /** The app serving a loopback link is gone (likely killed for memory): refused or failed connection after retries. */
    fun sourceAppStopped(errorCode: Int, uri: String?): Boolean =
        isLoopback(uri) && (errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ||
            errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT)
    const val IO_RETRY_DELAY_MS = 1500L

    private val IO_ERROR_CODES = 2000..2999

    /**
     * Source errors that never come back on their own: a file that is not there, a
     * permission that has lapsed, a URL the server answered 4xx for. Retrying these only
     * holds the message back by the retry budget -- about five seconds -- before showing
     * the user the same failure.
     */
    private val PERMANENT = setOf(
        PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS,          // 2004
        PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND,           // 2005
        PlaybackException.ERROR_CODE_IO_NO_PERMISSION,            // 2006
        PlaybackException.ERROR_CODE_IO_CLEARTEXT_NOT_PERMITTED,  // 2007
        PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE, // 2008
    )

    /**
     * Whether a failed load is worth another prepare(). The transient half of the IO range
     * -- a dropped connection, a timeout, a server that refused one range request --
     * recovers; the rest does not.
     */
    fun shouldRetry(errorCode: Int, retriesSoFar: Int): Boolean =
        errorCode in IO_ERROR_CODES &&
            errorCode !in PERMANENT &&
            retriesSoFar < MAX_IO_RETRIES

    /**
     * A resume point the file cannot reach: the container's index maps that time to a byte
     * past the end of the file -- a truncated download, or a different file now at a path
     * whose history belongs to the old one. Played from zero the same file is fine, so
     * starting over beats an error card the user can never get past.
     */
    fun shouldRestartFromBeginning(errorCode: Int, openingAtResumePoint: Boolean): Boolean =
        openingAtResumePoint &&
            errorCode == PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE

    /**
     * A live stream that fell behind its window is not broken; it must rejoin the edge.
     * Bounded like IO retries: a stream whose window keeps moving past the player (a
     * server publishing faster than the device can load) would otherwise loop forever.
     */
    fun shouldRejoinLiveEdge(errorCode: Int, retriesSoFar: Int): Boolean =
        errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW &&
            retriesSoFar < MAX_IO_RETRIES

    /** Reconnects a live feed that already played gets before JS is told (and tries another feed). */
    const val MAX_LIVE_RECONNECTS = 5

    /**
     * A live feed that played and then dropped: IPTV servers blip (a 503, a 404 between
     * playlist updates, a closed socket) and come back. Any IO failure or falling behind the
     * window is worth rejoining at the live edge, as TiviMate and Plex do; a feed that never
     * played goes through [shouldRetry], so a dead one fails fast and the next feed is tried.
     */
    fun shouldReconnectLive(errorCode: Int, reconnectsSoFar: Int): Boolean =
        (errorCode in IO_ERROR_CODES || errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) &&
            reconnectsSoFar < MAX_LIVE_RECONNECTS

    /** 1, 2, 4, 8, 8 s: about 23 s in all before giving up. */
    fun liveReconnectDelayMs(reconnectsSoFar: Int): Long = 1000L shl reconnectsSoFar.coerceAtMost(3)

    /** How long a live feed may buffer before it counts as dropped. */
    const val LIVE_STALL_MS = 15_000L

    /**
     * Within this much of a live stream's live point counts as live: about one segment, since
     * the place moves in segment steps as the playlist refreshes (at least 10 s).
     */
    fun liveSlackMs(targetDurationMs: Long): Long = maxOf(10_000L, targetDurationMs * 3 / 2)

    /**
     * Media with audio of which no track has a decoder (ALAC, say, which the FFmpeg extension
     * is not built with). ExoPlayer then plays on in silence, or selects the track anyway and
     * fails at decoder init, so the caller has to handle it first. Exceeding capabilities still counts
     * as playable: the track selector picks such a track when there is nothing better.
     */
    fun hasNoPlayableAudio(tracks: Tracks): Boolean =
        tracks.containsType(C.TRACK_TYPE_AUDIO) &&
            !tracks.isTypeSupported(C.TRACK_TYPE_AUDIO, /* allowExceedsCapabilities = */ true)
}

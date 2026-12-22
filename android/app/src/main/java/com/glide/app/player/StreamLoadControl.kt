package com.glide.app.player

import androidx.media3.common.C
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.upstream.DefaultAllocator

/**
 * Read-ahead for a streamed film. media3 (1.11) plays on with 2 s buffered after a stall. On a line
 * slower than the film that lasts 2 s / (1 - line/film): 6 s at 2/3 of the needed speed, then it
 * stalls again (TV log, 2026-12-22). The total wait is the line's; how often it stops is ours. So a
 * stall waits for [STALL_MS], and for [REPEAT_STALL_MS] when the last one was within [REPEAT_WINDOW_MS].
 *
 * Starting and seeking keep media3's own wait, and so does a live channel, whose data only arrives as
 * it airs. Memory: [targetBytes] stays the ceiling. Once it is full loading stops, and the player then
 * plays whatever it has (ExoPlayerImplInternal.shouldTransitionToReadyState).
 */
@UnstableApi
class StreamLoadControl(
    targetBytes: Int,
    minMs: Int = DEFAULT_MIN_BUFFER_MS,
    maxMs: Int = DEFAULT_MAX_BUFFER_MS,
    /** Short, as Telegram takes ~3 s to answer after a jump (docs/telegram.md, seek results). */
    startMs: Int = 1_000,
) : DefaultLoadControl(
    DefaultAllocator(/* trimOnReset = */ true, C.DEFAULT_BUFFER_SEGMENT_SIZE),
    minMs, minMs, maxMs, maxMs, startMs, startMs,
    // Live channels only: a film's wait is decided below.
    DEFAULT_BUFFER_FOR_PLAYBACK_AFTER_REBUFFER_MS, DEFAULT_BUFFER_FOR_PLAYBACK_AFTER_REBUFFER_MS,
    targetBytes,
    /* prioritizeTimeOverSizeThresholds = */ false, false,
    /* backBufferDurationMs = */ 0, /* retainBackBufferFromKeyframe = */ false,
) {
    private val window = Timeline.Window()
    private val period = Timeline.Period()
    private var stalledAt = C.TIME_UNSET
    private var stallNeedMs = STALL_MS

    override fun shouldStartPlayback(parameters: LoadControl.Parameters): Boolean {
        if (!super.shouldStartPlayback(parameters)) return false
        if (!parameters.rebuffering || isLive(parameters)) return true
        // Asked many times per stall; media3 gives each stall the time it began.
        val at = parameters.lastRebufferRealtimeMs
        if (at != stalledAt) {
            stallNeedMs = if (stalledAt != C.TIME_UNSET && at - stalledAt < REPEAT_WINDOW_MS) REPEAT_STALL_MS else STALL_MS
            stalledAt = at
        }
        return Util.getPlayoutDurationForMediaDuration(parameters.bufferedDurationUs, parameters.playbackSpeed) >= stallNeedMs * 1000
    }

    private fun isLive(p: LoadControl.Parameters): Boolean =
        !p.timeline.isEmpty &&
            p.timeline.getWindow(p.timeline.getPeriodByUid(p.mediaPeriodId.periodUid, period).windowIndex, window).isLive

    companion object {
        const val STALL_MS = 5_000L
        const val REPEAT_STALL_MS = 10_000L
        /** The app's own "two stalls in 5 min" (STALL_WINDOW_MS in play.ts). */
        const val REPEAT_WINDOW_MS = 5 * 60_000L
    }
}

package com.glide.app.player

import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.analytics.PlayerId
import androidx.media3.exoplayer.source.MediaSource.MediaPeriodId
import androidx.media3.exoplayer.source.SinglePeriodTimeline
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class StreamLoadControlTest {
    private val control = StreamLoadControl(20 shl 20).apply { onPrepared(PlayerId.UNSET) }

    /** [stall]: when the stall began, or null for a start or a seek. */
    private fun plays(bufferedMs: Long, stall: Long? = null, live: Boolean = false, speed: Float = 1f): Boolean {
        val timeline = SinglePeriodTimeline(
            if (live) C.TIME_UNSET else 7_200_000_000L, /* isSeekable = */ !live, /* isDynamic = */ live,
            /* useLiveConfiguration = */ live, /* manifest = */ null, MediaItem.fromUri("https://example.test/film.mkv"),
        )
        return control.shouldStartPlayback(
            LoadControl.Parameters(
                PlayerId.UNSET, timeline, MediaPeriodId(timeline.getUidOfPeriod(0)), 0L, bufferedMs * 1000, speed,
                /* playWhenReady = */ true, /* rebuffering = */ stall != null, C.TIME_UNSET, stall ?: C.TIME_UNSET,
            ),
        )
    }

    @Test fun `a start or a seek waits as before, even between stalls`() {
        assertFalse(plays(900))
        assertTrue(plays(1_000))
        plays(0, stall = 10_000)
        assertTrue(plays(1_000))
    }

    @Test fun `a stall waits for 5 s, a second one soon after for 10 s`() {
        assertFalse(plays(4_900, stall = 10_000))
        assertTrue(plays(5_000, stall = 10_000))
        assertFalse(plays(5_000, stall = 40_000))
        assertFalse(plays(9_900, stall = 40_000)) // the same stall, asked again
        assertTrue(plays(10_000, stall = 40_000))
        assertTrue(plays(5_000, stall = 40_000 + StreamLoadControl.REPEAT_WINDOW_MS))
    }

    @Test fun `faster playback needs more of the film`() {
        assertFalse(plays(9_900, stall = 10_000, speed = 2f))
        assertTrue(plays(10_000, stall = 10_000, speed = 2f))
    }

    @Test fun `a live channel keeps media3's 2 s`() {
        assertFalse(plays(1_900, stall = 10_000, live = true))
        assertTrue(plays(2_000, stall = 10_000, live = true))
        assertTrue(plays(2_000, stall = 40_000, live = true))
    }
}

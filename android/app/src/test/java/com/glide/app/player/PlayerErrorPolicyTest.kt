package com.glide.app.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlayerErrorPolicyTest {

    @Test
    fun `retries a dropped connection until the budget runs out`() {
        val unspecifiedIo = 2000
        assertTrue(PlayerErrorPolicy.shouldRetry(unspecifiedIo, 0))
        assertTrue(PlayerErrorPolicy.shouldRetry(unspecifiedIo, 2))
        assertFalse(PlayerErrorPolicy.shouldRetry(unspecifiedIo, 3))
    }

    /** Retrying these only delays the message the user needs to see. */
    @Test
    fun `never retries a failure that cannot change its mind`() {
        for (code in listOf(2004, 2005, 2006, 2007, 2008)) {
            assertFalse("error $code should not be retried", PlayerErrorPolicy.shouldRetry(code, 0))
        }
    }

    @Test
    fun `leaves failures outside the source range alone`() {
        assertFalse(PlayerErrorPolicy.shouldRetry(1002, 0)) // behind live window
        assertFalse(PlayerErrorPolicy.shouldRetry(3001, 0)) // malformed container
        assertFalse(PlayerErrorPolicy.shouldRetry(4001, 0)) // decoder init failed
    }

    @Test
    fun `rejoins the live edge only for a stream that fell behind`() {
        assertTrue(PlayerErrorPolicy.shouldRejoinLiveEdge(1002, 0))
        assertFalse(PlayerErrorPolicy.shouldRejoinLiveEdge(2005, 0))
        // A window that keeps outrunning the player gives up instead of looping.
        assertFalse(PlayerErrorPolicy.shouldRejoinLiveEdge(1002, PlayerErrorPolicy.MAX_IO_RETRIES))
    }

    @Test
    fun `a live feed that played reconnects through blips a file would not retry`() {
        // 404/503 between playlist updates, a dropped socket, behind the window: all rejoin.
        for (code in listOf(2000, 2001, 2004, 2005, 1002)) {
            assertTrue("live error $code should reconnect", PlayerErrorPolicy.shouldReconnectLive(code, 0))
        }
        assertFalse(PlayerErrorPolicy.shouldReconnectLive(4001, 0)) // a decoder failure is not the network
        assertFalse(PlayerErrorPolicy.shouldReconnectLive(2000, PlayerErrorPolicy.MAX_LIVE_RECONNECTS))
    }

    @Test
    fun `live reconnects back off 1, 2, 4, 8 s and stay at 8`() {
        assertEquals(listOf(1000L, 2000L, 4000L, 8000L, 8000L), (0..4).map { PlayerErrorPolicy.liveReconnectDelayMs(it) })
    }

    @Test
    fun `live counts as live within about one segment, at least 10 s`() {
        assertEquals(10_000L, PlayerErrorPolicy.liveSlackMs(0))
        assertEquals(10_000L, PlayerErrorPolicy.liveSlackMs(6_000))
        assertEquals(15_000L, PlayerErrorPolicy.liveSlackMs(10_000))
    }

    @Test
    fun `restarts from the beginning only when a resume point is out of range`() {
        assertTrue(PlayerErrorPolicy.shouldRestartFromBeginning(2008, openingAtResumePoint = true))
        // Opened at zero, or already playing: starting over would not help, or would surprise.
        assertFalse(PlayerErrorPolicy.shouldRestartFromBeginning(2008, openingAtResumePoint = false))
        assertFalse(PlayerErrorPolicy.shouldRestartFromBeginning(2000, openingAtResumePoint = true))
    }
}

package com.glide.app.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import android.net.Uri

@RunWith(RobolectricTestRunner::class)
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

    @Test
    fun loopbackLinks() {
        for (u in listOf("http://127.0.0.1:11470/a.mkv", "http://127.1.2.3/x", "http://localhost:8080/", "http://[::1]:11470/a"))
            assertTrue(u, PlayerErrorPolicy.isLoopback(u))
        for (u in listOf("http://192.168.1.5/a", "http://10.0.0.2/a", "https://example.com/a", "content://x/y", null, "not a uri %%"))
            assertFalse(u.toString(), PlayerErrorPolicy.isLoopback(u))
    }

    @Test
    fun sourceAppStoppedOnlyForLoopbackConnectionFailures() {
        assertTrue(PlayerErrorPolicy.sourceAppStopped(2001, "http://127.0.0.1:11470/a"))
        assertTrue(PlayerErrorPolicy.sourceAppStopped(2002, "http://127.0.0.1:11470/a"))
        assertFalse(PlayerErrorPolicy.sourceAppStopped(2004, "http://127.0.0.1:11470/a"))
        assertFalse(PlayerErrorPolicy.sourceAppStopped(2001, "http://192.168.1.5/a"))
    }

    private fun http(code: Int) = HttpDataSource.InvalidResponseCodeException(
        code, null, null, emptyMap(), DataSpec(Uri.EMPTY), ByteArray(0))

    private fun refusal(code: Int, body: String, url: String = "https://pixeldrain.dev/api/file/abc") =
        HttpDataSource.InvalidResponseCodeException(code, null, null, emptyMap(), DataSpec(Uri.parse(url)), body.toByteArray())

    @Test
    fun `a server's own limit names its host, an ordinary refusal does not`() {
        assertEquals("pixeldrain.dev", PlayerErrorPolicy.limitedHost(refusal(403, """{"success":false,"value":"max_concurrent_downloads"}""")))
        assertEquals("pixeldrain.dev", PlayerErrorPolicy.limitedHost(refusal(403, """{"value":"ip_download_limited_captcha_required"}""")))
        assertEquals(null, PlayerErrorPolicy.limitedHost(refusal(403, "<Error><Code>ExpiredRequest</Code></Error>", "https://x.r2.cloudflarestorage.com/a")))
        assertEquals(null, PlayerErrorPolicy.limitedHost(refusal(404, """{"value":"not_found"}""")))
    }

    @Test
    fun `a refused or broken link fails at once, a busy server still retries`() {
        assertTrue(PlayerErrorPolicy.refused(http(403)))
        assertTrue(PlayerErrorPolicy.refused(http(400)))
        assertFalse(PlayerErrorPolicy.refused(http(429)))
        assertTrue(PlayerErrorPolicy.refused(http(502)))
        assertFalse(PlayerErrorPolicy.refused(http(503)))
        assertFalse(PlayerErrorPolicy.refused(java.io.IOException()))
    }

    @Test
    fun `an error in the last minute or 3 percent is the end`() {
        assertTrue(PlayerErrorPolicy.brokenTail(2_851_000, 2_874_000))   // From S1E1: 23 s left
        assertTrue(PlayerErrorPolicy.brokenTail(9_800_000, 10_016_000))  // a film: 3% is 300 s
        assertFalse(PlayerErrorPolicy.brokenTail(1_000_000, 2_874_000))
        assertFalse(PlayerErrorPolicy.brokenTail(0, 0))                  // length unknown
    }
}

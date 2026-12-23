package com.glide.app.player

import android.net.Uri
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.net.ServerSocket
import kotlin.concurrent.thread

/** Media3's own HTTP reader against a server that answers ranges (206) or ignores them (200, whole file). */
@RunWith(RobolectricTestRunner::class)
class RangeGuardTest {
    private val size = 64L shl 20

    /** Serves one request; returns the port and how many body bytes went out. */
    private fun serve(ranges: Boolean, sent: LongArray): Int {
        val ss = ServerSocket(0)
        thread(isDaemon = true) {
            ss.use { s ->
                s.accept().use { c ->
                    val head = c.getInputStream().bufferedReader().let { r -> generateSequence { r.readLine() }.takeWhile { it.isNotEmpty() }.toList() }
                    val from = head.firstNotNullOfOrNull { Regex("""Range: bytes=(\d+)-""",RegexOption.IGNORE_CASE).find(it) }?.groupValues?.get(1)?.toLong() ?: 0
                    val out = c.getOutputStream()
                    val start = if (ranges) from else 0
                    val status = if (ranges && from > 0) "206 Partial Content" else "200 OK"
                    out.write("HTTP/1.1 $status\r\nContent-Length: ${size - start}\r\nContent-Type: video/x-matroska\r\n\r\n".toByteArray())
                    val buf = ByteArray(65536)
                    try { while (sent[0] < size - start) { out.write(buf); sent[0] += buf.size } } catch (_: Exception) { }
                }
            }
        }
        return ss.localPort
    }

    private fun open(port: Int, at: Long) =
        AddonSource.RangeGuard(DefaultHttpDataSource.Factory().createDataSource(), exempt = { false })
            .apply { open(DataSpec(Uri.parse("http://127.0.0.1:$port/film.mkv"), at, androidx.media3.common.C.LENGTH_UNSET.toLong())) }

    @Test
    fun aServerThatSendsTheWholeFileIsStoppedAtItsHeaders() {
        val sent = LongArray(1)
        val port = serve(ranges = false, sent)
        val e = runCatching { open(port, 48L shl 20) }.exceptionOrNull()
        assertTrue("$e", e is AddonSource.NoRanges)
        // Not the 48 MB before the spot: at most what the socket buffers held.
        assertTrue("${sent[0]} bytes sent", sent[0] < (16L shl 20))
    }

    @Test
    fun rangesAndSmallSkipsGoThrough() {
        open(serve(ranges = true, LongArray(1)), 48L shl 20).close()
        // From the start, or a short skip on a server without ranges: fine.
        open(serve(ranges = false, LongArray(1)), 0).close()
        open(serve(ranges = false, LongArray(1)), 512L shl 10).close()
    }

    @Test
    fun aConnectionLeftIdleIsGivenUpAtOnce() {
        var clock = 0L
        fun guard(ranges: Boolean, at: Long) =
            AddonSource.RangeGuard(DefaultHttpDataSource.Factory().createDataSource(), exempt = { false }, now = { clock }).apply {
                open(DataSpec(Uri.parse("http://127.0.0.1:${serve(ranges, LongArray(1))}/film.mkv"), at, androidx.media3.common.C.LENGTH_UNSET.toLong()))
            }
        val buf = ByteArray(1024)
        val film = guard(ranges = true, at = 48L shl 20)
        clock += AddonSource.IDLE_MS // a short pause: read on
        assertTrue(film.read(buf, 0, buf.size) > 0)
        clock += AddonSource.IDLE_MS + 1
        assertTrue(runCatching { film.read(buf, 0, buf.size) }.exceptionOrNull() is java.io.IOException)
        film.close()
        // A server that only sends from the start could not go on from here: keep its connection.
        val whole = guard(ranges = false, at = 0)
        clock += AddonSource.IDLE_MS * 10
        assertTrue(whole.read(buf, 0, buf.size) > 0)
        whole.close()
    }

    @Test
    fun homeNetworkServers() {
        for (u in listOf("http://192.168.1.5:8000/a.mkv", "http://10.0.0.2/a", "http://172.20.1.1/a", "http://nas/a", "http://nas.local/a", "http://127.0.0.1:11470/a", "http://[fd00::1]/a"))
            assertTrue(u, PlayerErrorPolicy.isHomeNetwork(u))
        for (u in listOf("https://example.com/a", "https://fdroid.org/a", "http://172.32.0.1/a", "https://video-downloads.googleusercontent.com/x", null))
            assertFalse(u.toString(), PlayerErrorPolicy.isHomeNetwork(u))
    }
}

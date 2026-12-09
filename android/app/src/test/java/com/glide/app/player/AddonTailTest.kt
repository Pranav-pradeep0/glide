package com.glide.app.player

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap

/** A big file: the player reads its start, then its index at the end, then the place to play. */
@RunWith(RobolectricTestRunner::class)
class AddonTailTest {
    private val link = Uri.parse("https://pixeldrain.example/api/file/abc")
    private val size = 100L shl 20

    /** Byte i of the file is (i % 251). Records the position of each open. */
    private class Server(val size: Long, val opens: MutableList<Long>) : DataSource {
        private var pos = 0L
        private var end = 0L
        override fun addTransferListener(l: TransferListener) {}
        override fun open(dataSpec: DataSpec): Long {
            opens += dataSpec.position
            pos = dataSpec.position
            end = if (dataSpec.length == C.LENGTH_UNSET.toLong()) size else minOf(size, pos + dataSpec.length)
            return end - pos
        }
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            if (pos >= end) return C.RESULT_END_OF_INPUT
            val n = minOf(length.toLong(), end - pos).toInt()
            for (i in 0 until n) buffer[offset + i] = ((pos + i) % 251).toByte()
            pos += n
            return n
        }
        override fun getUri() = Uri.parse("https://pixeldrain.example/api/file/abc")
        override fun close() {}
    }

    private fun read(ds: DataSource, n: Int): ByteArray {
        val out = ByteArray(n)
        var got = 0
        while (got < n) { val r = ds.read(out, got, n - got); if (r == C.RESULT_END_OF_INPUT) break; got += r }
        return out.copyOf(got)
    }

    @Test
    fun theIndexAtTheEndIsReadFromTheFetchedEnd() {
        val opens = Collections.synchronizedList(mutableListOf<Long>())
        val tails = ConcurrentHashMap<Uri, AddonSource.TailBytes>()
        val source = AddonSource.Tail(Server(size, opens), { Server(size, opens) }, tails)

        assertEquals(size, source.open(DataSpec(link)))
        source.close()
        val cues = size - 300_000
        assertEquals(300_000L, source.open(DataSpec(link, cues, C.LENGTH_UNSET.toLong())))
        val got = read(source, 300_000)
        source.close()

        assertArrayEquals(ByteArray(300_000) { ((cues + it) % 251).toByte() }, got)
        // The start, and the end once (in the background); the index read itself asked nothing.
        assertEquals(listOf(0L, size - AddonSource.TAIL_BYTES), opens.sorted())
    }

    @Test
    fun aReadBeforeTheFetchedEndGoesToTheServer() {
        val opens = Collections.synchronizedList(mutableListOf<Long>())
        val source = AddonSource.Tail(Server(size, opens), { Server(size, opens) }, ConcurrentHashMap())
        source.open(DataSpec(link)); source.close()
        source.open(DataSpec(link, 5_000_000, 10)); source.close()
        assertEquals(true, 5_000_000L in opens)
    }
}

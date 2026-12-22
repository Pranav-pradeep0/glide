package com.glide.app.player

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.ByteArrayOutputStream
import java.io.IOException

/** mkvmerge's first SeekHead pointing to a second one at the end, which lists the Cues. */
@RunWith(RobolectricTestRunner::class)
class MkvIndexSourceTest {
    private companion object { const val SEG = 12 + 12 }
    private fun bytes(vararg v: Int) = ByteArray(v.size) { v[it].toByte() }
    private fun be(v: Long, w: Int) = ByteArray(w) { (v shr (8 * (w - 1 - it))).toByte() }
    private fun el(id: ByteArray, body: ByteArray) = id + bytes(0x80 or body.size) + body // sizes under 127
    private fun seek(id: ByteArray, pos: Long, w: Int) =
        el(bytes(0x4D, 0xBB), el(bytes(0x53, 0xAB), id) + el(bytes(0x53, 0xAC), be(pos, w)))

    private val seekHeadId = bytes(0x11, 0x4D, 0x9B, 0x74)
    private val cuesId = bytes(0x1C, 0x53, 0xBB, 0x6B)
    private val infoId = bytes(0x15, 0x49, 0xA9, 0x66)
    private val ebml = el(bytes(0x1A, 0x45, 0xDF, 0xA3), bytes(0x42, 0x82, 0x84, 0x6D, 0x6B, 0x76, 0x76))

    /** Segment with unknown size, a first SeekHead of [first], then filler; the second table is returned separately. */
    private fun file(first: ByteArray, prefix: ByteArray = ByteArray(0)): ByteArray {
        val seg = bytes(0x18, 0x53, 0x80, 0x67, 0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF)
        val tail = ByteArray(6000) { (it % 251).toByte() }
        return ebml + seg + prefix + el(seekHeadId, first) + tail
    }
    private val segStart = SEG

    private fun second(vararg entries: ByteArray) = el(seekHeadId, entries.reduce { a, b -> a + b }) + ByteArray(50)
    private val goodSecond = second(seek(cuesId, 1234, 4))

    /** The second table is at 99 and real Cues at 1234, both from the Segment's start. */
    private fun patched(f: ByteArray, sec: ByteArray?, n: Int = f.size): Pair<Long?, ByteArray> {
        val c = f.copyOf()
        val r = MkvIndex.patchSeekHead(c, n) { pos, _ -> if (pos == SEG + 99L) sec else if (pos == SEG + 1234L) cuesId else null }
        return r to c
    }

    /** Follows [tables] (position from the Segment's start to bytes); also returns the positions read. */
    private fun chain(f: ByteArray, vararg tables: Pair<Long, ByteArray>): Triple<Long?, ByteArray, List<Long>> {
        val c = f.copyOf()
        val reads = ArrayList<Long>()
        val r = MkvIndex.patchSeekHead(c, c.size) { pos, _ -> reads += pos - SEG; tables.firstOrNull { it.first == pos - SEG }?.second }
        return Triple(r, c, reads)
    }

    @Test fun threeHopChainIsFollowed() {
        val f = file(seek(seekHeadId, 99, 4))
        val (r, c, reads) = chain(f, 99L to second(seek(seekHeadId, 300, 4)), 300L to second(seek(infoId, 5, 4), seek(seekHeadId, 600, 4)),
            600L to goodSecond, 1234L to cuesId)
        assertEquals(segStart + 1234L, r)
        assertArrayEquals(patched(f, goodSecond).second, c)
        assertEquals(listOf(99L, 300L, 600L, 1234L), reads)
    }

    @Test fun fourHopsAreFollowedAndNoMore() {
        fun link(to: Long) = second(seek(seekHeadId, to, 4))
        val f = file(seek(seekHeadId, 100, 4))
        assertEquals(segStart + 1234L, chain(f, 100L to link(200), 200L to link(300), 300L to link(400), 400L to goodSecond, 1234L to cuesId).first)
        val (r, c, reads) = chain(f, 100L to link(200), 200L to link(300), 300L to link(400), 400L to link(500), 500L to goodSecond, 1234L to cuesId)
        assertNull(r); assertArrayEquals(f, c)
        assertEquals(listOf(100L, 200L, 300L, 400L), reads)
    }

    @Test fun loopIsReadOnceAndUnchanged() {
        val f = file(seek(seekHeadId, 99, 4))
        // 99 -> 300 -> 99, and 300 -> the first table itself (0)
        val (r, c, reads) = chain(f, 99L to second(seek(seekHeadId, 300, 4)), 300L to second(seek(seekHeadId, 99, 4), seek(seekHeadId, 0, 4)))
        assertNull(r); assertArrayEquals(f, c)
        assertEquals(listOf(99L, 300L), reads)
    }

    @Test fun wrongOrUnreadableCuesTargetIsUnchanged() {
        val f = file(seek(seekHeadId, 99, 4))
        for (target in listOf(infoId, cuesId.copyOf(3), ByteArray(0), null)) {
            val tables = listOfNotNull(99L to goodSecond, target?.let { 1234L to it }).toTypedArray()
            val (r, c, _) = chain(f, *tables)
            assertNull(r); assertArrayEquals(f, c)
        }
    }

    @Test fun reportSaysWhyAndLists() {
        val f = file(seek(seekHeadId, 99, 4))
        val report = MkvIndex.Report()
        assertNull(MkvIndex.patchSeekHead(f, f.size, report) { pos, _ -> if (pos == SEG + 99L) goodSecond else infoId })
        assertTrue(report.unlisted)
        assertEquals("no Cues at ${SEG + 1234}, where the SeekHead at ${SEG + 99} says", report.why)
        assertEquals(listOf("SeekHead at $SEG: SeekHead@${SEG + 99}", "SeekHead at ${SEG + 99}: Cues@${SEG + 1234}"), report.lines)
    }

    @Test fun chainedSeekHeadIsPatched() {
        val f = file(seek(seekHeadId, 99, 4))
        val (r, c) = patched(f, goodSecond)
        assertEquals(segStart + 1234L, r)
        assertEquals(f.size, c.size)
        assertTrue(!f.contentEquals(c))
        // seek id became Cues, position 1234 in the same 4 bytes
        val i = (0..c.size - 4).first { k -> (0 until 4).all { c[k + it] == cuesId[it] } }
        assertTrue(i > 0)
        assertArrayEquals(bytes(0x53, 0xAC, 0x84, 0, 0, 0x04, 0xD2), c.copyOfRange(i + 4, i + 11))
    }

    @Test fun voidAndCrcBeforeAndInsideAreAllowed() {
        val f = file(el(bytes(0xBF), ByteArray(4)) + seek(seekHeadId, 99, 4), prefix = el(bytes(0xEC), ByteArray(3)))
        assertEquals(segStart + 1234L, patched(f, goodSecond).first)
    }

    @Test fun cuesAlreadyListedIsUnchanged() {
        val f = file(seek(cuesId, 500, 4))
        val (r, c) = patched(f, goodSecond)
        assertNull(r); assertArrayEquals(f, c)
    }

    @Test fun secondTableWithoutCuesIsUnchanged() {
        val f = file(seek(seekHeadId, 99, 4))
        val (r, c) = patched(f, second(seek(infoId, 10, 4)))
        assertNull(r); assertArrayEquals(f, c)
    }

    @Test fun positionTooWideIsUnchanged() {
        val f = file(seek(seekHeadId, 99, 2))
        val (r, c) = patched(f, second(seek(cuesId, 70000, 4)))
        assertNull(r); assertArrayEquals(f, c)
    }

    @Test fun narrowEntryGetsZeroPadding() {
        val f = file(seek(seekHeadId, 99, 4))
        assertEquals(segStart + 1234L, patched(f, second(seek(cuesId, 1234, 2))).first)
    }

    @Test fun garbageAndTruncationAreUnchanged() {
        val f = file(seek(seekHeadId, 99, 4))
        for (n in listOf(0, 3, 20, segStart + 8, segStart + 20)) {
            val (r, c) = patched(f, goodSecond, n)
            assertNull("n=$n", r); assertArrayEquals(f, c)
        }
        val junk = ByteArray(4096) { (it * 31).toByte() }
        assertNull(patched(junk, goodSecond).first)
        assertNull(patched(f, goodSecond.copyOf(10)).first)
        assertNull(patched(f, null).first)
    }

    /** Hands out 1..3 bytes per read, and a head read that fails when [failAt] bytes are served. */
    private class Fake(val data: ByteArray, val step: Int, val failAfter: Int = -1) : DataSource {
        var pos = 0; var closed = 0
        override fun addTransferListener(l: TransferListener) {}
        override fun open(dataSpec: DataSpec): Long { pos = dataSpec.position.toInt(); return data.size - dataSpec.position }
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            if (failAfter in 0..pos) throw IOException("boom")
            if (pos >= data.size) return C.RESULT_END_OF_INPUT
            val n = minOf(length, step, data.size - pos)
            System.arraycopy(data, pos, buffer, offset, n); pos += n
            return n
        }
        override fun getUri(): Uri? = Uri.parse("https://x/f.mkv")
        override fun close() { closed++ }
    }

    /** The lookup source: serves [table] at the second table's place and [cues] at the Cues'. */
    private class Lookup(val table: ByteArray, val cues: ByteArray) : DataSource {
        var data = table; var pos = 0
        override fun addTransferListener(l: TransferListener) {}
        override fun open(dataSpec: DataSpec): Long {
            data = when (dataSpec.position) { SEG + 99L -> table; SEG + 1234L -> cues; else -> error("asked at ${dataSpec.position}") }
            pos = 0
            return data.size.toLong()
        }
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            if (pos >= data.size) return C.RESULT_END_OF_INPUT
            val n = minOf(length, 2, data.size - pos); System.arraycopy(data, pos, buffer, offset, n); pos += n; return n
        }
        override fun getUri(): Uri? = null
        override fun close() {}
    }

    private fun readAll(s: DataSource, chunk: Int): ByteArray {
        val out = ByteArrayOutputStream(); val b = ByteArray(chunk)
        while (true) { val r = s.read(b, 0, chunk); if (r == C.RESULT_END_OF_INPUT) break; out.write(b, 0, r) }
        return out.toByteArray()
    }

    @Test fun wrapperServesOriginalBytesExceptTheEntry() {
        val f = file(seek(seekHeadId, 99, 4))
        val want = patched(f, goodSecond).second
        for (step in listOf(1, 2, 3, 100, 5000)) for (chunk in listOf(1, 5, 4096, 10000)) {
            val inner = Fake(f, step)
            val found = HashMap<Uri, Pair<Long, ByteArray>>()
            val src = MkvIndexSource(inner, { Lookup(goodSecond, cuesId) }, found)
            assertEquals((f.size).toLong(), src.open(DataSpec(Uri.parse("https://x/f.mkv"))))
            assertEquals(0, src.read(ByteArray(3), 0, 0))
            assertArrayEquals("step=$step chunk=$chunk", want, readAll(src, chunk))
            assertEquals(C.RESULT_END_OF_INPUT, src.read(ByteArray(3), 0, 3))
            src.close()
            assertEquals(1, found.size)
            // Opened again from the start: the same bytes, nothing asked.
            val again = MkvIndexSource(Fake(f, step), { error("no lookup") }, found)
            again.open(DataSpec(Uri.parse("https://x/f.mkv")))
            assertArrayEquals(want, readAll(again, chunk))
        }
    }

    /** A lookup that fails with [error] on open. */
    private class Failing(val error: IOException) : DataSource {
        override fun addTransferListener(l: TransferListener) {}
        override fun open(dataSpec: DataSpec): Long = throw error
        override fun read(buffer: ByteArray, offset: Int, length: Int) = C.RESULT_END_OF_INPUT
        override fun getUri(): Uri? = null
        override fun close() {}
    }

    @Test fun failedLookupPlaysAsBeforeAndCancelStops() {
        val f = file(seek(seekHeadId, 99, 4))
        for (e in listOf(IOException("gone"), java.net.SocketTimeoutException("slow"), java.io.InterruptedIOException("timeout"))) {
            val src = MkvIndexSource(Fake(f, 100), { Failing(e) }, HashMap())
            src.open(DataSpec(Uri.parse("https://x/f.mkv")))
            assertArrayEquals(f, readAll(src, 500))
        }
        var opened = 0
        val two = file(seek(seekHeadId, 99, 4) + seek(seekHeadId, 300, 4))
        val src = MkvIndexSource(Fake(two, 100), { opened++; Failing(IOException(java.io.InterruptedIOException())) }, HashMap())
        try { src.open(DataSpec(Uri.parse("https://x/f.mkv"))); error("should throw") } catch (e: IOException) { assertEquals(1, opened) }
    }

    @Test fun nonMkvAndShortFilesPassThrough() {
        for (len in listOf(0, 1, 100, 4096, 9000)) {
            val d = ByteArray(len) { (it % 200).toByte() }
            val src = MkvIndexSource(Fake(d, 2), { error("no lookup") }, HashMap())
            assertEquals(len.toLong(), src.open(DataSpec(Uri.parse("https://x/a"))))
            assertArrayEquals(d, readAll(src, 64))
        }
    }

    @Test fun readErrorWhileFillingHeadSurfaces() {
        val src = MkvIndexSource(Fake(ByteArray(9000), 100, failAfter = 300), { error("no") }, HashMap())
        try { src.open(DataSpec(Uri.parse("https://x/a"))); error("should throw") } catch (e: IOException) { assertEquals("boom", e.message) }
    }

    @Test fun seekedOpenPassesThrough() {
        val d = ByteArray(9000) { it.toByte() }
        val src = MkvIndexSource(Fake(d, 50), { error("no") }, HashMap())
        assertEquals(8000L, src.open(DataSpec.Builder().setUri(Uri.parse("https://x/a")).setPosition(1000).build()))
        assertArrayEquals(d.copyOfRange(1000, 9000), readAll(src, 700))
    }
}

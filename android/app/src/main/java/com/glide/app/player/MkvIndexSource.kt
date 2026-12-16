package com.glide.app.player

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec

/**
 * Some MKV films can't seek although they have an index. mkvmerge can put a single entry in the
 * first table of contents (SeekHead) that points to a second one at the file's end, and only that
 * second one lists the index (Cues). Media3 reads just the first, so it calls the file unseekable.
 * [patchSeekHead] rewrites that one entry in the bytes handed to the extractor so it points
 * straight at the Cues; [MkvIndexSource] applies it to a file's first bytes. The length never changes.
 */
object MkvIndex {
    const val HEAD = 4096
    private const val EBML = 0x1A45DFA3L
    private const val SEGMENT = 0x18538067L
    private const val SEEK_HEAD = 0x114D9B74L
    private const val CUES = 0x1C53BB6BL
    private const val SEEK = 0x4DBBL
    private const val SEEK_ID = 0x53ABL
    private const val SEEK_POS = 0x53ACL
    private const val VOID = 0xECL
    private const val CRC32 = 0xBFL

    /** An element's id and size read at [at]; [data] is where its content starts, [size] -1 when unknown. */
    private class Head(val id: Long, val data: Int, val size: Long)

    private fun head(b: ByteArray, at: Int, n: Int): Head? {
        if (at < 0 || at >= n) return null
        val idLen = Integer.numberOfLeadingZeros(b[at].toInt() and 0xFF) - 24 + 1
        if (idLen !in 1..4 || at + idLen >= n) return null
        var id = 0L
        for (i in 0 until idLen) id = (id shl 8) or (b[at + i].toLong() and 0xFF)
        val s = at + idLen
        val sLen = Integer.numberOfLeadingZeros(b[s].toInt() and 0xFF) - 24 + 1
        if (sLen !in 1..8 || s + sLen > n) return null
        var size = (b[s].toLong() and 0xFF) and ((1L shl (8 - sLen)) - 1)
        var ones = size == (1L shl (8 - sLen)) - 1
        for (i in 1 until sLen) {
            val v = b[s + i].toLong() and 0xFF
            if (v != 0xFFL) ones = false
            size = (size shl 8) or v
        }
        return Head(id, s + sLen, if (ones) -1 else size)
    }

    private fun uint(b: ByteArray, at: Int, len: Int): Long? {
        if (len !in 1..8) return null
        var v = 0L
        for (i in 0 until len) v = (v shl 8) or (b[at + i].toLong() and 0xFF)
        return if (v < 0) null else v
    }

    /** A Seek entry: what it points to, where, and where its SeekPosition number sits. */
    private class Entry(val id: Long, val pos: Long, val posAt: Int, val posLen: Int, val idAt: Int)

    /** The entries of the SeekHead whose content is b[from, to); null when anything is off. */
    private fun entries(b: ByteArray, from: Int, to: Int): List<Entry>? {
        val out = ArrayList<Entry>()
        var p = from
        while (p < to) {
            val h = head(b, p, to) ?: return null
            if (h.size < 0 || h.size > to - h.data) return null
            val end = h.data + h.size.toInt()
            if (h.id == SEEK) {
                var id = -1L; var idAt = -1; var pos = -1L; var posAt = -1; var posLen = 0
                var q = h.data
                while (q < end) {
                    val c = head(b, q, end) ?: return null
                    if (c.size < 0 || c.size > end - c.data) return null
                    val len = c.size.toInt()
                    if (c.id == SEEK_ID && len == 4) { id = uint(b, c.data, len) ?: return null; idAt = c.data }
                    if (c.id == SEEK_POS) { pos = uint(b, c.data, len) ?: return null; posAt = c.data; posLen = len }
                    q = c.data + len
                }
                if (id >= 0 && pos >= 0) out += Entry(id, pos, posAt, posLen, idAt)
            } else if (h.id != VOID && h.id != CRC32) return null
            p = end
        }
        return out
    }

    /**
     * If [head] (n valid bytes, a file's start) has a first SeekHead with no Cues but one entry
     * pointing to a second SeekHead that has them, rewrites that entry in place and returns the
     * Cues' absolute position. [readAt] reads up to the asked bytes at an absolute position.
     * Any doubt (short read, odd length, a position too wide for the entry): null, bytes untouched.
     */
    fun patchSeekHead(head: ByteArray, n: Int, readAt: (Long, Int) -> ByteArray?): Long? = try {
        patch(head, minOf(n, head.size), readAt)
    } catch (e: RuntimeException) {
        null
    }

    private fun patch(b: ByteArray, n: Int, readAt: (Long, Int) -> ByteArray?): Long? {
        val ebml = head(b, 0, n) ?: return null
        if (ebml.id != EBML || ebml.size < 0 || ebml.size > n - ebml.data) return null
        val seg = head(b, ebml.data + ebml.size.toInt(), n) ?: return null
        if (seg.id != SEGMENT) return null
        val segStart = seg.data
        // the SeekHead must be the Segment's first child (a Void or CRC-32 may come before it)
        var p = segStart
        var sh: Head
        while (true) {
            sh = head(b, p, n) ?: return null
            if (sh.id != VOID && sh.id != CRC32) break
            if (sh.size < 0 || sh.size > n - sh.data) return null
            p = sh.data + sh.size.toInt()
        }
        if (sh.id != SEEK_HEAD || sh.size < 0 || sh.size > n - sh.data) return null
        val list = entries(b, sh.data, sh.data + sh.size.toInt()) ?: return null
        if (list.any { it.id == CUES }) return null
        val link = list.singleOrNull { it.id == SEEK_HEAD } ?: return null
        val second = readAt(segStart + link.pos, HEAD) ?: return null
        val h2 = head(second, 0, second.size) ?: return null
        if (h2.id != SEEK_HEAD || h2.size < 0 || h2.size > second.size - h2.data) return null
        val cues = entries(second, h2.data, h2.data + h2.size.toInt())?.singleOrNull { it.id == CUES } ?: return null
        if (link.posLen < 8 && cues.pos >= (1L shl (8 * link.posLen))) return null
        for (i in 0 until 4) b[link.idAt + i] = (CUES shr (8 * (3 - i))).toByte()
        for (i in 0 until link.posLen) b[link.posAt + i] = (cues.pos shr (8 * (link.posLen - 1 - i))).toByte()
        return segStart + cues.pos
    }
}

/**
 * Applies [MkvIndex.patchSeekHead] to the first bytes of every file opened from its start; all
 * else passes straight through. [second] gives another source for the lookup (served from the end
 * [AddonSource.Tail] already fetched, when it is inside). What a lookup found is kept in
 * [found] (one per player) so a re-open from the start asks nothing; a failed lookup is not kept.
 */
@OptIn(UnstableApi::class)
class MkvIndexSource(
    private val inner: DataSource,
    private val second: () -> DataSource,
    private val found: MutableMap<Uri, Pair<Long, ByteArray>>,
) : DataSource by inner {
    private var head: ByteArray? = null
    private var headPos = 0
    private var headEnd = 0
    private var innerEnded = false

    override fun open(dataSpec: DataSpec): Long {
        head = null
        innerEnded = false
        val length = inner.open(dataSpec)
        if (dataSpec.position != 0L || (dataSpec.length != C.LENGTH_UNSET.toLong() && dataSpec.length <= MkvIndex.HEAD)) return length
        // A read error here surfaces from open(); the caller closes the source, as for any failed open.
        val b = ByteArray(MkvIndex.HEAD)
        var n = 0
        while (n < b.size) {
            val r = inner.read(b, n, b.size - n)
            if (r == C.RESULT_END_OF_INPUT) { innerEnded = true; break }
            n += r
        }
        var last: Pair<Long, ByteArray>? = null
        val uri = dataSpec.uri
        val cues = MkvIndex.patchSeekHead(b, n) { pos, len ->
            found[uri]?.takeIf { it.first == pos }?.let { last = it; return@patchSeekHead it.second }
            lookup(dataSpec, pos, len)?.also { last = pos to it }
        }
        if (cues != null) {
            last?.let { found[uri] = it }
            com.glide.app.Trace.log("http", "index found through the file's second table of contents (at ${cues / 1024}KB)")
        }
        head = b; headPos = 0; headEnd = n
        return length
    }

    private fun lookup(spec: DataSpec, pos: Long, len: Int): ByteArray? {
        val ds = second()
        return try {
            ds.open(DataSpec.Builder().setUri(spec.uri).setPosition(pos).setHttpRequestHeaders(spec.httpRequestHeaders).build())
            val out = ByteArray(len)
            var n = 0
            while (n < len) {
                val r = ds.read(out, n, len - n)
                if (r == C.RESULT_END_OF_INPUT) break
                n += r
            }
            out.copyOf(n)
        } catch (e: java.io.IOException) {
            null
        } finally {
            runCatching { ds.close() }
        }
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        val b = head
        if (b != null && headPos < headEnd) {
            val n = minOf(length, headEnd - headPos)
            System.arraycopy(b, headPos, buffer, offset, n)
            headPos += n
            return n
        }
        if (innerEnded) return C.RESULT_END_OF_INPUT
        return inner.read(buffer, offset, length)
    }

    override fun close() {
        head = null
        inner.close()
    }
}

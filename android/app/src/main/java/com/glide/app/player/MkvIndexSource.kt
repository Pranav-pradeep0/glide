package com.glide.app.player

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import com.glide.app.Trace
import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import java.nio.ByteBuffer
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * Some MKV films can't seek although they have an index. mkvmerge can put a single entry in the
 * first table of contents (SeekHead) that points to a second one at the file's end, and only that
 * second one lists the index (Cues); some release groups chain three. Media3 reads just the first, so
 * it calls the file unseekable. [patchSeekHead] rewrites that one entry in the bytes handed to the extractor so it points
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
    /** Tables read after the first; a table already read is never read again. */
    private const val MAX_HOPS = 4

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

    /** For the test build's log: what a lookup saw, and why it gave up. [unlisted]: an MKV whose tables list no usable Cues. */
    class Report {
        val lines = ArrayList<String>()
        var why = ""
        var unlisted = false
    }

    private fun name(id: Long) = when (id) {
        SEEK_HEAD -> "SeekHead"; CUES -> "Cues"; 0x1549A966L -> "Info"; 0x1654AE6BL -> "Tracks"
        0x1043A770L -> "Chapters"; 0x1254C367L -> "Tags"; 0x1941A469L -> "Attachments"; 0x1F43B675L -> "Cluster"
        else -> "0x" + id.toString(16)
    }

    private fun Report.table(at: Long, list: List<Entry>, segStart: Int) {
        lines += "SeekHead at $at: " + list.joinToString { "${name(it.id)}@${segStart + it.pos}" }.ifEmpty { "empty" }
    }

    /**
     * If [head] (n valid bytes, a file's start) has a first SeekHead with no Cues but an entry
     * pointing to another SeekHead, follows those (up to [MAX_HOPS]) to one that lists the Cues,
     * rewrites that entry in place and returns the Cues' absolute position. The Cues must really be
     * there: a wrong pointer makes the player hang. [readAt] reads up to the asked bytes at an
     * absolute position. [known]: the Cues' position when the table at the given position was followed before.
     * Any doubt (short read, odd length, a position too wide for the entry): null, bytes untouched.
     */
    fun patchSeekHead(
        head: ByteArray, n: Int, report: Report? = null, known: (Long) -> Long? = { null }, readAt: (Long, Int) -> ByteArray?,
    ): Long? = try {
        patch(head, minOf(n, head.size), report, known, readAt)
    } catch (e: RuntimeException) {
        report?.why = "unreadable: ${e.javaClass.simpleName}"
        null
    }

    private fun patch(b: ByteArray, n: Int, report: Report?, known: (Long) -> Long?, readAt: (Long, Int) -> ByteArray?): Long? {
        fun no(why: String): Long? { report?.why = why; return null }
        val ebml = head(b, 0, n)
        if (ebml == null || ebml.id != EBML) return no("not an MKV")
        if (ebml.size < 0 || ebml.size > n - ebml.data) return no("EBML header too long")
        val seg = head(b, ebml.data + ebml.size.toInt(), n)
        if (seg == null || seg.id != SEGMENT) return no("no Segment after the EBML header")
        val segStart = seg.data
        report?.unlisted = true
        // the SeekHead must be the Segment's first child (a Void or CRC-32 may come before it)
        var p = segStart
        var sh: Head
        while (true) {
            sh = head(b, p, n) ?: return no("nothing readable at $p, before any SeekHead")
            if (sh.id != VOID && sh.id != CRC32) break
            if (sh.size < 0 || sh.size > n - sh.data) return no("Void of ${sh.size} bytes at $p, before any SeekHead")
            p = sh.data + sh.size.toInt()
        }
        if (sh.id != SEEK_HEAD) return no("${name(sh.id)} at $p where the SeekHead should be")
        if (sh.size < 0 || sh.size > n - sh.data) return no("first SeekHead too long: ${sh.size} bytes")
        val list = entries(b, sh.data, sh.data + sh.size.toInt()) ?: return no("first SeekHead unreadable")
        report?.table(p.toLong(), list, segStart)
        if (list.any { it.id == CUES }) { report?.unlisted = false; return no("Cues already listed") }
        val links = list.filter { it.id == SEEK_HEAD }
        if (links.isEmpty()) return no("no Cues and no second SeekHead listed")

        /** Points the first entry wide enough at the Cues; false when none is. */
        fun rewrite(cues: Long): Boolean {
            val pos = cues - segStart
            val link = links.firstOrNull { it.posLen >= 8 || pos < (1L shl (8 * it.posLen)) } ?: return false
            for (i in 0 until 4) b[link.idAt + i] = (CUES shr (8 * (3 - i))).toByte()
            for (i in 0 until link.posLen) b[link.posAt + i] = (pos shr (8 * (link.posLen - 1 - i))).toByte()
            return true
        }
        known(segStart + links[0].pos)?.let { if (rewrite(it)) return it }

        val visited = hashSetOf(p.toLong())
        val todo = ArrayList(links.map { segStart + it.pos })
        var why = "no SeekHead lists the Cues"
        var hops = 0
        var next = 0
        while (next < todo.size) {
            val at = todo[next++]
            if (at < segStart || !visited.add(at)) { why = "SeekHead at $at already read (a loop)"; continue }
            if (hops++ == MAX_HOPS) { why = "more than $MAX_HOPS SeekHeads"; break }
            val t = readAt(at, HEAD)
            if (t == null) { why = "couldn't read the SeekHead at $at"; continue }
            val h = head(t, 0, t.size)
            if (h == null || h.id != SEEK_HEAD) { why = "${h?.let { name(it.id) } ?: "nothing readable"} at $at where a SeekHead should be"; continue }
            val more = if (h.size < 0 || h.size > t.size - h.data) null else entries(t, h.data, h.data + h.size.toInt())
            if (more == null) { why = "SeekHead at $at unreadable"; continue }
            report?.table(at, more, segStart)
            val cues = more.firstOrNull { it.id == CUES }
            if (cues == null) { more.filter { it.id == SEEK_HEAD }.mapTo(todo) { segStart + it.pos }; continue }
            val to = segStart + cues.pos
            val id = readAt(to, 4)
            if (id == null || id.size < 4) { why = "couldn't read the Cues at $to"; continue }
            if (uint(id, 0, 4) != CUES) { why = "no Cues at $to, where the SeekHead at $at says"; continue }
            if (!rewrite(to)) return no("Cues at $to too far for the first SeekHead's entry")
            return to
        }
        return no(why)
    }
}

/**
 * Applies [MkvIndex.patchSeekHead] to the first bytes of every file opened from its start; all
 * else passes straight through. [second] gives another source for the lookup (served from the end
 * [AddonSource.Tail] already fetched, when it is inside). What a lookup found is kept in [found]
 * (where the first link led, and the Cues' position as 8 bytes) so a re-open from the start asks
 * nothing; a failed lookup is not kept.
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

    private companion object { const val LOOKUPS_MS = 10_000L }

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
        val uri = dataSpec.uri
        val report = if (Trace.on) MkvIndex.Report() else null
        val giveUp = System.nanoTime() + LOOKUPS_MS * 1_000_000
        var first = -1L
        var asked = false
        val cues = MkvIndex.patchSeekHead(b, n, report, known = { at ->
            first = at
            found[uri]?.takeIf { it.first == at && it.second.size == 8 }?.let { ByteBuffer.wrap(it.second).long }
        }) { pos, len ->
            // One read can't be cut short, so none starts once the lookups have taken this long.
            if (System.nanoTime() > giveUp) null else { asked = true; lookup(dataSpec, pos, len) }
        }
        if (cues != null && asked) {
            found[uri] = first to ByteBuffer.allocate(8).putLong(cues).array()
            Trace.log("http", "index found through the file's other tables of contents (at ${cues / 1024}KB)")
        } else if (cues == null && report != null) {
            MkvIndexTrace.none(uri, report, b, n, if (dataSpec.length == C.LENGTH_UNSET.toLong()) length else -1L, dataSpec, second)
        }
        head = b; headPos = 0; headEnd = n
        return length
    }

    /** Interrupted by media3's Loader; a timeout (its subclass, or OkHttp's own "timeout") is a plain failure. */
    private fun cancelled(e: IOException) = Thread.currentThread().isInterrupted ||
        generateSequence<Throwable>(e) { it.cause }.take(10).any { it is InterruptedIOException && it !is SocketTimeoutException && it.message != "timeout" }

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
        } catch (e: IOException) {
            // The load was cancelled (seek, release): stop here, not at the next lookup.
            if (cancelled(e)) throw e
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

/**
 * Test builds only ([Trace.on]): why a file got no skip fix, once per link, and for an MKV whose
 * tables list no Cues, whether its last 8 MB hold them anyway. Files are named by [Trace.tag] alone.
 */
@OptIn(UnstableApi::class)
internal object MkvIndexTrace {
    private const val END_BYTES = 8L shl 20
    /** The film has started and filled its buffer by then. */
    private const val WAIT_S = 30L
    private const val SCAN_MS = 30_000L
    private const val MAX_SCANS = 10
    private const val CUES = 0x1C53BB6B
    private const val SEEK_HEAD = 0x114D9B74

    private val seen = HashSet<String>()
    private var scans = 0
    private val worker by lazy {
        ScheduledThreadPoolExecutor(1) { r -> Thread(r, "glide-mkv-trace").apply { isDaemon = true; priority = Thread.MIN_PRIORITY } }
    }

    fun none(uri: Uri, report: MkvIndex.Report, b: ByteArray, n: Int, length: Long, spec: DataSpec, second: () -> DataSource) {
        val tag = Trace.tag(uri.toString())
        val scan = synchronized(seen) {
            if (seen.size > 500) seen.clear()
            if (!seen.add("$tag ${report.why}")) return
            report.unlisted && scans < MAX_SCANS && ++scans > 0
        }
        val starts = if (report.unlisted) "" else ", starts ${(0 until minOf(n, 8)).joinToString("") { "%02x".format(b[it]) }}"
        Trace.log("http", "mkv index #$tag: not fixed: ${report.why}$starts, ${length / 1024}KB")
        report.lines.forEach { Trace.log("http", "mkv index #$tag: $it") }
        if (!scan) return
        if (length <= 0) { Trace.log("http", "mkv index #$tag: end not searched, length unknown"); return }
        val from = maxOf(0L, length - END_BYTES)
        val at = DataSpec.Builder().setUri(uri).setPosition(from).setHttpRequestHeaders(spec.httpRequestHeaders).build()
        worker.schedule(Runnable { search(tag, at, second) }, WAIT_S, TimeUnit.SECONDS)
    }

    private fun search(tag: String, spec: DataSpec, second: () -> DataSource) {
        val t0 = System.nanoTime()
        fun ms() = (System.nanoTime() - t0) / 1_000_000
        val hits = ArrayList<String>()
        var pos = spec.position
        var end = "to the end"
        var ds: DataSource? = null
        try {
            // Exempts nobody: a home server that ignores ranges would send the whole film.
            val d = AddonSource.RangeGuard(second(), exempt = { false })
            ds = d
            d.open(spec)
            val buf = ByteArray(64 shl 10)
            var last = 0
            while (pos - spec.position < END_BYTES) {
                if (ms() > SCAN_MS) { end = "stopped, too slow"; break }
                val r = d.read(buf, 0, buf.size)
                if (r == C.RESULT_END_OF_INPUT) break
                for (i in 0 until r) {
                    last = (last shl 8) or (buf[i].toInt() and 0xFF)
                    if ((last == CUES || last == SEEK_HEAD) && hits.size < 12) hits += "${if (last == CUES) "Cues" else "SeekHead"}@${pos + i - 3}"
                }
                pos += r
            }
        } catch (e: Exception) {
            end = "failed: ${e.javaClass.simpleName}"
        } finally {
            runCatching { ds?.close() }
        }
        Trace.log("http", "mkv index #$tag: searched ${(pos - spec.position) / 1024}KB from ${spec.position} ($end) in ${ms()}ms: ${hits.joinToString().ifEmpty { "no Cues id" }}")
    }
}

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import java.io.*
import java.nio.*
import kotlin.math.*

/** BS.1770 K-weighting at 48 kHz, the standard's own coefficients. Two channels, 10 ms sums. */
class Meter {
    private val s = DoubleArray(16); private var sum = 0.0; private var n = 0; private var pk = 0
    val ms = Floats(); val peak = Floats()
    private fun k(x: Double, o: Int): Double {
        val y = 1.53512485958697 * x - 2.69169618940638 * s[o] + 1.19839281085285 * s[o+1] + 1.69065929318241 * s[o+2] - 0.73248077421585 * s[o+3]
        s[o+1] = s[o]; s[o] = x; s[o+3] = s[o+2]; s[o+2] = y
        val z = y - 2 * s[o+4] + s[o+5] + 1.99004745483398 * s[o+6] - 0.99007225036621 * s[o+7]
        s[o+5] = s[o+4]; s[o+4] = y; s[o+7] = s[o+6]; s[o+6] = z
        return z
    }
    fun add(l: Double, r: Double) {
        val a = k(l, 0); val b = k(r, 8); sum += a * a + b * b
        pk = max(pk, max(abs(l * 32768).toInt(), abs(r * 32768).toInt()))
        if (++n == 480) { ms.add((sum / 480).toFloat()); peak.add(pk / 32768f); sum = 0.0; n = 0; pk = 0 }
    }
}
class Floats { var a = FloatArray(1 shl 16); var n = 0; fun add(v: Float) { if (n == a.size) a = a.copyOf(n * 2); a[n++] = v } }

class Run(val p: AudioProcessor, val ch: Int, val pcm: OutputStream? = null) {
    val m = Meter(); var out = 0L; var ns = 0L
    init { p.configure(AudioFormat(48000, ch, C.ENCODING_PCM_16BIT)); p.flush() }
    private fun drain(): Boolean {
        val b = p.output; if (!b.hasRemaining()) return false
        if (pcm != null) { val d = ByteArray(b.remaining()); b.duplicate().get(d); pcm.write(d) }
        val s = b.order(ByteOrder.nativeOrder()).asShortBuffer(); val n = s.remaining() / 2
        repeat(n) { m.add(s.get() / 32768.0, s.get() / 32768.0) }
        out += n; b.position(b.limit()); return true
    }
    fun feed(b: ByteBuffer) { b.rewind(); while (b.hasRemaining()) { val t = System.nanoTime(); p.queueInput(b); ns += System.nanoTime() - t; drain() } }
    fun end() { p.queueEndOfStream(); while (!p.isEnded) { p.queueInput(AudioProcessor.EMPTY_BUFFER); drain() } ; pcm?.close() }
}

fun make(cls: String): AudioProcessor {
    val c = Class.forName(cls); val p = c.getDeclaredConstructor().newInstance() as AudioProcessor
    c.getMethod("setEnabled", Boolean::class.java).invoke(p, true); return p
}

/** Lab <in> <out.f32> <cls,cls> [ss t] [pcm dir] */
fun main(a: Array<String>) {
    val seek = if (a.size > 4) listOf("-ss", a[3], "-t", a[4]) else listOf()
    val chans = ProcessBuilder("ffprobe","-v","error","-select_streams","a:0","-show_entries","stream=channels","-of","csv=p=0",a[0]).start().inputStream.bufferedReader().readText().trim().toInt()
    val ch = if (chans == 6) 6 else 2
    val pr = ProcessBuilder(listOf("ffmpeg","-v","error") + seek + listOf("-i",a[0],"-map","0:a:0","-ac","$ch","-ar","48000","-f","s16le","-")).redirectError(ProcessBuilder.Redirect.INHERIT).start()
    val ins = BufferedInputStream(pr.inputStream, 1 shl 20)
    val names = a[2].split(",").filter { it.isNotEmpty() }
    val pcm = a.getOrNull(5)
    fun o(n: String) = pcm?.let { BufferedOutputStream(FileOutputStream("$it/$n.s16")) }
    val multi = if (ch == 6) names.map { Run(make(it), 6, o("$it-51")) } else listOf()
    val st = names.map { Run(make(it), 2, o("$it-st")) }
    val ref = Meter(); val cen = Meter(); val rest = Meter(); val sin = Meter(); val mid = Meter(); val cb = Band(); val mb = Band()
    val F = 1024; val raw = ByteArray(F * ch * 2)
    val inB = ByteBuffer.allocateDirect(raw.size).order(ByteOrder.nativeOrder()); val stB = ByteBuffer.allocateDirect(F * 4).order(ByteOrder.nativeOrder())
    val cw = 0.7071 * 10.0.pow(4.5 / 20)
    while (true) {
        val n = ins.readNBytes(raw, 0, raw.size) / (ch * 2); if (n == 0) break
        inB.clear(); inB.put(raw, 0, n * ch * 2); inB.flip(); stB.clear()
        val s = inB.asShortBuffer()
        for (i in 0 until n) {
            if (ch == 6) {
                val L = s[i*6]/32768.0; val R = s[i*6+1]/32768.0; val c = s[i*6+2]/32768.0; val f = s[i*6+3]/32768.0; val sl = s[i*6+4]/32768.0; val sr = s[i*6+5]/32768.0
                ref.add(L + .7071*c + .5*f + .7071*sl, R + .7071*c + .5*f + .7071*sr)
                cen.add(cw*c, cw*c); cb.add(cw*c); rest.add(L + .25*f + .5*sl, R + .25*f + .5*sr)
                val l = (L + .7071*c + .7071*sl) / 1.6; val r = (R + .7071*c + .7071*sr) / 1.6   // a web stereo track: folded and peak-limited
                val lq = (tanhLim(l) * 32767).roundToInt(); val rq = (tanhLim(r) * 32767).roundToInt()
                stB.putShort(lq.toShort()); stB.putShort(rq.toShort())
                sin.add(lq/32768.0, rq/32768.0); mid.add((lq+rq)/65536.0, (lq+rq)/65536.0); mb.add((lq+rq)/65536.0)
            } else {
                val l = s[i*2]/32768.0; val r = s[i*2+1]/32768.0
                stB.putShort(s[i*2]); stB.putShort(s[i*2+1]); ref.add(l, r); cen.add((l+r)/2, (l+r)/2); rest.add((l-r)/2, (r-l)/2); sin.add(l, r); mid.add((l+r)/2, (l+r)/2); mb.add((l+r)/2); cb.add((l+r)/2)
            }
        }
        stB.flip()
        multi.forEach { it.feed(inB) }; st.forEach { it.feed(stB) }
    }
    (multi + st).forEach { it.end() }
    val cols = ArrayList<Pair<String, Floats>>()
    cols += "ref" to ref.ms; cols += "cen" to cen.ms; cols += "rest" to rest.ms; cols += "sin" to sin.ms; cols += "mid" to mid.ms; cols += "cb" to cb.ms; cols += "mb" to mb.ms; cols += "sinpk" to sin.peak
    names.forEachIndexed { i, nm -> if (ch == 6) { cols += "$nm:51" to multi[i].m.ms; cols += "$nm:51:pk" to multi[i].m.peak }; cols += "$nm:st" to st[i].m.ms; cols += "$nm:st:pk" to st[i].m.peak }
    val rows = cols.minOf { it.second.n }
    DataOutputStream(BufferedOutputStream(FileOutputStream(a[1]))).use { d ->
        val h = cols.joinToString(",") { it.first }.toByteArray(); d.writeInt(h.size); d.write(h); d.writeInt(rows)
        val bb = ByteBuffer.allocate(rows * 4)
        for ((_, f) in cols) { bb.clear(); for (i in 0 until rows) bb.putFloat(f.a[i]); d.write(bb.array()) }
    }
    println("${a[0]} rows=$rows " + names.mapIndexed { i, nm -> "$nm st ${rows/100.0/(st[i].ns/1e9)}x" + (if (ch==6) " 51 ${rows/100.0/(multi[i].ns/1e9)}x" else "") })
}
fun tanhLim(x: Double): Double { val a = abs(x); return if (a < .8) x else sign(x) * (.8 + .2 * tanh((a - .8) / .2)) }

/** 10 ms power of the 300-3400 Hz band, counted in both channels like the meter does. */
class Band {
    val ms = Floats(); private val s = DoubleArray(8); private var sum = 0.0; private var n = 0
    private fun c(f: Double, hp: Boolean): DoubleArray { val w = 2*PI*f/48000; val al = sin(w)/(2*.7071); val cw = cos(w); val a0 = 1+al
        val b = if (hp) doubleArrayOf((1+cw)/2, -(1+cw), (1+cw)/2) else doubleArrayOf((1-cw)/2, 1-cw, (1-cw)/2)
        return doubleArrayOf(b[0]/a0, b[1]/a0, b[2]/a0, -2*cw/a0, (1-al)/a0) }
    private val h = c(300.0, true); private val l = c(3400.0, false)
    private fun q(x: Double, k: DoubleArray, o: Int): Double { val y = k[0]*x+k[1]*s[o]+k[2]*s[o+1]-k[3]*s[o+2]-k[4]*s[o+3]; s[o+1]=s[o]; s[o]=x; s[o+3]=s[o+2]; s[o+2]=y; return y }
    fun add(x: Double) { val y = q(q(x, h, 0), l, 4); sum += 2*y*y; if (++n == 480) { ms.add((sum/480).toFloat()); sum = 0.0; n = 0 } }
}

package com.glide.app.player

import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import kotlin.math.abs

/** PCM to the mono signal the subtitle aligner listens to; shared by the file decoder and [HeardAudio]. */
internal object PcmMixdown {
    /**
     * Feeds frames [first] until [last] of [data] (little-endian 16-bit or float, from its position)
     * to [meter]: the centre (dialogue) channel of 5.1/7.1, the average of the channels otherwise.
     * Absolute reads only, so the buffer's position and byte order are left alone and nothing is allocated.
     */
    fun feed(meter: SubtitleAligner.SpeechMeter, data: ByteBuffer, first: Int, last: Int, channels: Int, isFloat: Boolean) {
        val bytes = if (isFloat) 4 else 2
        val centre = channels == 6 || channels == 8
        val origin = data.position()
        fun sample(frame: Int, c: Int): Double {
            val i = origin + (frame * channels + c) * bytes
            val lo = data.get(i).toInt() and 0xFF
            val hi = data.get(i + 1).toInt() and 0xFF
            if (!isFloat) return ((hi shl 8 or lo).toShort()) / 32768.0
            val bits = lo or (hi shl 8) or ((data.get(i + 2).toInt() and 0xFF) shl 16) or (data.get(i + 3).toInt() shl 24)
            return java.lang.Float.intBitsToFloat(bits).toDouble().coerceIn(-1.0, 1.0)
        }
        for (f in first until last) {
            if (centre) meter.add(sample(f, 2)) else {
                var sum = 0.0
                for (c in 0 until channels) sum += sample(f, c)
                meter.add(sum / channels)
            }
        }
    }
}

/**
 * Listens to the audio the player is already playing and keeps its speech-band loudness, so
 * subtitles can be synced on streams without downloading the film again ([SubtitleSyncModule.alignHeard]).
 * Never changes the audio: the buffer it is given is the buffer it hands on. First in the chain,
 * ahead of the leveler, so it hears the original sound.
 *
 * Content time comes from the audio sink: [LevelerAudioSink] stamps each buffer with its
 * presentation time minus the stream offset, the same clock the player reports its position in
 * (the codec's own timestamps, not the wall clock). Frames counted since give the time inside the
 * buffer. A flush, a format change, or a buffer that does not follow the last one
 * ([GAP_US]) ends the stretch and the next starts at the new time.
 *
 * Holds levels only (100 a second), never PCM, at most [MAX_KEPT_FRAMES] (20 minutes). Passthrough
 * audio has no PCM, so nothing is ever collected there.
 */
@UnstableApi
internal class HeardAudio : AudioProcessor {

    companion object {
        /** The tap of the player on screen; the bridge's way in. Only one player plays at a time. */
        @Volatile var current: HeardAudio? = null
        /** What JS last asked for; a player built later (a reopen or rebuild) starts with it. */
        @Volatile var wantArmed = false
        private const val TAG = "HeardAudio"
        private const val NO_STAMP = Long.MIN_VALUE
        /** A buffer starting this far from where the last one ended is a seek or a hole, not a continuation. */
        private const val GAP_US = 30_000L
        /** A stretch is cut into clips this long, like the file path's: the aligner sums over several clips. */
        private const val MAX_STRETCH_S = 60
        private const val MAX_KEPT_FRAMES = 20 * 60 * 100
    }

    /** Metering on or off, from JS. Off costs one flag read per buffer. */
    @Volatile var armed = wantArmed
        set(value) {
            field = value
            if (!value) synchronized(lock) { endStretch() }
        }

    private val lock = Any()
    private val kept = ArrayDeque<SubtitleAligner.Clip>()
    private var keptFrames = 0

    // Audio thread only, besides what [lock] guards.
    private var format = AudioProcessor.AudioFormat.NOT_SET
    private var output: ByteBuffer = AudioProcessor.EMPTY_BUFFER
    private var inputEnded = false
    /** Set by the sink just before the buffer arrives, taken by the first processor to see it. */
    @Volatile private var stampUs = NO_STAMP

    // Guarded by [lock]: the stretch being heard.
    private var meter: SubtitleAligner.SpeechMeter? = null
    private var stretchStartUs = 0L
    private var stretchFrames = 0L

    // Counters for the "nothing heard" log line; audio thread writes, plain longs, no allocation.
    @Volatile var buffersSeen = 0L
    @Volatile var buffersUnstamped = 0L

    /** One line on why nothing may have been heard. */
    fun describe() = "armed=$armed active=${isActive()} rate=${format.sampleRate} ch=${format.channelCount} enc=${format.encoding} buffers=$buffersSeen unstamped=$buffersUnstamped kept=${kept.size}"

    /** From the audio sink, on the playback thread: content time of the next buffer's first frame. */
    fun stamp(contentUs: Long) { if (armed) stampUs = contentUs }

    /** Everything heard so far, oldest first, including the stretch in progress. */
    fun heard(): List<SubtitleAligner.Clip> = synchronized(lock) {
        val m = meter
        val now = m?.levels()?.takeIf { it.isNotEmpty() }?.let { SubtitleAligner.Clip(stretchStartUs / 1e6, it) }
        if (now == null) kept.toList() else kept + now
    }

    /** A new media item: forget what was heard. */
    fun clear() = synchronized(lock) {
        meter = null
        kept.clear()
        keptFrames = 0
    }

    override fun configure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
        format = inputAudioFormat
        return inputAudioFormat
    }

    override fun isActive() = format.sampleRate > 0 && format.channelCount > 0 &&
        (format.encoding == C.ENCODING_PCM_16BIT || format.encoding == C.ENCODING_PCM_FLOAT)

    override fun queueInput(inputBuffer: ByteBuffer) {
        output = inputBuffer
        // The pipeline also hands over empty buffers (while draining); they must not use up the stamp
        // meant for the sink's next real buffer, or no stretch ever gets a start time.
        if (!inputBuffer.hasRemaining()) return
        val stamp = stampUs
        stampUs = NO_STAMP
        if (armed) { buffersSeen++; collect(inputBuffer, stamp) }
    }

    private fun collect(buf: ByteBuffer, stamp: Long) {
        val rate = format.sampleRate
        val channels = format.channelCount
        val isFloat = format.encoding == C.ENCODING_PCM_FLOAT
        val frames = buf.remaining() / (channels * if (isFloat) 4 else 2)
        if (frames == 0) return
        synchronized(lock) {
            val expectedUs = stretchStartUs + stretchFrames * 1_000_000L / rate
            var m = meter
            var startUs = stamp
            if (m != null) {
                val gap = stamp != NO_STAMP && abs(stamp - expectedUs) > GAP_US
                if (gap || stretchFrames >= rate.toLong() * MAX_STRETCH_S) {
                    endStretch()
                    m = null
                    if (!gap) startUs = expectedUs
                }
            }
            if (m == null) {
                // The first buffer of a stretch needs its own time; without one there is nothing to anchor to.
                if (startUs == NO_STAMP) { buffersUnstamped++; return }
                stretchStartUs = startUs
                stretchFrames = 0
                m = SubtitleAligner.SpeechMeter(rate)
                meter = m
                Log.d(TAG, "heard stretch from ${stretchStartUs / 1000} ms")
            }
            PcmMixdown.feed(m, buf, 0, frames, channels, isFloat)
            stretchFrames += frames
        }
    }

    /** Lock held. Files the stretch in progress away and drops the oldest audio past the cap. */
    private fun endStretch() {
        val m = meter ?: return
        meter = null
        val levels = m.levels()
        if (levels.isEmpty()) return
        kept.addLast(SubtitleAligner.Clip(stretchStartUs / 1e6, levels))
        keptFrames += levels.size
        while (keptFrames > MAX_KEPT_FRAMES && kept.size > 1) keptFrames -= kept.removeFirst().energy.size
    }

    override fun queueEndOfStream() { inputEnded = true }

    override fun getOutput(): ByteBuffer = output.also { output = AudioProcessor.EMPTY_BUFFER }

    override fun isEnded() = inputEnded && output === AudioProcessor.EMPTY_BUFFER

    override fun flush() {
        output = AudioProcessor.EMPTY_BUFFER
        inputEnded = false
        stampUs = NO_STAMP
        synchronized(lock) { endStretch() }
    }

    override fun flush(streamMetadata: AudioProcessor.StreamMetadata) = flush()

    override fun reset() {
        flush()
        format = AudioProcessor.AudioFormat.NOT_SET
    }
}

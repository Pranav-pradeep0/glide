package com.glide.app.player

import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.text.CueDecoder
import androidx.media3.extractor.text.SubtitleParser

/**
 * Text subtitle cues of a streamed video, with their real start and end times, read while media3
 * extracts the file (it parses every text track as the container is loaded, ahead of playback).
 *
 * The hook is the ExtractorsFactory, not the SubtitleParser: a parser never sees the sample's
 * time, and Matroska SRT/SSA cues are timed relative to it. media3's own transcoder turns each
 * parsed sample into encoded cues at their absolute time; [Tap] sits behind it, sees exactly
 * that (the same bytes the renderer will read), decodes them and hands them to [add].
 * Bitmap and unparsed tracks are not in the encoded form and pass through untouched.
 *
 * [add] runs on the loading thread and only appends to a list. A batch goes to [onBatch] on the
 * main thread at most once a second, and only when something new arrived. Nothing is kept after
 * a batch, so memory stays small; the JS side holds the list and drops repeats after a seek.
 */
@UnstableApi
class StreamSubtitleCapture(
    private val onBatch: (List<Item>) -> Unit,
) {
    class Item(val formatId: String, val startUs: Long, val endUs: Long, val text: String)

    private val handler = Handler(Looper.getMainLooper())
    private val lock = Any()
    private var pending = ArrayList<Item>()
    private var scheduled = false
    @Volatile private var lastFlushAt = 0L
    private var closed = false
    private var ready = false

    private val flush = Runnable {
        val batch = synchronized(lock) {
            scheduled = false
            if (closed || !ready || pending.isEmpty()) return@Runnable
            pending.also { pending = ArrayList() }
        }
        lastFlushAt = android.os.SystemClock.uptimeMillis()
        // One line per track per batch (at most one batch a second).
        batch.groupBy { it.formatId }.forEach { (id, items) ->
            android.util.Log.w("GlideSubtitleCues", "auto-sync cues: track=$id n=${items.size} first=${items.minOf { it.startUs } / 1_000_000}s last=${items.maxOf { it.startUs } / 1_000_000}s")
        }
        onBatch(batch)
    }

    /** The player has listed its tracks, so batches can be placed; cues captured before that wait. */
    fun ready() {
        synchronized(lock) { ready = true }
        schedule()
    }

    fun add(formatId: String, startUs: Long, endUs: Long, text: String) {
        synchronized(lock) {
            if (closed || pending.size >= MAX_PENDING) return
            pending.add(Item(formatId, startUs, endUs, text))
        }
        schedule()
    }

    private fun schedule() {
        synchronized(lock) {
            if (scheduled || closed || !ready || pending.isEmpty()) return
            scheduled = true
        }
        val wait = (lastFlushAt + BATCH_MS - android.os.SystemClock.uptimeMillis()).coerceAtLeast(0)
        handler.postDelayed(flush, wait)
    }

    fun close() {
        synchronized(lock) { closed = true; pending.clear() }
        handler.removeCallbacks(flush)
    }

    /** [delegate] with every extractor's text tracks tapped. */
    fun wrap(delegate: ExtractorsFactory): ExtractorsFactory = object : ExtractorsFactory {
        override fun createExtractors(): Array<Extractor> =
            delegate.createExtractors().map { Tap(it) as Extractor }.toTypedArray()

        override fun createExtractors(uri: Uri, responseHeaders: Map<String, List<String>>): Array<Extractor> =
            delegate.createExtractors(uri, responseHeaders).map { Tap(it) as Extractor }.toTypedArray()

        // DefaultMediaSourceFactory configures its factory through these; they must reach the real one.
        override fun setSubtitleParserFactory(subtitleParserFactory: SubtitleParser.Factory): ExtractorsFactory {
            delegate.setSubtitleParserFactory(subtitleParserFactory)
            return this
        }

        @Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
        override fun experimentalSetTextTrackTranscodingEnabled(textTrackTranscodingEnabled: Boolean): ExtractorsFactory {
            delegate.experimentalSetTextTrackTranscodingEnabled(textTrackTranscodingEnabled)
            return this
        }

        override fun experimentalSetCodecsToParseWithinGopSampleDependencies(codecs: Int): ExtractorsFactory {
            delegate.experimentalSetCodecsToParseWithinGopSampleDependencies(codecs)
            return this
        }

        override fun setParseHagcMetadata(parseHagcMetadata: Boolean): ExtractorsFactory {
            delegate.setParseHagcMetadata(parseHagcMetadata)
            return this
        }
    }

    private inner class Tap(private val delegate: Extractor) : Extractor by delegate {
        override fun init(output: ExtractorOutput) = delegate.init(object : ExtractorOutput {
            override fun track(id: Int, type: Int): TrackOutput {
                val track = output.track(id, type)
                return if (type == C.TRACK_TYPE_TEXT) TapTrack(track) else track
            }
            override fun endTracks() = output.endTracks()
            override fun seekMap(seekMap: SeekMap) = output.seekMap(seekMap)
        })
    }

    private inner class TapTrack(private val delegate: TrackOutput) : TrackOutput {
        private var formatId: String? = null
        private var parsed = false
        private var buffer = ByteArray(1024)
        private var length = 0
        private val decoder = CueDecoder()

        override fun format(format: Format) {
            formatId = format.id
            parsed = format.sampleMimeType == MimeTypes.APPLICATION_MEDIA3_CUES
            delegate.format(format)
        }

        override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean, sampleDataPart: Int) =
            delegate.sampleData(input, length, allowEndOfInput, sampleDataPart)

        override fun sampleData(data: ParsableByteArray, length: Int, sampleDataPart: Int) {
            if (parsed) {
                if (this.length + length > buffer.size) buffer = buffer.copyOf(maxOf(buffer.size * 2, this.length + length))
                System.arraycopy(data.data, data.position, buffer, this.length, length)
                this.length += length
            }
            delegate.sampleData(data, length, sampleDataPart)
        }

        override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
            val id = formatId
            if (parsed && id != null && size <= length) {
                val timed = decoder.decode(timeUs, buffer, length - size - offset, size)
                val text = timed.cues.mapNotNull { it.text?.let(EmbeddedSubtitles::toSrtText) }
                    .filter { it.isNotBlank() }.joinToString("\n")
                if (text.isNotEmpty()) {
                    val start = if (timed.startTimeUs != C.TIME_UNSET) timed.startTimeUs else timeUs
                    // A cue the format left open-ended is shown for 3 s (the file reader waits for the next one).
                    val end = if (timed.durationUs != C.TIME_UNSET) start + timed.durationUs else start + OPEN_ENDED_US
                    add(id, start, end, text)
                }
            }
            length = 0
            delegate.sampleMetadata(timeUs, flags, size, offset, cryptoData)
        }
    }

    companion object {
        private const val BATCH_MS = 1000L
        private const val MAX_PENDING = 20_000
        private const val OPEN_ENDED_US = 3_000_000L
    }
}

package com.glide.app

import android.content.Context
import android.hardware.display.DisplayManager
import android.media.MediaCodecInfo
import android.os.Handler
import android.os.Looper
import android.view.Display
import androidx.media3.common.C
import androidx.media3.common.ColorInfo
import androidx.media3.common.Format
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil

/**
 * What this device plays well, for picking a source (docs/ux-overhaul.md §4.1), from Media3's own
 * decoder check (what the player will really pick): per codec, the tallest 16:9 picture its hardware
 * decodes at 24 fps (0: none); each HDR type (a decoder for it and a screen that lists it); the
 * panel's height (its largest mode's short side, not the UI's: 4K TVs often draw their menus at
 * 1080p). Glide's own software decoders (dav1d) aren't counted: the ranking decides about those.
 */
@OptIn(UnstableApi::class)
object VideoCaps {
    private val HEIGHTS = intArrayOf(2160, 1440, 1080, 720, 480)
    private const val HDR10 = Display.HdrCapabilities.HDR_TYPE_HDR10
    private const val HDR10_PLUS = Display.HdrCapabilities.HDR_TYPE_HDR10_PLUS
    private const val HLG = Display.HdrCapabilities.HDR_TYPE_HLG
    private const val DV = Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION

    private var listening = false
    @Volatile private var cached: Map<String, Any>? = null

    /** [read] once per launch (and after a display change); callers after [warm] finishes get it instantly. */
    @Synchronized
    fun get(context: Context): Map<String, Any> = cached ?: read(context).also { cached = it }

    /** Reads on a background thread so JS never waits on the codec list; a changed display (TV swapped, HDR switched) reads again. */
    @Synchronized
    fun warm(context: Context) {
        val app = context.applicationContext
        if (!listening) {
            listening = true
            val dm = app.getSystemService(DisplayManager::class.java)
            // A TV reports a change on every refresh-rate switch (each film start): read again only when
            // what the caps depend on (its HDR types, its modes' sizes) changed.
            @Suppress("DEPRECATION")
            fun shape() = dm?.getDisplay(Display.DEFAULT_DISPLAY)?.let { d ->
                "${d.hdrCapabilities?.supportedHdrTypes?.sorted()} ${d.supportedModes.map { "${it.physicalWidth}x${it.physicalHeight}" }.toSortedSet()}"
            }
            var last = shape()
            dm?.registerDisplayListener(object : DisplayManager.DisplayListener {
                override fun onDisplayAdded(displayId: Int) {}
                override fun onDisplayRemoved(displayId: Int) {}
                override fun onDisplayChanged(displayId: Int) {
                    val now = shape()
                    if (now != last) { last = now; cached = null; warm(app) }
                }
            }, Handler(Looper.getMainLooper()))
        }
        kotlin.concurrent.thread(name = "VideoCaps", isDaemon = true) { get(app) }
    }

    fun read(context: Context): Map<String, Any> {
        fun decoders(mime: String) = runCatching { MediaCodecUtil.getDecoderInfos(mime, false, false) }
            .getOrDefault(emptyList()).filter { it.hardwareAccelerated && !it.softwareOnly }
        fun tallest(mime: String, codecs: String, hdr: Boolean = false): Int {
            val infos = decoders(mime)
            return HEIGHTS.firstOrNull { h ->
                val f = Format.Builder().setSampleMimeType(mime).setCodecs(codecs)
                    .setWidth(h * 16 / 9).setHeight(h).setFrameRate(24f)
                    .apply {
                        if (hdr) setColorInfo(ColorInfo.Builder().setColorSpace(C.COLOR_SPACE_BT2020)
                            .setColorTransfer(C.COLOR_TRANSFER_ST2084).setColorRange(C.COLOR_RANGE_LIMITED).build())
                    }.build()
                infos.any { runCatching { it.isFormatSupported(context, f) }.getOrDefault(false) }
            } ?: 0
        }
        val hevc10 = tallest("video/hevc", "hvc1.2.4.L93.B0", true)
        val dv5 = tallest("video/dolby-vision", "dvhe.05.01", true) > 0
        val dv8 = tallest("video/dolby-vision", "dvhe.08.01", true) > 0
        // HDR10+ needs the decoder to list its profile; a Format can't ask for it.
        val plus10 = decoders("video/hevc").any { i ->
            i.capabilities?.profileLevels?.any { it.profile == MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10HDR10Plus } == true
        }
        @Suppress("DEPRECATION")
        val display = context.getSystemService(DisplayManager::class.java)?.getDisplay(Display.DEFAULT_DISPLAY)
        @Suppress("DEPRECATION")
        val types = display?.hdrCapabilities?.supportedHdrTypes?.toSet() ?: emptySet()
        val out = mapOf(
            "avc" to tallest("video/avc", "avc1.64001F"),
            "hevc" to tallest("video/hevc", "hvc1.1.6.L93.B0"),
            // 10-bit (x265 "10-bit" and every HDR10 copy): many phones decode it, H.264's High10 almost none.
            "hevc10" to hevc10,
            "avc10" to tallest("video/avc", "avc1.6E001F"),
            "vp9" to tallest("video/x-vnd.on2.vp9", "vp09.00.10.08"),
            "av1" to tallest("video/av01", "av01.0.04M.08"),
            "av1Main10" to tallest("video/av01", "av01.0.04M.10", true),
            "dv" to (dv5 || dv8),
            "hdr" to (HDR10 in types),
            "hdr10" to (hevc10 > 0 && HDR10 in types),
            "hdr10plus" to (hevc10 > 0 && plus10 && HDR10_PLUS in types),
            "hlg" to (hevc10 > 0 && HLG in types),
            "dv5" to (dv5 && DV in types),
            // Profile 8 plays as Dolby Vision, or as HDR10 on a screen without it.
            "dv8" to ((dv8 && DV in types) || (hevc10 > 0 && HDR10 in types)),
            "screen" to (display?.supportedModes?.maxOfOrNull { minOf(it.physicalWidth, it.physicalHeight) } ?: 0),
        )
        Trace.log("caps", out.entries.joinToString(" ") { "${it.key}=${it.value}" })
        return out
    }
}

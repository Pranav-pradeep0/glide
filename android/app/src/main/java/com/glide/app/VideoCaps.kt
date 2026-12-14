package com.glide.app

import android.content.Context
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.os.Build
import android.view.WindowManager

/**
 * What this device plays well, for picking a source (docs/ux-overhaul.md §4.1): per codec, the
 * tallest 16:9 picture its hardware decodes at 24 fps (0: none); a Dolby Vision decoder; an HDR
 * screen; the panel's height (its largest mode's short side, not the UI's: 4K TVs often draw their
 * menus at 1080p). Glide's own software decoders (dav1d) aren't counted: the ranking decides about those.
 */
object VideoCaps {
    private val HEIGHTS = intArrayOf(2160, 1440, 1080, 720, 480)

    @Volatile private var cached: Map<String, Any>? = null

    /** [read] once per launch; callers after [warm] finishes get it instantly. */
    @Synchronized
    fun get(context: Context): Map<String, Any> = cached ?: read(context).also { cached = it }

    /** Reads on a background thread at start-up so JS never waits on the codec list. */
    fun warm(context: Context) {
        val app = context.applicationContext
        kotlin.concurrent.thread(name = "VideoCaps", isDaemon = true) { get(app) }
    }

    fun read(context: Context): Map<String, Any> {
        val decoders = runCatching { MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos }.getOrDefault(emptyArray())
            .filter { !it.isEncoder && hardware(it) }
        // `profiles`: only decoders that list one of these (10-bit: HEVC Main10, H.264 High10).
        fun tallest(mime: String, profiles: IntArray? = null) = HEIGHTS.firstOrNull { h ->
            decoders.any { c ->
                c.supportedTypes.any { it.equals(mime, true) } && runCatching {
                    val caps = c.getCapabilitiesForType(mime)
                    (profiles == null || caps.profileLevels.any { it.profile in profiles }) &&
                        caps.videoCapabilities?.areSizeAndRateSupported(h * 16 / 9, h, 24.0) == true
                }.getOrDefault(false)
            }
        } ?: 0
        @Suppress("DEPRECATION")
        val display = context.getSystemService(WindowManager::class.java)?.defaultDisplay
        return mapOf(
            "avc" to tallest("video/avc"),
            "hevc" to tallest("video/hevc"),
            // 10-bit (x265 "10-bit" and every HDR10 copy): many phones decode it, H.264's High10 almost none.
            "hevc10" to tallest("video/hevc", intArrayOf(
                MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10,
                MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10HDR10,
                MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10HDR10Plus,
            )),
            "avc10" to tallest("video/avc", intArrayOf(MediaCodecInfo.CodecProfileLevel.AVCProfileHigh10)),
            "vp9" to tallest("video/x-vnd.on2.vp9"),
            "av1" to tallest("video/av01"),
            "dv" to (tallest("video/dolby-vision") > 0),
            "hdr" to (display?.hdrCapabilities?.supportedHdrTypes?.isNotEmpty() == true),
            "screen" to (display?.supportedModes?.maxOfOrNull { minOf(it.physicalWidth, it.physicalHeight) } ?: 0),
        )
    }

    /** Before Android 10 there is no flag: Google's own decoders are the software ones. */
    private fun hardware(c: MediaCodecInfo) =
        if (Build.VERSION.SDK_INT >= 29) c.isHardwareAccelerated
        else !c.name.startsWith("OMX.google.", true) && !c.name.startsWith("c2.android.", true)
}

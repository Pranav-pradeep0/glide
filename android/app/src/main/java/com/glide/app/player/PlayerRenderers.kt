package com.glide.app.player

import android.content.Context
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.audio.AudioSink

/**
 * The player's decoders: platform ones first, the FFmpeg extension only where the device has none
 * (on the test device every AC-3, E-AC-3, DTS and TrueHD track, which otherwise select no track and
 * play silently). [sink] builds the player's own audio sink; the link checker passes none (it only
 * asks which formats these decoders handle, [LinkChecker]).
 */
@UnstableApi
fun playerRenderers(context: Context, sink: ((Context, Boolean, Boolean) -> AudioSink)? = null): DefaultRenderersFactory =
    object : DefaultRenderersFactory(context) {
        override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioOutputPlaybackParams: Boolean): AudioSink? =
            sink?.invoke(context, enableFloatOutput, enableAudioOutputPlaybackParams)
                ?: super.buildAudioSink(context, enableFloatOutput, enableAudioOutputPlaybackParams)
    }.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)
        .setEnableDecoderFallback(true)

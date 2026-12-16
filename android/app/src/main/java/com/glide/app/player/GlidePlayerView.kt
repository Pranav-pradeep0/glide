package com.glide.app.player

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.content.ContextWrapper
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Bundle
import android.media.audiofx.Equalizer
import android.media.audiofx.LoudnessEnhancer
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.SurfaceView
import android.widget.FrameLayout
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import com.glide.app.haptic.HapticDirector
import com.glide.app.haptic.HapticMeaning
import com.glide.app.haptic.HapticPerformer
import com.glide.app.telegram.Td
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.TrackGroup
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.text.Cue
import androidx.media3.common.VideoSize
import androidx.media3.common.Effect
import androidx.media3.common.Format
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.exoplayer.DecoderReuseEvaluation
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlaybackException
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.hls.HlsManifest
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import com.glide.app.net.FallbackDns
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import com.glide.app.smb.SmbAwareDataSource
import androidx.media3.extractor.metadata.Chapter
import androidx.media3.ui.SubtitleView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import com.glide.app.audio.GlideEqualizer
import kotlin.math.log10
import kotlin.math.roundToLong

/**
 * The video engine. Since phase 4 it is the only one.
 *
 * The JS side is GlidePlayer.tsx, driven by usePlayerCore and VideoPlayerScreen. Covers
 * playback, audio tracks, colour enhancement, the equalizer, the six resize modes, PiP and
 * the media session.
 *
 * Subtitles: ExoPlayer decodes embedded tracks. Bitmap cues (PGS/VobSub) are drawn here by
 * SubtitleView; text cues are sent to JS (onCues) and drawn by the overlay in the user's
 * style. Downloaded and sidecar subtitle files are parsed in JS as a full cue list, which
 * is what haptics and subtitle delay need -- embedded text cues arrive only as they play.
 * Audio delay is an AudioDelayProcessor in the sink (D1 revisited: users asked for it).
 *
 * What is *not* here is the point. There is no audio-focus subsystem (ExoPlayer owns it),
 * no start-time resolver (setMediaItem takes an offset), no seek verifier or settle window
 * (seekTo is reliable and reports its own discontinuity), and no mirrored
 * paused/position/duration fields. The player is asked, never shadowed. The one retry that
 * does exist is for network IO, which is a property of the network rather than the engine.
 */
@UnstableApi
class GlidePlayerView(private val reactContext: ThemedReactContext) :
    FrameLayout(reactContext) {

    /** Not private: PiP animates from the part of it that is on screen. */
    val surfaceView = SurfaceView(reactContext)
    private val subtitleView = SubtitleView(reactContext).apply {
        setUserDefaultStyle()
        setUserDefaultTextSize()
    }
    private var player: ExoPlayer? = null

    private val progressHandler = Handler(Looper.getMainLooper())

    // Props. Held only because they arrive before the player exists, or because ExoPlayer
    // genuinely cannot answer them -- playInBackground is our policy, not its state.
    private var sourceUri: String? = null
    private var startPositionMs: Long = C.TIME_UNSET
    private var requestHeaders: Map<String, String> = emptyMap()
    /** From an addon: long timeouts and placeholder detection ([AddonSource]). */
    private var addonSource = false
    /** An addon's live channel: short timeouts instead of the addon's 60 s, so a dead feed fails fast. */
    private var liveSource = false
    /** "hls" or "dash" from the source map; null: the link or the intent says. */
    private var streamKind: String? = null
    /** An untested addon link read as a file found no known format: this link is opened as HLS. */
    private var hlsGuessUri: String? = null
    private var pausedProp = false
    private var rateProp = 1.0f
    private var mutedProp = false
    private var repeatProp = false
    private var playInBackground = false
    private var progressIntervalMs: Long = 0
    private var enhancementEnabled = false
    /** The live player was prepared with setVideoEffects; its VideoSize is not the video's. */
    private var effectsArmed = false

    /** The playing video is HDR (PQ/HLG); null until its tracks are known. */
    private var videoHdr: Boolean? = null

    /** Where this film's links landed ([AddonSource.Checked]); kept through a re-open of the same film. */
    private val landed = java.util.concurrent.ConcurrentHashMap<android.net.Uri, android.net.Uri>()
    /** This film's ends, fetched alongside its start ([AddonSource.Tail]). */
    private val tails = java.util.concurrent.ConcurrentHashMap<android.net.Uri, AddonSource.TailBytes>()
    /** Where each MKV's second table of contents was found ([MkvIndexSource]). */
    private val mkvIndex = java.util.concurrent.ConcurrentHashMap<android.net.Uri, Pair<Long, ByteArray>>()
    private var videoTitle: String? = null
    private var videoArtist: String? = null
    private var equalizerBands: FloatArray? = null
    private var equalizer: Equalizer? = null
    private var volumeBoostPercent = 100
    private var loudnessEnhancer: LoudnessEnhancer? = null
    private val audioManager = reactContext.getSystemService(AudioManager::class.java)

    /**
     * Re-checks the boost the instant an output appears or disappears, in native, so
     * unplugging headphones mid-boost never reaches the speaker boosted -- not even for the
     * time it takes the route event to get through JS.
     */
    private val outputWatcher = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = applyVolumeBoost()
        override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = applyVolumeBoost()
    }
    private var outputWatcherRegistered = false
    private var audioDelayMs = 0
    private var audioDelayProcessor: AudioDelayProcessor? = null
    private var levelerEnabled = false
    private var leveler: VolumeLeveler? = null
    private var levelerSink: LevelerAudioSink? = null
    private var heardAudio: HeardAudio? = null
    private var haptics: HapticPerformer? = null
    private var hapticCues: List<HapticMeaning.Cue> = emptyList()
    private var hapticPreset = HapticDirector.Preset.CINEMATIC
    private var hapticStrength = 1f
    /** Container chapters (title, start ms): a credits one says where Up next goes. */
    private var chapters: List<Pair<String, Long>> = emptyList()
    private var credits: CreditsAnalysis? = null

    /**
     * Re-anchors the haptics clock while playing; a seek or pause re-anchors at once. The
     * position settles for a moment after playback starts (measured: 118 ms off at 1 s), so
     * anchors come every 150 ms for the first 3 s (the Performer waits for it to settle).
     */
    private val hapticAnchor = object : Runnable {
        var count = 0
        override fun run() {
            if (player?.isPlaying != true) return
            syncHaptics(hard = false)
            progressHandler.postDelayed(this, if (++count < 20) 150L else 1000L)
        }
    }

    // The one thing ExoPlayer will not answer: whether onVideoLoad has already gone out for
    // this media. Duration is unknown until READY, and JS must see exactly one load.
    private var loadEmitted = false
    /** The link that has played: a re-open of it (colour enhancement, a retry) isn't a first start for [noData]. */
    private var playedUri: String? = null
    private var lastBuffering: Boolean? = null

    /** Consecutive recoverable IO failures; reset once playback is healthy again. */
    private var ioRetries = 0
    private val ioRetry = Runnable { t("retrying now"); player?.prepare() }

    /** This media played as live: a drop is then reconnected rather than reported ([PlayerErrorPolicy.shouldReconnectLive]). */
    private var playedLive = false
    /** Live without a manifest (a `.ts` channel, RTSP): it "ends" when the server closes the connection. */
    private var liveProgressive = false
    private var liveReconnects = 0
    /** Live got 30 s or more to go back in: the seek bar stays from then on (no flicker as the window wobbles). */
    private var liveSeekable = false
    /** When a pause began (elapsedRealtime), 0 while playing: see [setPaused]. */
    private var pausedAtMs = 0L
    /** Back to the live edge: a progressive feed is opened afresh, as what it loaded is behind now. */
    private val liveReconnect = Runnable {
        val p = player ?: return@Runnable
        val uri = sourceUri
        if (liveProgressive && uri != null) p.setMediaItem(buildMediaItem(uri)) else p.seekToDefaultPosition()
        p.prepare()
    }
    /**
     * An addon link that sends nothing for [NO_DATA_MS] before its first frame is dead: JS tries
     * the next source (`addon_no_data`). One still sending, however slowly, keeps loading: a 1080p
     * film over 2 Mbps needs 10-20 s for its first buffer, and a fixed 15 s cut those off.
     */
    private fun offline() = context.getSystemService(android.net.ConnectivityManager::class.java)?.activeNetwork == null
    private var noDataBytes = -1L
    private var noDataSince = 0L
    private val noData = object : Runnable {
        override fun run() {
            val p = player ?: return
            if (loadEmitted) return
            val now = android.os.SystemClock.elapsedRealtime()
            // Not the link's fault: a retry pending after an error, no network at all, or the app in
            // the background (Android may hold its data). The clock starts again after.
            if (loadedBytes != noDataBytes || p.playerError != null || offline() || hostStopped) {
                noDataBytes = loadedBytes
                noDataSince = now
            } else if (now - noDataSince >= NO_DATA_MS) {
                Log.w(TAG, "no data for ${NO_DATA_MS}ms before the first frame (${loadedBytes} bytes read)")
                t("NO DATA for ${NO_DATA_MS}ms before the first frame -> addon_no_data ${where()}")
                p.stop()
                keepScreenOn = false
                emit(EVENT_ERROR, eventMap().apply {
                    putString("type", "Error")
                    putString("error", "addon_no_data")
                })
                return
            }
            progressHandler.postDelayed(this, 1000)
        }
    }
    /**
     * A live feed buffering this long with no bytes arriving counts as dropped (a server that stops
     * sending without closing). Still sending, however slowly: it waits on, as reconnecting wouldn't
     * make the line faster and throws away what loaded.
     */
    private var stallBytes = 0L

    // -- Test-build diagnostics ([com.glide.app.Trace]) ---------------------------------
    private var openedAt = 0L
    private var stateSince = 0L
    private fun t(msg: String) = com.glide.app.Trace.log("player", msg)
    /** Where it is, what's buffered ahead, bytes and average speed so far. */
    private fun where(): String {
        val p = player ?: return "-"
        val ahead = (p.bufferedPosition - p.currentPosition).coerceAtLeast(0)
        val ms = loadMs + if (loadingSince != 0L) android.os.SystemClock.elapsedRealtime() - loadingSince else 0L
        val avg = if (ms > 0) "%.2fMbps".format(loadedBytes * 8.0 / ms / 1000) else "?"
        return "pos=${p.currentPosition / 1000}s ahead=${ahead / 1000.0}s bytes=${loadedBytes / 1024}KB avg=$avg loading=${p.isLoading}"
    }
    /** Every 2 s while it buffers: is data coming, and how fast. */
    private var pulseBytes = 0L
    private val pulse = object : Runnable {
        override fun run() {
            val p = player ?: return
            if (p.playbackState != Player.STATE_BUFFERING) return
            val got = loadedBytes - pulseBytes
            pulseBytes = loadedBytes
            t("  buffering ${(android.os.SystemClock.elapsedRealtime() - stateSince) / 1000.0}s: +${got / 1024}KB in 2s (%.2fMbps) ${where()}".format(got * 8.0 / 2e6))
            progressHandler.postDelayed(this, 2000)
        }
    }

    private val liveStall: Runnable = object : Runnable {
        override fun run() {
            val p = player ?: return
            // Paused while buffering: nothing is waiting on it; reconnecting would lose the place.
            if (p.playbackState != Player.STATE_BUFFERING || !p.playWhenReady) return
            if (loadedBytes != stallBytes) {
                t("live stall check: still receiving (${(loadedBytes - stallBytes) / 1024}KB), waiting on")
                stallBytes = loadedBytes
                progressHandler.postDelayed(this, PlayerErrorPolicy.LIVE_STALL_MS)
                return
            }
            if (liveReconnects < PlayerErrorPolicy.MAX_LIVE_RECONNECTS) {
                scheduleLiveReconnect("stalled")
            } else {
                Log.w(TAG, "live feed stalled, giving up")
                t("live feed stalled, giving up")
                p.stop()
                keepScreenOn = false
                emit(EVENT_ERROR, eventMap().apply {
                    putString("type", "Error")
                    putString("error", "ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT")
                })
            }
        }
    }

    private fun scheduleLiveReconnect(why: String) {
        val delay = PlayerErrorPolicy.liveReconnectDelayMs(liveReconnects)
        liveReconnects++
        Log.w(TAG, "live feed dropped ($why), back to the live edge in ${delay}ms ($liveReconnects/${PlayerErrorPolicy.MAX_LIVE_RECONNECTS})")
        t("live reconnect ($why) in ${delay}ms, $liveReconnects/${PlayerErrorPolicy.MAX_LIVE_RECONNECTS}")
        progressHandler.removeCallbacks(liveStall)
        emitBuffering(true)
        progressHandler.postDelayed(liveReconnect, delay)
    }

    /** Opened at a resume point that has not played yet; see shouldRestartFromBeginning. */
    private var openingAtResumePoint = false

    /** No-decoder audio reported for this media; once, so Retry can play it without sound. */
    private var silentAudioReported = false

    /**
     * Audio tracks in enumeration order. The index *is* the id JS sees, because the JS layer
     * treats track ids as opaque tokens it round-trips back to us -- it only ever displays
     * the name and hands the id to `audioTrack`. Holding the group here is what makes
     * selection a one-liner; there is no other way back from an id to a `TrackGroup`.
     */
    private val audioTracks = mutableListOf<Triple<TrackGroup, Int, Boolean>>()
    private var tracksKnown = false
    private var pendingAudioTrack: Int? = null

    /**
     * The tracks JS last asked for, for this media. A re-open (enhancement toggle, IO retry)
     * builds a new player that starts on its default tracks, and JS will not resend a prop
     * that has not changed -- so without this the label said English while Hindi played.
     */
    private var chosenAudioTrack: Int? = null
    private var chosenTextTrack: Int? = null

    /**
     * Text tracks, in the order the container declares them. JS identifies a subtitle by its
     * *ordinal among subtitle streams* rather than by ffmpeg's absolute stream index, because
     * ffmpeg counts video and audio streams too and ExoPlayer does not.
     */
    private val textTracks = mutableListOf<Pair<TrackGroup, Int>>()
    private var pendingTextTrack: Int? = null
    /** Streams only: built-in text subtitles with their real times, sent to JS in batches. */
    private var subtitleCapture: StreamSubtitleCapture? = null

    private var videoWidth = 0
    private var videoHeight = 0
    /** Pixel aspect ratio, from VideoSize.pixelWidthHeightRatio. 1 for square pixels. */
    private var videoSar = 1f
    private var resizeMode: String? = null
    private var bestFitUsingCover: Boolean? = null
    private var lastLayoutSignature: String? = null
    private val pipController = GlidePipController(this)
    private var pipHasPrevious = false
    private var pipHasNext = false
    private var hostActivity: Activity? = null

    /** A prop asked for the media to be (re)opened; see [applyPendingOpen]. */
    private var openPending = false

    /** Entered PiP and not yet expanded or closed. */
    private var inPipSession = false

    /**
     * Backgrounding is read from the Activity this view actually lives in. The two player
     * Activities share one ReactHost, so the ReactContext-wide host callbacks fire for
     * whichever Activity moved last, which is not always this one.
     */
    private val activityLifecycleCallbacks = object : Application.ActivityLifecycleCallbacks {
        override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
        override fun onActivityStarted(activity: Activity) {
            if (activity !== getHostActivity()) return
            if (hostStopped) t("app back on screen")
            hostStopped = false
            restartProgress()
            setVideoDecoding(true)
        }
        override fun onActivityResumed(activity: Activity) {
            // Expanded back from PiP (a PiP window is started but never resumed).
            if (activity === getHostActivity()) inPipSession = false
        }
        override fun onActivityPaused(activity: Activity) {}
        override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}

        /**
         * Stopped is the only state that means off screen for certain. A PiP window and a
         * split-screen pane both stay started, so both play on, and dismissing a PiP window
         * stops the Activity and lands here -- no dependence on whether the PiP mode change
         * or the stop arrives first.
         */
        override fun onActivityStopped(activity: Activity) {
            if (activity !== getHostActivity()) return
            t("app off screen ${where()}")
            hostStopped = true
            val p = player ?: return
            // Exact, and before VideoPlayerActivity.onStop may finish with it; JS's report could land after.
            (activity as? com.glide.app.VideoPlayerActivity)?.setStopPoint(sourceUri, p.currentPosition, p.duration)
            // A drag cut short by leaving never sends its final exact seek, and scrubbing
            // mode left on suppresses playback silently until Media3's stuck timeout.
            p.setScrubbingModeEnabled(false)
            // Stopped straight from PiP, never resumed, means the window was closed: an
            // explicit stop, so it pauses even with background play on.
            if (!playInBackground || inPipSession) {
                p.playWhenReady = false
            } else {
                // Playing on with nothing on screen: stop decoding a picture nobody sees.
                setVideoDecoding(false)
            }
            inPipSession = false
        }

        override fun onActivityDestroyed(activity: Activity) {
            if (activity !== getHostActivity()) return
            cleanUpResources()
        }
    }

    /** The host Activity is stopped: off screen, playing on in the background or not at all. */
    private var hostStopped = false

    /** Off while playing on in the background, so no decoder works on a picture nobody sees. */
    private fun setVideoDecoding(on: Boolean) {
        val p = player ?: return
        val params = p.trackSelectionParameters
        if (on == !params.disabledTrackTypes.contains(C.TRACK_TYPE_VIDEO)) return
        Log.w(TAG, "video decoding on=$on")
        p.trackSelectionParameters = params.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, !on).build()
    }

    /**
     * Progress events, only while playing ([restartProgress] starts it). Off screen nothing
     * is drawn from them; JS only keeps the resume point, so they slow to one every 5 s.
     * Paused on a live stream they go on once a second: the window slides on, so "how far
     * behind" keeps growing.
     */
    private val progressTick = object : Runnable {
        override fun run() {
            val p = player ?: return
            if (!ticks(p) || progressIntervalMs <= 0) return
            emit(EVENT_PROGRESS, eventMap())
            val next = if (hostStopped) BACKGROUND_PROGRESS_MS else if (p.isPlaying) progressIntervalMs else PAUSED_LIVE_PROGRESS_MS
            progressHandler.postDelayed(this, next)
        }
    }

    private fun ticks(p: Player) = p.isPlaying || (p.playbackState == Player.STATE_READY && isLiveNow(p))

    private fun restartProgress() {
        progressHandler.removeCallbacks(progressTick)
        val p = player ?: return
        if (ticks(p) && progressIntervalMs > 0) progressHandler.post(progressTick)
    }

    init {
        addView(surfaceView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        addView(subtitleView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        getHostActivity()
        (context.applicationContext as? Application)?.registerActivityLifecycleCallbacks(activityLifecycleCallbacks)
        pipController.attach()
    }

    // -- Geometry ------------------------------------------------------------------------

    fun setResizeMode(mode: String?) {
        if (mode == resizeMode) return
        resizeMode = mode
        // A mode change invalidates the best-fit hysteresis: it is state about a decision
        // for a mode we may no longer be in.
        bestFitUsingCover = null
        Log.d(TAG, "resizeMode=$mode")
        relayoutSurface()
    }

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        layoutSurface(r - l, b - t)
    }

    /**
     * Re-run the child layout without waiting for a layout pass.
     *
     * `requestLayout()` is not enough here. React Native drives layout from its own shadow
     * tree and does not re-measure an Android view on request, so a resize-mode change sat
     * in the field doing nothing until something else forced a real pass -- in practice, a
     * rotation. Measured: six `resizeMode=` lines in a row with not one `layout` line
     * between them.
     */
    private fun relayoutSurface() {
        if (width > 0 && height > 0) {
            layoutSurface(width, height)
        }
    }

    private fun layoutSurface(w: Int, h: Int) {
        if (videoWidth <= 0 || videoHeight <= 0 || w <= 0 || h <= 0) {
            surfaceView.layout(0, 0, w, h)
            subtitleView.layout(0, 0, w, h)
            return
        }

        val geometry = computeGeometry(
            resizeMode, w, h, videoWidth, videoHeight, videoSar, bestFitUsingCover
        )
        geometry.bestFitUsingCover?.let { bestFitUsingCover = it }

        val childW: Int
        val childH: Int
        if (geometry.fill) {
            childW = w
            childH = h
        } else {
            childW = (videoWidth * videoSar * geometry.scale).roundToLong().toInt()
            childH = (videoHeight * geometry.scale).roundToLong().toInt()
        }
        // Centred, and deliberately allowed to exceed the view: cover, none and scale-down
        // all crop, and the parent FrameLayout clips.
        val x = (w - childW) / 2
        val y = (h - childH) / 2
        surfaceView.layout(x, y, x + childW, y + childH)
        // Subtitles go on the part of the video that is actually on screen. Laid out over the
        // whole cropped frame, a cue near the bottom of the video landed in the clipped-off
        // strip in cover, none and scale-down, and was never seen.
        subtitleView.layout(maxOf(x, 0), maxOf(y, 0), minOf(x + childW, w), minOf(y + childH, h))

        // Logged whenever the result changes, never per pass: the absence of this line
        // after a mode change is what exposed the requestLayout() problem above, so it has
        // to be a reliable signal rather than a conditional one.
        val signature = "$resizeMode/${w}x$h/${childW}x$childH"
        if (signature != lastLayoutSignature) {
            lastLayoutSignature = signature
            Log.d(
                TAG,
                "layout mode=$resizeMode view=${w}x$h video=${videoWidth}x$videoHeight " +
                    "sar=$videoSar scale=${geometry.scale} child=${childW}x$childH"
            )
        }
    }

    // -- Props ---------------------------------------------------------------------------

    fun setSource(src: ReadableMap?) {
        val uri = src?.takeIf { it.hasKey("uri") }?.getString("uri")
        if (uri.isNullOrEmpty()) {
            return
        }
        // Seconds on the wire, as VLC's :start-time was. This is the whole of resume now.
        val startSec = if (src.hasKey("startTime") && !src.isNull("startTime")) {
            src.getDouble("startTime")
        } else {
            0.0
        }
        val startMs = if (startSec > 0) (startSec * 1000).roundToLong() else C.TIME_UNSET

        // Sent with every HTTP request for this source: the "headers" of an external open.
        val headers = src.takeIf { it.hasKey("headers") && !it.isNull("headers") }?.getMap("headers")
            ?.toHashMap()?.mapValues { it.value.toString() }.orEmpty()

        val addon = src.hasKey("addon") && !src.isNull("addon") && src.getBoolean("addon")
        val live = src.hasKey("live") && !src.isNull("live") && src.getBoolean("live")
        // "hls" / "dash": an addon link its test found to be a stream, though its name doesn't say so.
        val stream = src.takeIf { it.hasKey("stream") && !it.isNull("stream") }?.getString("stream")

        if (uri == sourceUri && startMs == startPositionMs && headers == requestHeaders && addon == addonSource &&
            live == liveSource && stream == streamKind && player != null
        ) {
            return
        }
        requestHeaders = headers
        addonSource = addon
        liveSource = live
        streamKind = stream
        if (uri != sourceUri) {
            // Track ids index this media's tracks; they mean nothing for another file.
            chosenAudioTrack = null
            chosenTextTrack = null
        }
        sourceUri = uri
        startPositionMs = startMs
        openPending = true
    }

    /**
     * Props arrive as a map in no guaranteed order, so opening from a setter built the whole
     * player -- codecs, session, surface -- and then rebuilt it at once when a later prop in
     * the same update (enhancement) needed a re-open. Setters only mark it; the view
     * manager calls this once the whole update has been applied.
     */
    fun applyPendingOpen() {
        if (!openPending) return
        openPending = false
        openMedia()
    }

    fun setPaused(paused: Boolean) {
        if (paused != pausedProp) t(if (paused) "pause ${where()}" else "play ${where()}")
        pausedProp = paused
        val p = player ?: return
        if (paused && p.playWhenReady) pausedAtMs = android.os.SystemClock.elapsedRealtime()
        if (!paused) {
            // A `.ts` channel or RTSP has no "Go live" (no window to seek in): after a pause it
            // would play on from where it stopped, behind for good, so it is opened afresh.
            val uri = sourceUri
            if (liveProgressive && uri != null && pausedAtMs > 0 && p.playbackState != Player.STATE_IDLE &&
                android.os.SystemClock.elapsedRealtime() - pausedAtMs >= PROGRESSIVE_REOPEN_AFTER_PAUSE_MS
            ) {
                Log.d(TAG, "live feed resumed after a pause, reopening at live")
                p.setMediaItem(buildMediaItem(uri))
                p.prepare()
            }
            pausedAtMs = 0L
            // ExoPlayer ignores play when ENDED (restart it) or IDLE after a final error or
            // stopPlayer (prepare it), as Media3's own play button does.
            when (p.playbackState) {
                Player.STATE_ENDED -> p.seekToDefaultPosition()
                Player.STATE_IDLE -> p.prepare()
            }
            // Re-register on every resume, not only on open: Media3 drops the service after
            // ten paused minutes in the background, and its stop releases the video session,
            // so the next background play would run with no session, notification or FGS.
            // Idempotent while both are still in place.
            GlidePlayerHolder.start(context, p, getHostActivity()?.javaClass)
        }
        // A play or pause is never part of a drag. Every drag ends in an exact seek, which
        // turns scrubbing mode off; this is the backstop if one ever does not, since a
        // player left in it stays silently suppressed.
        p.setScrubbingModeEnabled(false)
        p.playWhenReady = !paused
        // The stall check is armed only by a play that buffers: one already buffering when play
        // was pressed needs it too.
        progressHandler.removeCallbacks(liveStall)
        if (!paused && playedLive && p.playbackState == Player.STATE_BUFFERING) {
            stallBytes = loadedBytes
            progressHandler.postDelayed(liveStall, PlayerErrorPolicy.LIVE_STALL_MS)
        }
    }

    fun setRate(rate: Float) {
        if (rate <= 0f) return
        rateProp = rate
        applyRate()
    }

    /**
     * Live plays at 1x: faster runs into the live edge and stalls over and over, and any speed
     * but 1x turns off media3's gentle catch-up to the live point.
     */
    private fun effectiveRate(): Float = if (player?.let { isLiveNow(it) } == true) 1f else rateProp

    private fun applyRate() {
        val p = player ?: return
        val rate = effectiveRate()
        if (p.playbackParameters.speed != rate) p.playbackParameters = PlaybackParameters(rate)
        audioDelayProcessor?.delayMs = delayInContentMs()
    }

    /**
     * The delay runs before Sonic in the sink, so it is measured in content time: at 2x a
     * 200 ms delay would be heard as 100 ms. Scaled up by the speed to stay what was asked.
     */
    private fun delayInContentMs(): Int = Math.round(audioDelayMs * effectiveRate())

    fun setMuted(muted: Boolean) {
        mutedProp = muted
        player?.volume = if (muted) 0f else 1f
    }

    fun setRepeat(repeat: Boolean) {
        repeatProp = repeat
        player?.repeatMode = if (repeat) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
    }

    fun setPlayInBackground(enabled: Boolean) {
        playInBackground = enabled
        (getHostActivity() as? com.glide.app.VideoPlayerActivity)?.playInBackground = enabled
    }

    /**
     * Select a subtitle track by its ordinal among the container's subtitle streams, or -1
     * to disable text output entirely.
     *
     * Set for embedded tracks (bitmap and text). Subtitle files JS parsed itself pass -1:
     * they are rendered from a full cue list in JS, which haptics and subtitle delay need.
     */
    fun setTextTrack(ordinal: Int) {
        t("subtitle track -> $ordinal")
        chosenTextTrack = ordinal
        val p = player
        if (p == null || !tracksKnown) {
            pendingTextTrack = ordinal
            return
        }
        pendingTextTrack = null

        if (ordinal < 0) {
            p.trackSelectionParameters = p.trackSelectionParameters.buildUpon()
                .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .build()
            subtitleView.setCues(emptyList())
            return
        }

        val entry = textTracks.getOrNull(ordinal)
        if (entry == null) {
            Log.w(TAG, "text track ordinal=$ordinal out of range (${textTracks.size} tracks)")
            return
        }
        Log.d(TAG, "text track select ordinal=$ordinal")
        p.trackSelectionParameters = p.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            .setOverrideForType(TrackSelectionOverride(entry.first, entry.second))
            .build()
    }

    // -- Picture in picture ---------------------------------------------------------------
    // The controller is a straight port of VlcPipController: its aspect clamping, bounds
    // enforcement and ancestor-transform neutralisation were all earned against real device
    // behaviour, so it was moved rather than rewritten. The VLC copy dies with its module
    // in phase 4.

    /**
     * JS states only that PiP is currently allowed (player focused, nothing modal on top).
     * Geometry, source rect and auto-enter arming are decided here, where the video
     * dimensions and view bounds actually live.
     */
    fun setPipEnabled(enabled: Boolean) {
        pipController.setEnabled(enabled)
    }

    fun enterPictureInPicture() {
        pipController.enter()
    }

    /** Whether next/previous exist, so the PiP window can grey out the ones that don't. */
    fun setPipHasPrevious(value: Boolean) {
        pipHasPrevious = value
        pipController.setSkipAvailable(pipHasPrevious, pipHasNext)
    }

    fun setPipHasNext(value: Boolean) {
        pipHasNext = value
        pipController.setSkipAvailable(pipHasPrevious, pipHasNext)
    }

    /** The PiP window's play/pause: the same decision as Media3's own play button. */
    fun togglePlayPauseFromPip() {
        val p = player ?: return
        setPaused(!Util.shouldShowPlayButton(p))
    }

    /** Next/previous live in JS, which owns the playlist; the player only ever holds one item. */
    fun onPipSkip(next: Boolean) {
        emit(if (next) EVENT_PIP_NEXT else EVENT_PIP_PREVIOUS, Arguments.createMap())
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        pipController.onAttachedToWindow()
    }


    /** Called by [GlidePipController] once the Activity has changed PiP state. */
    fun onPipModeChangedInternal(inPipMode: Boolean) {
        Log.d(TAG, if (inPipMode) "entered PiP window" else "left PiP window")
        // Cleared on resume (expanded) or stop (closed), not here: the mode change and the
        // stop arrive in either order when a PiP window is closed.
        if (inPipMode) inPipSession = true
        player?.setScrubbingModeEnabled(false)
        // Whether leaving PiP means expanded or dismissed is the Activity's stop to say,
        // handled in activityLifecycleCallbacks. Here only the window size changed.
        relayoutSurface()
    }

    /**
     * The Activity whose window this view's surface is in, found by unwrapping the view's
     * own context. [ReactContext.getCurrentActivity] names whichever Activity resumed last
     * in the process, which is a different one whenever the library is open behind a video.
     */
    fun getHostActivity(): Activity? {
        hostActivity?.let { return it }
        var ctx: android.content.Context? = context
        while (ctx is ContextWrapper) {
            if (ctx is Activity) {
                hostActivity = ctx
                return ctx
            }
            ctx = ctx.baseContext
        }
        return try {
            reactContext.currentActivity
        } catch (e: RuntimeException) {
            null
        }
    }

    /**
     * Notification and lock-screen metadata. Applied to the live item rather than only at
     * open, because the title arrives from JS after the source does.
     */
    fun setVideoTitle(title: String?) {
        if (title == videoTitle) return
        videoTitle = title
        updateMediaMetadata()
    }

    fun setVideoArtist(artist: String?) {
        if (artist == videoArtist) return
        videoArtist = artist
        updateMediaMetadata()
    }

    private fun updateMediaMetadata() {
        val p = player ?: return
        val uri = sourceUri ?: return
        // replaceMediaItem, not setMediaItem: setMediaItem would restart playback from the
        // beginning just to relabel the notification.
        p.replaceMediaItem(0, buildMediaItem(uri))
    }

    private fun buildMediaItem(uri: String): MediaItem =
        MediaItem.Builder()
            .setUri(uri)
            .setMimeType(streamMimeType(uri))
            // Live only: lets media3 play up to 3% faster or slower to hold its distance from
            // the live point, so a stall doesn't leave it further behind for good. (It needs the
            // feed's clock times, EXT-X-PROGRAM-DATE-TIME; without them "Go live" is the remedy.)
            .setLiveConfiguration(MediaItem.LiveConfiguration.Builder().setMinPlaybackSpeed(0.97f).setMaxPlaybackSpeed(1.03f).build())
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(videoTitle)
                    .setArtist(videoArtist)
                    .build()
            )
            .build()

    /**
     * HLS or DASH, from the source's `stream` (its link test) or the MIME type the link was opened
     * with. Media3 tells them apart by the URL's extension otherwise, so an extensionless playlist
     * was read as a plain file and failed (a tested pengu.uk link, 2026-12-08).
     */
    private fun streamMimeType(uri: String): String? {
        when (streamKind) {
            "hls" -> return MimeTypes.APPLICATION_M3U8
            "dash" -> return MimeTypes.APPLICATION_MPD
        }
        if (uri == hlsGuessUri) return MimeTypes.APPLICATION_M3U8
        val intent = getHostActivity()?.intent ?: return null
        if (intent.data?.toString() != uri) return null
        return when (intent.type?.lowercase()) {
            "application/x-mpegurl", "application/vnd.apple.mpegurl",
            "audio/x-mpegurl", "audio/mpegurl" -> MimeTypes.APPLICATION_M3U8
            "application/dash+xml" -> MimeTypes.APPLICATION_MPD
            else -> null
        }
    }

    /**
     * Ten band gains in dB, or null to switch the equalizer off. The UI's bands are fixed
     * (60Hz..16kHz) but `android.media.audiofx.Equalizer` exposes however many the device
     * implements -- five, typically -- so each device band takes the gain of the nearest
     * requested frequency. A system effect on our own audio session, rather than VLC's
     * engine-specific one.
     */
    fun setAudioEqualizer(bands: ReadableArray?) {
        equalizerBands = GlideEqualizer.toBandLevels(bands)
        applyEqualizer()
    }

    /**
     * Volume above 100%, for when the system stream is already at max. JS caps it at 100 on
     * the speaker; on headphones it goes to 200, which LoudnessEnhancer reaches as gain with
     * its own limiter rather than clipping samples.
     */
    fun setVolumeBoost(percent: Int) {
        volumeBoostPercent = percent.coerceIn(100, 200)
        applyVolumeBoost()
    }

    private fun applyVolumeBoost() {
        // Never on the phone's speaker. Unknown counts as speaker. Forgetting the level too
        // means plugging headphones back in does not bring the boost back by itself.
        if (volumeBoostPercent > 100 &&
            com.glide.app.audio.AudioVolumeModule.isOnSpeaker(context)) {
            volumeBoostPercent = 100
        }
        if (volumeBoostPercent > 100 && !outputWatcherRegistered) {
            audioManager?.registerAudioDeviceCallback(outputWatcher, progressHandler)
            outputWatcherRegistered = true
        } else if (volumeBoostPercent <= 100 && outputWatcherRegistered) {
            audioManager?.unregisterAudioDeviceCallback(outputWatcher)
            outputWatcherRegistered = false
        }
        if (volumeBoostPercent <= 100) {
            loudnessEnhancer?.release()
            loudnessEnhancer = null
            return
        }
        val sessionId = player?.audioSessionId ?: C.AUDIO_SESSION_ID_UNSET
        if (sessionId == C.AUDIO_SESSION_ID_UNSET) return
        try {
            val enhancer = loudnessEnhancer ?: LoudnessEnhancer(sessionId).also { loudnessEnhancer = it }
            // Amplitude ratio to millibels: 150% is +3.5 dB, 200% is +6 dB.
            enhancer.setTargetGain((2000 * log10(volumeBoostPercent / 100.0)).toInt())
            enhancer.enabled = true
        } catch (e: RuntimeException) {
            Log.w(TAG, "volume boost unavailable: ${e.message}")
            loudnessEnhancer = null
        }
    }

    /** Milliseconds; positive plays the audio later. Live, no re-open. */
    fun setHaptics(enabled: Boolean) {
        if (enabled == (haptics != null)) return
        if (!enabled) {
            haptics?.release()
            haptics = null
            return
        }
        haptics = HapticPerformer(context).also { h -> h.setCues(hapticCues); h.setPreset(hapticPreset); h.setStrength(hapticStrength); sourceUri?.takeIf { player != null }?.let { h.open(it) } }
        syncHaptics(hard = true)
    }

    /** The film's SDH subtitle cues for the Director, its lines too: they put the captions on the film's speech. */
    fun setHapticCues(cues: List<HapticMeaning.Cue>) {
        hapticCues = cues
        haptics?.setCues(cues)
    }

    /** Subtle / Cinematic / Intense (haptics Phase 6), live. */
    fun setHapticPreset(preset: HapticDirector.Preset) {
        hapticPreset = preset
        haptics?.setPreset(preset)
    }

    /** Haptic strength 0..1 (Phase 6), live. */
    fun setHapticStrength(strength: Float) {
        hapticStrength = strength
        haptics?.setStrength(strength)
    }

    private fun syncHaptics(hard: Boolean) {
        val p = player ?: return
        haptics?.sync(p.isPlaying, p.currentPosition, p.playbackParameters.speed, delayInContentMs(), hard)
    }

    fun setAudioDelay(ms: Int) {
        audioDelayMs = ms
        audioDelayProcessor?.delayMs = delayInContentMs()
        syncHaptics(hard = true)
    }

    /**
     * The volume leveler (docs/volume-leveler.md). Stereo and mono switch in place with a
     * crossfade. 5.1/7.1 change layout (stereo out when on): the sink reconfigures on the
     * playback thread and a seek to here applies it on a clean buffer boundary.
     * Passthrough cannot be processed at all, so a format that is passed through when off
     * and decoded when on is re-opened from where it is.
     */
    fun setVolumeLeveler(enabled: Boolean) {
        if (enabled == levelerEnabled) return
        levelerEnabled = enabled
        leveler?.enabled = enabled
        Log.d(TAG, "volume leveler=$enabled")
        val p = player ?: return
        if (levelerSink?.switchesPassthrough(p.audioFormat) == true) {
            startPositionMs = p.currentPosition.takeIf { it > 0 } ?: C.TIME_UNSET
            openPending = true
            return
        }
        if (leveler?.needsReconfigure() != true) return
        val sink = levelerSink ?: return
        p.createMessage { _, _ -> sink.reconfigure() }.send()
        p.seekTo(p.currentPosition)
    }

    private fun applyEqualizer() {
        val sessionId = player?.audioSessionId ?: C.AUDIO_SESSION_ID_UNSET
        if (sessionId == C.AUDIO_SESSION_ID_UNSET && equalizerBands != null) return
        equalizer = GlideEqualizer.apply(equalizer, equalizerBands, sessionId)
    }

    /**
     * Colour enhancement, as GPU shaders on the frames the hardware decoder already
     * produced. The VLC path could not do this: `--video-filter=adjust` forced
     * `--no-mediacodec-dr`, which dropped the device to software 4K decode and kept it there
     * for the session, so every toggle also rebuilt the player. Here it is a list swap on a
     * running player -- no recreate, no decoder change, no sticky pipeline flag.
     */
    fun setVideoEnhancement(enabled: Boolean) {
        if (enabled == enhancementEnabled) return
        enhancementEnabled = enabled
        // Armed on an SDR video: switched in place, nothing downloaded again. HDR must leave the
        // effects path to look right (below), and arming one is a prepare-time decision.
        if (effectsArmed && videoHdr == false) {
            enhancement.on = enabled
            t("colour enhancement=$enabled (in place) ${where()}")
            return
        }
        t("colour enhancement=$enabled (reopens) ${where()}")
        // Re-open rather than swap the effect list. Arming or disarming the frame processor
        // is a prepare-time decision (see openMedia), so the player has to be rebuilt --
        // from where it currently is, not from the top.
        val p = player ?: return
        startPositionMs = p.currentPosition.takeIf { it > 0 } ?: C.TIME_UNSET
        openPending = true
    }

    private fun buildEffects(): List<Effect> =
        if (enhancementEnabled) listOf(enhancement) else emptyList()

    /**
     * One GL effect for SDR and HDR -- see [ColorEnhancement]. Media3's obvious choice,
     * `HslAdjustment` plus `Contrast` as the migration plan proposed, cannot be used at all:
     * `HslShaderProgram` throws `IllegalArgumentException: HDR is not yet supported`, killing
     * playback on exactly the content this migration exists to fix.
     */
    private val enhancement = ColorEnhancementEffect()

    /**
     * Live: a uniform read per frame, so unlike the toggle it needs no re-open. While paused no
     * frame is drawn, so the change shows on resume. Re-seeking in place does not help: it runs
     * (BUFFERING -> READY) but media3's effects path does not redisplay a paused frame --
     * measured, the capture stayed byte-identical.
     */
    fun setVideoEnhancementStrength(strength: Float) {
        enhancement.strength = strength
    }

    /**
     * Select an audio track by the id handed out in the load event. Arrives before the media
     * is open on a remount, so it is held until the track list exists.
     *
     * No retry loop and no coalescing Handler: `TrackSelectionParameters` is accepted at any
     * time, unlike VLC's setAudioTrack, which rejected calls made too early and needed
     * `scheduleAudioTrackApply` to keep trying.
     */
    fun setAudioTrack(id: Int) {
        t("audio track -> $id")
        chosenAudioTrack = id
        val p = player
        if (p == null || !tracksKnown) {
            pendingAudioTrack = id
            return
        }
        pendingAudioTrack = null
        val entry = audioTracks.getOrNull(id)
        if (entry == null) {
            Log.w(TAG, "audio track id=$id out of range (${audioTracks.size} tracks)")
            return
        }
        Log.d(TAG, "audio track select id=$id")
        p.trackSelectionParameters = p.trackSelectionParameters.buildUpon()
            .setOverrideForType(TrackSelectionOverride(entry.first, entry.second))
            .build()
    }

    /**
     * The previous episode's audio language, ahead of the device's at open: the player starts
     * on it rather than switching audibly once JS has read the track list. Open-time only.
     */
    private var preferredAudioLanguage: String? = null

    fun setPreferredAudioLanguage(language: String?) {
        preferredAudioLanguage = language?.takeIf { it.isNotBlank() }
    }

    /** The user's language order, most preferred first. Empty when the list is unreadable. */
    private fun deviceLanguages(): Array<String> {
        val locales = context.resources.configuration.locales
        return (0 until locales.size()).mapNotNull { locales[it]?.language?.takeIf(String::isNotEmpty) }
            .toTypedArray()
    }

    fun setProgressUpdateInterval(intervalMs: Long) {
        progressIntervalMs = intervalMs
        restartProgress()
    }

    /**
     * Seeks are view commands, not props: every call is a request, so seeking to the same
     * spot twice (two jumps back that both clamp to 0:00) works. `exact = false` is the
     * scrubber's live preview, issued every 40 ms; CLOSEST_SYNC keeps each one cheap and
     * the committed seek that follows is EXACT.
     *
     * `exact = false` also means a drag is in progress, which is what scrubbing mode is
     * for: it keeps the codec configured between seeks instead of flushing and re-priming
     * it ~25 times a second, and turns itself off on the committed seek.
     */
    fun seekTo(positionMs: Long, exact: Boolean) {
        val p = player ?: return
        val duration = p.duration
        if (duration == C.TIME_UNSET || duration <= 0) {
            Log.w(TAG, "seek dropped position=${positionMs}ms - duration unknown")
            t("seek to ${positionMs / 1000}s DROPPED: length unknown")
            return
        }
        // No index (a Matroska file without Cues): media3 would restart it from the start.
        if (!p.isCurrentMediaItemSeekable) {
            Log.w(TAG, "seek dropped position=${positionMs}ms - not seekable")
            t("seek to ${positionMs / 1000}s DROPPED: not seekable (no index?)")
            return
        }
        // stopPlayer() leaves the player idle. Seeking one is the revive path, and the media
        // has to be prepared again before a position means anything.
        if (p.playbackState == Player.STATE_IDLE) {
            p.prepare()
        }
        // Live: a seek to (about) the live point is "Go live", done the way media3 means it, so
        // a stale duration from JS can't land short. At live already, nothing to do: a seek to
        // here would throw away the buffer and spin. Other live seeks go to a segment start.
        val clock = liveClock(p)
        if (clock != null && positionMs >= clock.livePoint - liveSlackMs(p)) {
            p.setScrubbingModeEnabled(false)
            if (!clock.atLive) {
                Log.d(TAG, "seek to the live edge")
                p.seekToDefaultPosition()
            }
            return
        }
        p.setScrubbingModeEnabled(!exact)
        p.setSeekParameters(if (exact && clock == null) SeekParameters.EXACT else SeekParameters.CLOSEST_SYNC)
        val target = positionMs.coerceIn(0L, duration)
        Log.d(TAG, "seek to ${target}ms of ${duration}ms exact=$exact")
        if (exact) t("seek ${p.currentPosition / 1000}s -> ${target / 1000}s of ${duration / 1000}s ${where()}")
        p.seekTo(target)
    }

    // -- Commands ------------------------------------------------------------------------

    fun pausePlayer() {
        player?.playWhenReady = false
    }

    fun stopPlayer() {
        val p = player ?: return
        t("stop ${where()}")
        // A pending IO retry would prepare it again, and with playWhenReady still set the
        // stopped video played on behind the next one or after leaving.
        progressHandler.removeCallbacks(ioRetry)
        progressHandler.removeCallbacks(liveReconnect)
        progressHandler.removeCallbacks(liveStall)
        progressHandler.removeCallbacks(noData)
        p.playWhenReady = false
        p.stop()
        Log.d(TAG, "stopPlayer")
        emit(EVENT_STOPPED, eventMap().apply { putString("type", "Stopped") })
    }

    // -- Player lifecycle ----------------------------------------------------------------

    private fun isLocalUri(uriString: String): Boolean {
        val scheme = Uri.parse(uriString).scheme
        return scheme.isNullOrEmpty() ||
            scheme.equals("file", ignoreCase = true) ||
            scheme.equals("content", ignoreCase = true) ||
            scheme.equals("android.resource", ignoreCase = true)
    }

    private fun openMedia() {
        val uri = sourceUri ?: return
        releasePlayer()

        emit(EVENT_LOAD_START, Arguments.createMap())
        if (player != null || openedAt != 0L) t("close previous: ${loadedBytes / 1024}KB read")
        openedAt = android.os.SystemClock.elapsedRealtime()
        stateSince = openedAt
        pulseBytes = 0L
        t("OPEN ${com.glide.app.Trace.link(uri)} addon=$addonSource live=$liveSource start=${if (startPositionMs == C.TIME_UNSET) 0 else startPositionMs / 1000}s reopen=${uri == playedUri} headers=${requestHeaders.keys} watchdog=${addonSource && uri != playedUri}")
        loadedBytes = 0L
        loadMs = 0L
        loadingSince = 0L
        if (addonSource && uri != playedUri) {
            noDataBytes = -1L
            progressHandler.post(noData)
        }

        // Low memory: the library's images aren't on screen while a film plays; free them.
        if (com.glide.app.LowMemory.on && com.facebook.react.modules.fresco.FrescoModule.hasBeenInitialized())
            com.facebook.drawee.backends.pipeline.Fresco.getImagePipeline().clearMemoryCaches()

        // MODE_ON keeps platform decoders first and falls back to the FFmpeg extension only
        // where the device has none. On the test device that is every one of AC-3, E-AC-3,
        // DTS and TrueHD, which otherwise select no track and play silently with no error.
        val delayProcessor = AudioDelayProcessor().also { it.delayMs = delayInContentMs() }
        audioDelayProcessor = delayProcessor
        val levelerProcessor = VolumeLeveler().also { it.enabled = levelerEnabled }
        val heardProcessor = HeardAudio().also { HeardAudio.current = it; heardAudio = it }
        leveler = levelerProcessor
        val renderers = object : DefaultRenderersFactory(context) {
            // Custom processors only run on the 16-bit path: float output would skip both.
            override fun buildAudioSink(
                context: android.content.Context,
                enableFloatOutput: Boolean,
                enableAudioOutputPlaybackParams: Boolean,
            ): AudioSink = LevelerAudioSink(
                DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioOutputPlaybackParameters(enableAudioOutputPlaybackParams)
                    .setAudioProcessors(arrayOf(heardProcessor, levelerProcessor, delayProcessor))
                    .build(),
                levelerProcessor,
            ).also { it.heard = heardProcessor; levelerSink = it }
        }.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)
            .setEnableDecoderFallback(true)

        val wakeMode = if (isLocalUri(uri)) C.WAKE_MODE_LOCAL else C.WAKE_MODE_NETWORK

        // Cross-protocol redirects (http to https) are followed, or such a link failed to open.
        // A live channel has no debrid link to wait for: a dead feed should fail in seconds.
        val timeout = if (liveSource) LIVE_TIMEOUT_MS else AddonSource.TIMEOUT_MS
        val client = if (addonSource) {
            FallbackDns.playerClient.newBuilder()
                .connectTimeout(timeout.toLong(), java.util.concurrent.TimeUnit.MILLISECONDS)
                .readTimeout(timeout.toLong(), java.util.concurrent.TimeUnit.MILLISECONDS).build()
        } else FallbackDns.playerClient
        val http = OkHttpDataSource.Factory(client)
            // The name HttpURLConnection sent before (Dalvik/...), not OkHttp's; addons set their own below.
            .setUserAgent(System.getProperty("http.agent"))
            .setDefaultRequestProperties(requestHeaders)
            .setTransferListener(byteCounter)
        // Every web link: a server that can't skip is stopped at its first jump, not downloaded to it.
        val guarded = DataSource.Factory { AddonSource.RangeGuard(http.createDataSource()) }
        val httpSource: DataSource.Factory = if (addonSource) {
            // The link test's name (src/services/addons/http.ts USER_AGENT): a host that let the test
            // in must let the player in. An addon's own User-Agent header still wins.
            if (requestHeaders.keys.none { it.equals("User-Agent", ignoreCase = true) }) {
                http.setUserAgent("Glide/${com.glide.app.BuildConfig.VERSION_NAME} (Android)")
            }
            if (uri != playedUri) { landed.clear(); tails.clear(); mkvIndex.clear() }
            val checked = { AddonSource.Checked(guarded.createDataSource(), landed) }
            DataSource.Factory { AddonSource.Tail(checked(), checked, tails) }
        } else {
            guarded
        }

        // A stream's built-in text subtitles are read as the file loads, with their real times
        // (StreamSubtitleCapture). A local file keeps the plain factory: JS extracts those itself.
        subtitleCapture?.close()
        val capture = if (isLocalUri(uri)) null else StreamSubtitleCapture(::sendSubtitleCues)
        subtitleCapture = capture
        val extractors = DefaultExtractorsFactory().let { capture?.wrap(it) ?: it }

        // Outside everything, so the index lookup is served from the fetched end ([AddonSource.Tail]) and local, SMB and Telegram files get it too.
        val base = SmbAwareDataSource.Factory(DefaultDataSource.Factory(context, httpSource))
        val withIndex = DataSource.Factory { MkvIndexSource(base.createDataSource(), { base.createDataSource() }, mkvIndex) }
        val p = ExoPlayer.Builder(context, renderers)
            // smb:// to the network-share reader, tg:// to Telegram, everything else as before.
            .setMediaSourceFactory(DefaultMediaSourceFactory(withIndex, extractors)
                .setLoadErrorHandlingPolicy(PlayerErrorPolicy.loadPolicy))
            // The entire audio-focus subsystem of the VLC view is this one argument. With
            // handleAudioFocus = true the app must not request or respond to focus itself;
            // ducking, transient loss and resume-on-gain are the player's business.
            // USAGE_MEDIA is required here -- any other usage throws.
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                    .build(),
                /* handleAudioFocus = */ true
            )
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(wakeMode)
            .setLoadControl(DefaultLoadControl.Builder()
                // Read-ahead sits in the Java heap. media3's default (50 s, up to 131 MB) held
                // 42 MB of an 80 MB heap on a 1 GB TV: the system, short of RAM, kept forcing
                // GCs and the picture stuttered. A quarter of the app's heap: 20 MB there, 64 MB
                // on a typical phone, still tens of seconds of a film.
                .setTargetBufferBytes(context.getSystemService(ActivityManager::class.java).memoryClass * (1 shl 20) / 4)
                .apply {
                    // Low memory + a server on this device (Stremio): it already holds the film, so
                    // read ahead little and leave RAM for it; Android kills it first when short.
                    if (com.glide.app.LowMemory.on && PlayerErrorPolicy.isLoopback(uri)) {
                        setTargetBufferBytes(8 shl 20)
                        setBufferDurationsMs(15_000, 30_000, 2_500, 5_000)
                    }
                    // Telegram takes ~3 s to answer from a new spot; starting on 1 s of video (media3:
                    // 2.5 s, 5 s after a stall) takes ~1.5 s off each jump (docs/telegram.md seek matrix).
                    if (uri.startsWith("tg://")) setBufferDurationsMs(
                        DefaultLoadControl.DEFAULT_MIN_BUFFER_MS, DefaultLoadControl.DEFAULT_MAX_BUFFER_MS, 1000, 2000,
                    )
                }
                .build())
            .build()

        // Seeded before prepare, so the first track selection is already the right one.
        // Without this a dual-audio file starts on whichever track the container lists
        // first and switches audibly a moment later, once JS has read the track list and
        // sent its choice back. Subtitles follow the system captioning setting -- off
        // unless the user turned captions on in Android's accessibility settings -- rather
        // than a language guess that would switch them on for everyone.
        p.trackSelectionParameters = p.trackSelectionParameters.buildUpon()
            .setPreferredAudioLanguages(*(listOfNotNull(preferredAudioLanguage) + deviceLanguages()).toTypedArray())
            .setPreferredTextLanguageAndRoleFlagsToCaptioningManagerSettings(context)
            .build()

        player = p
        loadEmitted = false
        lastBuffering = null
        ioRetries = 0
        playedLive = false
        liveProgressive = false
        liveReconnects = 0
        liveSeekable = false
        pausedAtMs = 0L
        openingAtResumePoint = startPositionMs != C.TIME_UNSET
        silentAudioReported = false
        tracksKnown = false
        audioTracks.clear()
        textTracks.clear()
        // Re-applied once the new player lists its tracks (onTracksChanged).
        pendingAudioTrack = pendingAudioTrack ?: chosenAudioTrack
        pendingTextTrack = pendingTextTrack ?: chosenTextTrack
        p.setVideoSurfaceView(surfaceView)
        p.addListener(listener)
        p.addAnalyticsListener(formatListener)
        p.playbackParameters = PlaybackParameters(rateProp)
        p.volume = if (mutedProp) 0f else 1f
        p.repeatMode = if (repeatProp) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
        p.playWhenReady = !pausedProp

        // ONLY when enhancement is on, and never with an empty list.
        //
        // Calling setVideoEffects at all -- even with an empty list -- arms
        // DefaultVideoFrameProcessor, and that GL path tone-maps HDR to 8-bit sRGB.
        // Measured on device 2026-09-06, same file and same ExoPlayer, via SurfaceFlinger:
        //
        //   effects armed:  no BT2020 layer, every layer dataspace=V0_SRGB, colorMode=SRGB
        //   not armed:      dataspace=BT2020_ITU_PQ, colorMode=DISPLAY_P3
        //
        // On screen that is a washed-out picture with visible banding in dark scenes, on
        // HDR content only -- i.e. it silently undid the entire reason for this migration.
        // Arming it lazily is not an option either: the effects pipeline is a prepare-time
        // decision, which is why toggling enhancement re-opens the media.
        effectsArmed = enhancementEnabled
        enhancement.on = true
        videoHdr = null
        if (effectsArmed) {
            p.setVideoEffects(buildEffects())
        }

        Log.d(TAG, "open uri=$uri startPositionMs=$startPositionMs paused=$pausedProp " +
            "enhancement=$enhancementEnabled")
        // Resume is an argument, not a seek: no start-time resolver, no correction pass.
        p.setMediaItem(buildMediaItem(uri), startPositionMs)
        haptics?.open(uri)
        heardAudio?.clear()
        p.prepare()

        // The session describes this player directly -- no adapter mirroring its state.
        GlidePlayerHolder.start(context, p, getHostActivity()?.javaClass)
    }

    /** One batch of a stream's text-subtitle cues, each placed on its track's ordinal (the JS track index). */
    private fun sendSubtitleCues(batch: List<StreamSubtitleCapture.Item>) {
        val ordinals = HashMap<String, Int>()
        textTracks.forEachIndexed { ordinal, (group, index) -> group.getFormat(index).id?.let { ordinals[it] = ordinal } }
        val cues = Arguments.createArray()
        for (item in batch) {
            val track = ordinals[item.formatId] ?: continue
            cues.pushMap(Arguments.createMap().apply {
                putInt("track", track)
                putDouble("start", item.startUs / 1e6)
                putDouble("end", item.endUs / 1e6)
                putString("text", item.text)
            })
        }
        if (cues.size() == 0) return
        emit(EVENT_SUBTITLE_CUES, Arguments.createMap().apply { putArray("cues", cues) })
    }

    private fun releasePlayer() {
        subtitleCapture?.close()
        subtitleCapture = null
        progressHandler.removeCallbacksAndMessages(null)
        subtitleView.setCues(emptyList())
        equalizer?.release()
        equalizer = null
        loudnessEnhancer?.release()
        loudnessEnhancer = null
        audioDelayProcessor = null
        leveler = null
        levelerSink = null
        heardAudio?.let { if (HeardAudio.current === it) HeardAudio.current = null }
        heardAudio = null
        haptics?.close()
        credits?.cancel()
        credits = null
        player?.let {
            // The cost of background work to playback, for scripts/haptics-lab.js listen.
            it.videoDecoderCounters?.let { c ->
                c.ensureUpdated()
                Log.w(TAG, "playback dropped=${c.droppedBufferCount} rendered=${c.renderedOutputBufferCount}")
            }
            // Before release, never after: the session must not be left holding a released
            // player. That is the defect class the VLC adapter kept producing.
            GlidePlayerHolder.clear(context, it)
            it.removeListener(listener)
            it.release()
            // A Telegram film downloads to its end unless stopped: not after the player is gone.
            Td.stopStreams()
        }
        player = null
        keepScreenOn = false
    }

    fun cleanUpResources() {
        (context.applicationContext as? Application)?.unregisterActivityLifecycleCallbacks(activityLifecycleCallbacks)
        if (outputWatcherRegistered) {
            audioManager?.unregisterAudioDeviceCallback(outputWatcher)
            outputWatcherRegistered = false
        }
        pipController.detach()
        haptics?.release()
        haptics = null
        releasePlayer()
    }

    // -- Events --------------------------------------------------------------------------

    private val listener = object : Player.Listener {
        // After every batch, not just isPlaying: a pause while buffering changes the button
        // without changing isPlaying.
        override fun onEvents(player: Player, events: Player.Events) {
            pipController.setShowPlay(Util.shouldShowPlayButton(player))
        }

        override fun onPlaybackStateChanged(state: Int) {
            val p = player ?: return
            Log.d(TAG, "state=${stateName(state)} duration=${p.duration}")
            val now = android.os.SystemClock.elapsedRealtime()
            t("state ${stateName(state)} (previous lasted ${(now - stateSince) / 1000.0}s, ${(now - openedAt) / 1000.0}s since open) ${where()}")
            stateSince = now
            progressHandler.removeCallbacks(pulse)
            if (state == Player.STATE_BUFFERING) { pulseBytes = loadedBytes; progressHandler.postDelayed(pulse, 2000) }
            progressHandler.removeCallbacks(liveStall)
            when (state) {
                Player.STATE_BUFFERING -> {
                    emitBuffering(true)
                    if (playedLive && p.playWhenReady) {
                        stallBytes = loadedBytes
                        progressHandler.postDelayed(liveStall, PlayerErrorPolicy.LIVE_STALL_MS)
                    }
                }
                Player.STATE_READY -> {
                    // Healthy again: forgive earlier network failures so a long session
                    // is not killed by three unrelated hiccups hours apart.
                    ioRetries = 0
                    liveReconnects = 0
                    if (isLiveNow(p) && !playedLive) {
                        playedLive = true
                        liveProgressive = p.currentManifest == null
                    }
                    openingAtResumePoint = false
                    emitBuffering(false)
                    maybeEmitLoad()
                    restartProgress()
                }
                Player.STATE_ENDED -> {
                    // A `.ts` channel or RTSP "ends" when the server closes the connection: reconnect.
                    if (liveProgressive && liveReconnects < PlayerErrorPolicy.MAX_LIVE_RECONNECTS) {
                        scheduleLiveReconnect("connection closed")
                        return
                    }
                    // Snap the UI to the end before announcing it, as the VLC path did.
                    emit(EVENT_PROGRESS, Arguments.createMap().apply {
                        putBoolean("isPlaying", false)
                        putDouble("position", 1.0)
                        putDouble("currentTime", p.duration.toDouble())
                        putDouble("duration", p.duration.toDouble())
                    })
                    keepScreenOn = false
                    emit(EVENT_END, eventMap().apply { putString("type", "Ended") })
                }
                else -> Unit
            }
        }

        // Live is known (or stops: an ended playlist) only once the timeline says so.
        override fun onTimelineChanged(timeline: Timeline, reason: Int) {
            applyRate()
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            syncHaptics(hard = true)
            progressHandler.removeCallbacks(hapticAnchor)
            hapticAnchor.count = 0
            if (isPlaying && haptics != null) progressHandler.postDelayed(hapticAnchor, 100)
            restartProgress()
            // Ticks run only while playing, so mark every stop with one last tick at the exact
            // position. Pause, buffering and the IDLE left by an error all stop the clock, and
            // only pause has its own event: JS kept predicting the playhead through the rest.
            if (!isPlaying) emit(EVENT_PROGRESS, eventMap())
            // Scrubbing mode suppresses playback while the thumb is dragged, which reads as
            // isPlaying=false. It is not a pause: reporting one dropped keepScreenOn, told
            // PiP the video had stopped, and a Paused event landing after the drag ended
            // could leave the video paused. The drag's own commit seek ends it.
            if (!isPlaying && player?.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_SCRUBBING) {
                return
            }
            keepScreenOn = isPlaying
            Log.d(TAG, "isPlaying=$isPlaying")
            t("isPlaying=$isPlaying suppression=${player?.playbackSuppressionReason} ${where()}")
            if (isPlaying) {
                emit(EVENT_PLAYING, eventMap().apply { putString("type", "Playing") })
            } else if (player?.playbackState == Player.STATE_READY) {
                // READY and not playing is a pause. Buffering and ended have their own
                // events, and reporting either as a pause is how the old view's state got
                // out of step with the session.
                emit(EVENT_PAUSED, eventMap().apply { putString("type", "Paused") })
            }
        }

        override fun onAudioSessionIdChanged(audioSessionId: Int) {
            // The session id is not known until the audio renderer initialises, and it
            // changes across media. The effect has to follow it, so it is rebuilt here
            // rather than assumed to exist at open time.
            Log.d(TAG, "audioSessionId=$audioSessionId eq=${equalizerBands != null}")
            equalizer?.release()
            equalizer = null
            applyEqualizer()
            loudnessEnhancer?.release()
            loudnessEnhancer = null
            applyVolumeBoost()
        }

        override fun onTracksChanged(tracks: Tracks) {
            // The effects path loses the decoder's HDR metadata; the effect re-applies it.
            for (group in tracks.groups) {
                if (group.type != C.TRACK_TYPE_VIDEO) continue
                for (i in 0 until group.length) {
                    if (!group.isTrackSelected(i)) continue
                    videoHdr = androidx.media3.common.ColorInfo.isTransferHdr(group.getTrackFormat(i).colorInfo)
                    val info = group.getTrackFormat(i).colorInfo?.hdrStaticInfo
                    enhancement.hdrMetadata = ColorEnhancement.eglHdrMetadata(info)
                    Log.d(TAG, "video hdrStaticInfo=${info?.size ?: "none"} usable=${enhancement.hdrMetadata != null}")
                }
            }
            audioTracks.clear()
            for (group in tracks.groups) {
                if (group.type != C.TRACK_TYPE_AUDIO) continue
                for (i in 0 until group.length) {
                    val format = group.getTrackFormat(i)
                    // Unsupported tracks are listed too. An E-AC-3 track with no decoder is
                    // exactly the case that used to play silently with no error; the user
                    // must be able to see it and pick it, and find out it is the FFmpeg
                    // extension that is missing rather than the track.
                    Log.d(
                        TAG,
                        "audio track ${audioTracks.size} codec=${format.sampleMimeType} " +
                            "lang=${format.language} channels=${format.channelCount} " +
                            "SUPPORTED=${group.isTrackSupported(i)} " +
                            "SELECTED=${group.isTrackSelected(i)}"
                    )
                    audioTracks.add(Triple(group.mediaTrackGroup, i, group.isTrackSelected(i)))
                }
            }
            textTracks.clear()
            for (group in tracks.groups) {
                if (group.type != C.TRACK_TYPE_TEXT) continue
                for (i in 0 until group.length) {
                    val format = group.getTrackFormat(i)
                    // Logged with language so a mismatch against ffmpeg's list is visible:
                    // JS maps by ordinal, which assumes both enumerate the container's
                    // subtitle streams in the same order.
                    Log.d(
                        TAG,
                        "text track ${textTracks.size} codec=${format.sampleMimeType} " +
                            "lang=${format.language} SUPPORTED=${group.isTrackSupported(i)}"
                    )
                    textTracks.add(group.mediaTrackGroup to i)
                }
            }

            chapters = tracks.groups.flatMap { g ->
                (0 until g.length).flatMap { i ->
                    val m = g.getTrackFormat(i).metadata
                    (0 until (m?.length() ?: 0)).mapNotNull { k -> m?.get(k) as? Chapter }
                }
            }.map { (it.title?.value ?: "") to it.startTimeMs }.distinct()

            tracksKnown = true
            subtitleCapture?.ready()
            pendingAudioTrack?.let { setAudioTrack(it) }
            pendingTextTrack?.let { setTextTrack(it) }
            maybeEmitLoad()

            // No audio track has a decoder. Left alone, ExoPlayer either plays the picture in
            // silence or still selects the track and fails at decoder init (measured
            // 2026-10-20: WMA in MKV, audio/x-unknown). Drop audio, pause and say so; Retry
            // then plays the picture without sound.
            if (!silentAudioReported && PlayerErrorPolicy.hasNoPlayableAudio(tracks)) {
                silentAudioReported = true
                Log.w(TAG, "no audio track has a decoder")
                player?.let {
                    it.trackSelectionParameters = it.trackSelectionParameters.buildUpon()
                        .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true)
                        .build()
                    it.playWhenReady = false
                }
                keepScreenOn = false
                emit(EVENT_ERROR, eventMap().apply {
                    putString("type", "Error")
                    putString("error", "ERROR_CODE_AUDIO_UNSUPPORTED")
                })
            }
        }

        override fun onCues(cueGroup: androidx.media3.common.text.CueGroup) {
            // Native draws picture subtitles only. Text cues go to JS below and are drawn
            // there, in the user's subtitle style; handing them to SubtitleView as well put
            // every line on screen twice.
            subtitleView.setCues(cueGroup.cues.filter { it.bitmap != null })
            val cueArray = Arguments.createArray()
            for (cue in cueGroup.cues) {
                val text = cue.text?.toString() ?: ""
                if (text.isNotEmpty()) {
                    cueArray.pushMap(Arguments.createMap().apply {
                        putString("text", text)
                    })
                }
            }
            val params = Arguments.createMap().apply {
                putArray("cues", cueArray)
                putDouble("presentationTimeUs", cueGroup.presentationTimeUs.toDouble())
            }
            emit(EVENT_CUES, params)
        }

        override fun onVideoSizeChanged(videoSize: VideoSize) {
            // With effects armed this is the GL graph's output size, which is the surface's
            // size -- full screen on a fresh view, then pinned there by setFixedSize below.
            // Every resize mode then computed "fill". Measured 2026-10-16: a player opened
            // with enhancement on stayed at displayFrame 0..2412 through every mode tap.
            // The source format below is the truth in both paths.
            if (effectsArmed) return
            // Unknown while the video track is off in the background: keep the last geometry
            // so the picture comes back laid out as it left.
            if (videoSize.width == 0 || videoSize.height == 0) return
            // Anamorphic sources report a non-1 ratio here. Rotation needs no handling:
            // media3 applies it internally and width/height already account for it.
            applyVideoGeometry(videoSize.width, videoSize.height, videoSize.pixelWidthHeightRatio)
        }

        override fun onPlaybackParametersChanged(playbackParameters: PlaybackParameters) = syncHaptics(hard = true)

        override fun onPositionDiscontinuity(
            oldPosition: Player.PositionInfo,
            newPosition: Player.PositionInfo,
            reason: Int
        ) {
            syncHaptics(hard = true)
            if (reason != Player.DISCONTINUITY_REASON_SEEK) return
            Log.d(TAG, "seek landed at ${newPosition.positionMs}ms")
            t("seek landed at ${newPosition.positionMs / 1000}s")
            emit(EVENT_SEEK, eventMap().apply { putString("type", "TimeChanged") })
        }

        override fun onPlayerError(error: PlaybackException) {
            Log.e(TAG, "player error ${error.errorCodeName}", error)
            t("ERROR ${error.errorCodeName} (${error.errorCode}): ${generateSequence<Throwable>(error) { it.cause }.joinToString(" <- ") { "${it.javaClass.simpleName}: ${it.message?.take(120)}" }} retries=$ioRetries offline=${offline()} ${where()}")
            val refusal = generateSequence<Throwable>(error) { it.cause }.filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()
            val limitedHost = refusal?.let { PlayerErrorPolicy.limitedHost(it) }
            refusal?.let { t("  refused ${it.responseCode} by ${it.dataSpec.uri.host}: ${String(it.responseBody, Charsets.UTF_8).take(200).replace('\n', ' ')}") }

            // An addon's "still downloading" clip: no retry brings the file sooner. JS offers
            // another source.
            // A server that can't skip: retrying asks it the same. JS moves on to another source.
            if (generateSequence<Throwable>(error) { it.cause }.any { it is AddonSource.NoRanges }) {
                t("  -> server can't skip: given up")
                keepScreenOn = false
                emit(EVENT_ERROR, eventMap().apply {
                    putString("type", "Error")
                    putString("error", "source_no_ranges")
                })
                return
            }
            if (generateSequence<Throwable>(error) { it.cause }.any { it is AddonSource.NotReady }) {
                t("  -> addon says not ready (still downloading)")
                keepScreenOn = false
                emit(EVENT_ERROR, eventMap().apply {
                    putString("type", "Error")
                    putString("error", "addon_not_ready")
                })
                return
            }

            // A source/IO failure leaves ExoPlayer in STATE_IDLE permanently: playback is
            // simply dead until something calls prepare() again. LibVLC papered over this
            // with --http-reconnect, so network hiccups recovered on their own and nobody
            // had to think about it. Deleting the VLC init options deleted that too.
            //
            // Seen on a Stremio localhost stream: short seeks stayed inside the buffer and
            // worked, then a long seek forced a fresh range request, the local server
            // refused it, and the player never came back.
            //
            // ExoPlayer's own DefaultLoadErrorHandlingPolicy has already retried the load
            // before this fires, so retry a bounded number of times and slowly, then give
            // up and tell JS. Position is preserved: prepare() resumes where it stopped.
            // The audio decoder failing before the track change above landed. Audio is
            // disabled now and the card is already up: re-prepare without it.
            val p = player
            if (silentAudioReported && p != null && error is ExoPlaybackException &&
                error.type == ExoPlaybackException.TYPE_RENDERER &&
                p.getRendererType(error.rendererIndex) == C.TRACK_TYPE_AUDIO
            ) {
                p.prepare()
                return
            }

            if (PlayerErrorPolicy.shouldRestartFromBeginning(error.errorCode, openingAtResumePoint)) {
                Log.w(TAG, "resume point ${startPositionMs}ms is past the end of the file, playing from the start")
                t("  -> resume point past the end, playing from the start")
                openingAtResumePoint = false
                startPositionMs = C.TIME_UNSET
                player?.seekTo(0)
                player?.prepare()
                return
            }

            // A live feed that played and dropped: rejoin at the live edge with backoff, then tell JS.
            if (playedLive && PlayerErrorPolicy.shouldReconnectLive(error.errorCode, liveReconnects)) {
                scheduleLiveReconnect("${error.errorCodeName}")
                return
            }

            // No network at all (a lift, a train): not the source's fault; keep trying without using
            // up the retries, so it carries on when the signal is back.
            if (error.errorCode in 2000..2999 && offline()) {
                Log.w(TAG, "network error while offline, waiting for the network")
                t("  -> offline: waiting for the network (not counted)")
                progressHandler.postDelayed(ioRetry, PlayerErrorPolicy.IO_RETRY_DELAY_MS)
                return
            }

            // A file that breaks in its last stretch (a damaged tail in the credits) has been
            // watched: end it like the real end, so Up next follows instead of retries and an error.
            val q = player
            if (q != null && !q.isCurrentMediaItemLive && error.errorCode in 2000..2999 &&
                PlayerErrorPolicy.brokenTail(q.currentPosition, q.duration)
            ) {
                t("  -> ${(q.duration - q.currentPosition) / 1000}s before the end: treated as the end")
                keepScreenOn = false
                emit(EVENT_END, eventMap().apply { putString("type", "Ended") })
                return
            }

            // An addon link of unknown kind with no format a file has: most likely an HLS playlist
            // whose name doesn't say so (it was played before its link test). Opened as one, once.
            val uri = sourceUri
            if (addonSource && streamKind == null && uri != null && uri != hlsGuessUri && streamMimeType(uri) == null &&
                generateSequence<Throwable>(error) { it.cause }.any { it is androidx.media3.exoplayer.source.UnrecognizedInputFormatException }
            ) {
                t("  -> no file format found: opening it as HLS")
                hlsGuessUri = uri
                openMedia()
                return
            }

            if (PlayerErrorPolicy.shouldRetry(error.errorCode, ioRetries)) {
                ioRetries++
                Log.w(TAG, "recoverable IO error, retry $ioRetries/${PlayerErrorPolicy.MAX_IO_RETRIES}")
                t("  -> retry $ioRetries/${PlayerErrorPolicy.MAX_IO_RETRIES} in ${PlayerErrorPolicy.IO_RETRY_DELAY_MS}ms")
                progressHandler.postDelayed(ioRetry, PlayerErrorPolicy.IO_RETRY_DELAY_MS)
                return
            }

            if (PlayerErrorPolicy.shouldRejoinLiveEdge(error.errorCode, ioRetries)) {
                ioRetries++
                Log.w(TAG, "behind live window, rejoining at the live edge")
                t("  -> behind live window, rejoining")
                player?.seekToDefaultPosition()
                player?.prepare()
                return
            }

            keepScreenOn = false
            t("  -> given up, error sent to the app")
            emit(EVENT_ERROR, eventMap().apply {
                putString("type", "Error")
                // Its own name: the card offers settings, where a refused file would not.
                val denied = generateSequence<Throwable>(error) { it.cause }.any { it is com.glide.app.smb.Smb.LocalNetworkDenied }
                putString("error", when {
                    denied -> "LOCAL_NETWORK_DENIED"
                    PlayerErrorPolicy.sourceAppStopped(error.errorCode, sourceUri) -> "SOURCE_APP_STOPPED"
                    // The server's own limit: JS skips its links for a while instead of asking again.
                    limitedHost != null -> "source_host_limited@$limitedHost"
                    else -> error.errorCodeName
                })
            })
        }
    }

    /**
     * This video's network reads so far ([eventMap] `downloadBps`): bytes as they arrive, and the
     * time the player spent fetching (not waiting with a full buffer). Counted live: a film link is
     * one long download, so the library's own estimate (at a download's end) comes far too late.
     */
    @Volatile private var loadedBytes = 0L
    @Volatile private var loadMs = 0L
    @Volatile private var loadingSince = 0L
    private val byteCounter = object : TransferListener {
        override fun onTransferInitializing(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {}
        override fun onTransferStart(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {}
        override fun onBytesTransferred(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean, bytesTransferred: Int) {
            if (isNetwork) loadedBytes += bytesTransferred
        }
        override fun onTransferEnd(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {}
    }

    /** The decoder's input format: the video's real geometry, effects or not. Also the fetching time. */
    private val formatListener = object : AnalyticsListener {
        override fun onIsLoadingChanged(eventTime: AnalyticsListener.EventTime, isLoading: Boolean) {
            val now = android.os.SystemClock.elapsedRealtime()
            if (isLoading) { if (loadingSince == 0L) loadingSince = now }
            else if (loadingSince != 0L) { loadMs += now - loadingSince; loadingSince = 0L }
        }

        override fun onLoadError(
            eventTime: AnalyticsListener.EventTime,
            loadEventInfo: androidx.media3.exoplayer.source.LoadEventInfo,
            mediaLoadData: androidx.media3.exoplayer.source.MediaLoadData,
            error: java.io.IOException,
            wasCanceled: Boolean,
        ) = t("load error (player retries it itself) ${error.javaClass.simpleName}: ${error.message?.take(120)} canceled=$wasCanceled after ${loadEventInfo.loadDurationMs}ms ${loadEventInfo.bytesLoaded / 1024}KB")

        override fun onBandwidthEstimate(eventTime: AnalyticsListener.EventTime, totalLoadTimeMs: Int, totalBytesLoaded: Long, bitrateEstimate: Long) =
            t("bandwidth: ${totalBytesLoaded / 1024}KB in ${totalLoadTimeMs}ms, estimate %.2fMbps".format(bitrateEstimate / 1e6))

        override fun onDroppedVideoFrames(eventTime: AnalyticsListener.EventTime, droppedFrames: Int, elapsedMs: Long) =
            t("dropped $droppedFrames frames in ${elapsedMs}ms (device too slow for this video?)")

        // Sound can start before the picture: this says when the picture really showed.
        override fun onRenderedFirstFrame(eventTime: AnalyticsListener.EventTime, output: Any, renderTimeMs: Long) =
            t("picture drawn after ${android.os.SystemClock.elapsedRealtime() - openedAt}ms (${output.javaClass.simpleName}, effects=$effectsArmed) ${where()}")

        override fun onVideoDecoderInitialized(eventTime: AnalyticsListener.EventTime, decoderName: String, initializedTimestampMs: Long, initializationDurationMs: Long) =
            t("video decoder $decoderName (${initializationDurationMs}ms)")

        override fun onAudioDecoderInitialized(eventTime: AnalyticsListener.EventTime, decoderName: String, initializedTimestampMs: Long, initializationDurationMs: Long) =
            t("audio decoder $decoderName")

        override fun onAudioInputFormatChanged(eventTime: AnalyticsListener.EventTime, format: Format, decoderReuseEvaluation: DecoderReuseEvaluation?) =
            t("audio ${format.sampleMimeType} ${format.channelCount}ch ${format.language} ${format.bitrate / 1000}kbps")

        override fun onAudioUnderrun(eventTime: AnalyticsListener.EventTime, bufferSize: Int, bufferSizeMs: Long, elapsedSinceLastFeedMs: Long) =
            t("audio underrun (sound gap)")

        override fun onVideoInputFormatChanged(
            eventTime: AnalyticsListener.EventTime,
            format: Format,
            decoderReuseEvaluation: DecoderReuseEvaluation?,
        ) {
            t("video ${format.sampleMimeType} ${format.width}x${format.height} ${format.frameRate}fps ${if (format.bitrate > 0) "%.2fMbps".format(format.bitrate / 1e6) else "bitrate ?"} codecs=${format.codecs}")
            if (format.width <= 0 || format.height <= 0) return
            val sar = format.pixelWidthHeightRatio.takeIf { it > 0f } ?: 1f
            // Format is pre-rotation, VideoSize post: swap to match what VideoSize reports.
            if (format.rotationDegrees % 180 == 90) {
                applyVideoGeometry(format.height, format.width, 1f / sar)
            } else {
                applyVideoGeometry(format.width, format.height, sar)
            }
        }
    }

    private fun applyVideoGeometry(width: Int, height: Int, pixelRatio: Float) {
        val sar = pixelRatio.takeIf { it > 0f } ?: 1f
        if (width == videoWidth && height == videoHeight && sar == videoSar) return
        videoWidth = width
        videoHeight = height
        videoSar = sar
        Log.d(TAG, "video ${videoWidth}x$videoHeight sar=$videoSar")

        // Pin the surface buffer to the video's own dimensions.
        //
        // By default a SurfaceView sizes its buffer from its layout, and a SurfaceView
        // owns a separate compositor layer -- so every resize-mode change reallocated
        // the buffer queue, and the gap between releasing the old buffer and filling
        // the new one is the flash seen when switching modes.
        //
        // With a fixed size, changing the mode only moves and scales the *view*; the
        // buffer never changes, so there is nothing to reallocate. The decoder was
        // already producing frames at exactly this size, so nothing is resampled that
        // was not being resampled before.
        if (videoWidth > 0 && videoHeight > 0) {
            surfaceView.holder.setFixedSize(videoWidth, videoHeight)
        }
        // PiP wants the pixel ratio as a rational; media3 reports it as a float.
        pipController.setVideoGeometry(
            videoWidth, videoHeight, (videoSar * SAR_DENOMINATOR).roundToLong().toInt(),
            SAR_DENOMINATOR
        )
        requestLayout()
        relayoutSurface()
        maybeEmitLoad()
    }

    private fun maybeEmitLoad() {
        val p = player ?: return
        if (loadEmitted) return
        // Ready to play, not just the header read: on a slow line the picture can take 10-25 s after
        // the tracks are known, and JS treats this event as the start (loading screen, stall rules).
        if (p.playbackState != Player.STATE_READY) return
        val duration = p.duration
        // A live stream (RTSP above all) may never learn its length; it loads anyway, as live.
        val live = p.isCurrentMediaItemLive ||
            (duration == C.TIME_UNSET && p.playbackState == Player.STATE_READY)
        if (!live && (duration == C.TIME_UNSET || duration <= 0)) return
        // Both, or the load event ships a track list JS will never get a second chance at.
        if (!tracksKnown) return
        loadEmitted = true
        playedUri = sourceUri
        t("FIRST FRAME READY after ${android.os.SystemClock.elapsedRealtime() - openedAt}ms: duration=${duration / 1000}s live=$live seekable=${p.isCurrentMediaItemSeekable} audioTracks=${audioTracks.size} ${where()}")
        val info = Arguments.createMap()
        info.putDouble("sentAt", System.currentTimeMillis().toDouble())
        val clock = if (live) liveClock(p) else null
        info.putDouble("duration", if (live) (clock?.livePoint ?: 0L).toDouble() else duration.toDouble())
        info.putBoolean("isLive", live)
        info.putBoolean("seekable", seekableNow(p, clock))
        val trackArray = Arguments.createArray()
        audioTracks.forEachIndexed { id, (mediaTrackGroup, index, isSelected) ->
            trackArray.pushMap(Arguments.createMap().apply {
                putInt("id", id)
                putString("name", audioTrackName(mediaTrackGroup.getFormat(index), id))
                mediaTrackGroup.getFormat(index).language?.let { putString("language", it) }
                // For the info line ("5.1") and the Audio panel's rows ("Dolby Digital 5.1", "Default").
                val format = mediaTrackGroup.getFormat(index)
                format.channelCount.takeIf { it > 0 }?.let { putInt("channels", it) }
                format.sampleMimeType?.let { putString("codec", it) }
                format.label?.let { putString("label", it) }
                putBoolean("isDefault", format.selectionFlags and C.SELECTION_FLAG_DEFAULT != 0)
                // The container's own track id: [id] is this list's order, which follows the
                // renderers (an FFmpeg-decoded E-AC-3 lists after platform AAC), not the file's.
                mediaTrackGroup.getFormat(index).id?.let { putString("formatId", it) }
                putBoolean("isSelected", isSelected)
            })
        }
        info.putArray("audioTracks", trackArray)
        info.putArray("chapters", Arguments.createArray().apply {
            chapters.sortedBy { it.second }.forEach { (title, start) ->
                pushMap(Arguments.createMap().apply {
                    putString("title", title)
                    putDouble("start", start.toDouble())
                })
            }
        })
        val subTrackArray = Arguments.createArray()
        textTracks.forEachIndexed { id, (group, index) ->
            val format = group.getFormat(index)
            // Subtitles parsed during extraction all report media3-cues; the container's own
            // mime is kept in codecs. Without this a PGS track read as text.
            val mime = (if (format.sampleMimeType == MimeTypes.APPLICATION_MEDIA3_CUES) format.codecs
                else format.sampleMimeType).orEmpty()
            val isBitmap = mime.contains("pgs") || mime.contains("vobsub") || mime.contains("dvd")
            val codec = when {
                mime.contains("subrip") || mime.contains("srt") -> "srt"
                mime.contains("pgs") -> "pgs"
                mime.contains("ssa") || mime.contains("ass") -> "ass"
                mime.contains("vtt") -> "webvtt"
                mime.contains("tx3g") || mime.contains("quicktime") -> "mov_text"
                else -> mime.substringAfterLast("/")
            }
            val lang = format.language ?: "und"
            val title = format.label ?: if (lang != "und") lang else "Subtitle ${id + 1}"
            subTrackArray.pushMap(Arguments.createMap().apply {
                putInt("id", id)
                putInt("index", id)
                putString("name", title)
                putString("title", title)
                putString("language", lang)
                putString("codec", codec)
                putBoolean("isBitmap", isBitmap)
                // Automatic subtitle choice prefers the default track and avoids forced-only ones.
                putBoolean("isDefault", format.selectionFlags and C.SELECTION_FLAG_DEFAULT != 0)
                putBoolean("isForced", format.selectionFlags and C.SELECTION_FLAG_FORCED != 0)
            })
        }
        info.putArray("subtitleTracks", subTrackArray)
        // For the player's info line: PQ (HDR10, Dolby Vision's base) or HLG.
        val transfer = p.videoFormat?.colorInfo?.colorTransfer
        info.putBoolean("hdr", transfer == C.COLOR_TRANSFER_ST2084 || transfer == C.COLOR_TRANSFER_HLG)
        if (videoWidth > 0 && videoHeight > 0) {
            info.putMap("videoSize", Arguments.createMap().apply {
                putInt("width", videoWidth)
                putInt("height", videoHeight)
            })
        }
        Log.d(TAG, "load duration=${duration}ms audioTracks=${audioTracks.size}")
        emit(EVENT_LOAD, info)
        if (!live) findCredits(duration)
    }

    private fun findCredits(durationMs: Long) {
        val uri = sourceUri ?: return
        CreditsDetector.fromChapters(chapters, durationMs)?.let {
            Log.w(TAG, "credits chapter start=$it")
            emitCredits(it)
            return
        }
        // Frames over the network would download the film's end. Low memory: up to 240 decodes
        // beside playback make it stutter; the end of the film stands in (chapters still count).
        if (!isLocalUri(uri) || com.glide.app.LowMemory.on) return
        credits = CreditsAnalysis.start(context, uri, durationMs) { start ->
            progressHandler.post { if (sourceUri == uri && player != null) emitCredits(start) }
        }
    }

    private fun emitCredits(startMs: Long) {
        emit(EVENT_CREDITS, Arguments.createMap().apply { putDouble("start", startMs.toDouble()) })
    }

    /**
     * The language has to survive into this string: `findMatchingAudioTrack` picks the
     * preferred-language track by substring-matching the *name*, so a name of "Track 2"
     * would silently disable that preference.
     */
    private fun audioTrackName(format: androidx.media3.common.Format, id: Int): String {
        val label = format.label ?: format.language ?: "Track ${id + 1}"
        val codec = format.sampleMimeType?.substringAfter('/')?.uppercase()
        val channels = format.channelCount.takeIf { it > 0 }?.let { "${it}ch" }
        val detail = listOfNotNull(codec, channels).joinToString(" ")
        val language = format.language?.takeIf { format.label != null }
        return listOfNotNull(
            label,
            detail.takeIf { it.isNotEmpty() },
            language?.let { "[$it]" }
        ).joinToString(" - ")
    }

    private fun emitBuffering(buffering: Boolean) {
        if (lastBuffering == buffering) return
        lastBuffering = buffering
        emit(EVENT_BUFFERING, Arguments.createMap().apply {
            putBoolean("isBuffering", buffering)
            putDouble("bufferRate", if (buffering) 0.0 else 100.0)
            putString("type", "Buffering")
        })
    }

    /**
     * A live stream's (position, duration) for JS: 0 up to its live point (media3's default
     * position: the window less the hold-back) rather than the whole window. Played at the live
     * point the position stays there while the window slides under it, where the window's own
     * position fell back a segment at each playlist refresh. The bar reads how far behind live
     * you are, and a seek to the duration is "Go live". Null when not live.
     */
    private fun liveClock(p: Player): LiveClock? {
        if (!isLiveNow(p) || p.currentTimeline.isEmpty) return null
        val livePoint = p.currentTimeline.getWindow(p.currentMediaItemIndex, Timeline.Window()).defaultPositionMs
        if (livePoint == C.TIME_UNSET || livePoint <= 0) return null
        // Within about a segment of the live point is live: the place moves in segment steps as
        // the playlist refreshes, which made LIVE and "Go live" flicker.
        val behind = (livePoint - p.currentPosition).coerceAtLeast(0L)
        val atLive = behind < liveSlackMs(p)
        return LiveClock(if (atLive) livePoint else livePoint - behind, livePoint, atLive)
    }

    /**
     * Live with under 30 s to go back in (or none: a `.ts` channel, RTSP) gets no seek bar, only
     * LIVE, as most players do. Sent on every tick: a window can grow past 30 s after opening, and
     * a playlist that ends plays out as a normal, seekable video.
     */
    private fun seekableNow(p: Player, clock: LiveClock?): Boolean {
        if (!p.isCurrentMediaItemSeekable) return false
        if (!isLiveNow(p)) return true
        if ((clock?.livePoint ?: 0L) >= MIN_LIVE_WINDOW_MS) liveSeekable = true
        return liveSeekable
    }

    private data class LiveClock(val position: Long, val livePoint: Long, val atLive: Boolean)

    /**
     * Live now: a live HLS/DASH window still being added to, or a progressive feed (a `.ts`
     * channel, RTSP) without a length. Once an HLS playlist ends (EXT-X-ENDLIST) media3 keeps
     * isLive but drops isDynamic: it then plays out as a normal video.
     */
    private fun isLiveNow(p: Player): Boolean =
        p.isCurrentMediaItemLive && (p.isCurrentMediaItemDynamic || p.currentManifest == null)

    /** About one segment of the live playlist, at least 10 s ([PlayerErrorPolicy.liveSlackMs]). */
    private fun liveSlackMs(p: Player): Long {
        val targetUs = (p.currentManifest as? HlsManifest)?.mediaPlaylist?.targetDurationUs ?: 0L
        return PlayerErrorPolicy.liveSlackMs(targetUs / 1000)
    }

    /** The shape every VLC event carried, so the JS handlers need no branch on engine. */
    private fun eventMap(): WritableMap {
        val p = player
        val map = Arguments.createMap()
        val live = p != null && isLiveNow(p)
        val clock = if (live) liveClock(p!!) else null
        val duration = clock?.livePoint ?: p?.duration ?: C.TIME_UNSET
        val position = clock?.position ?: p?.currentPosition ?: 0L
        val known = duration != C.TIME_UNSET && duration > 0
        map.putBoolean("isPlaying", p?.isPlaying ?: false)
        map.putDouble("position", if (known) position.toDouble() / duration else 0.0)
        map.putDouble("currentTime", position.toDouble())
        map.putDouble("duration", if (known) duration.toDouble() else 0.0)
        // Live: whether it still is (an ended playlist turns into a normal video), and whether
        // the place is at the live point. Without a window there is nothing to be behind.
        map.putBoolean("isLive", live)
        if (live) map.putBoolean("atLive", clock?.atLive ?: true)
        if (p != null) map.putBoolean("seekable", seekableNow(p, clock))
        // How fast the link delivers while it's being read (not the video's own rate): for ranking (§4.2).
        val since = loadingSince
        val ms = loadMs + if (since != 0L) android.os.SystemClock.elapsedRealtime() - since else 0L
        if (ms >= 2000 && loadedBytes > 0) map.putDouble("downloadBps", loadedBytes * 1000.0 / ms)
        return map
    }

    /**
     * `getJSModule(RCTEventEmitter)` -- what the VLC view still uses -- works only through
     * the New Architecture interop shim, and logs an "Unhandled SoftException" for *every*
     * event saying it will stop working once interop is disabled. The events did arrive,
     * but a migration whose entire method is reading device logs cannot afford one stack
     * trace per progress tick.
     */
    private fun emit(event: String, map: WritableMap) {
        val dispatcher = UIManagerHelper.getEventDispatcherForReactTag(reactContext, id) ?: return
        dispatcher.dispatchEvent(GlideVideoEvent(UIManagerHelper.getSurfaceId(this), id, event, map))
    }

    private class GlideVideoEvent(
        surfaceId: Int,
        viewTag: Int,
        private val name: String,
        private val payload: WritableMap
    ) : Event<GlideVideoEvent>(surfaceId, viewTag) {
        override fun getEventName() = name
        override fun getEventData() = payload
    }

    private fun stateName(state: Int) = when (state) {
        Player.STATE_IDLE -> "IDLE"
        Player.STATE_BUFFERING -> "BUFFERING"
        Player.STATE_READY -> "READY"
        Player.STATE_ENDED -> "ENDED"
        else -> "?$state"
    }

    companion object {
        const val TAG = "GlidePlayer"

        /** Live: less than this to go back in shows no seek bar, only LIVE. */
        private const val MIN_LIVE_WINDOW_MS = 30_000L
        /** An addon link with no data at all for this long before its first frame is dead ([noData]). */
        private const val NO_DATA_MS = 15_000L
        /** Connect/read timeout for an addon's live channel. */
        private const val LIVE_TIMEOUT_MS = 10_000
        /** Paused on live, "how far behind" still grows: a tick a second. */
        private const val PAUSED_LIVE_PROGRESS_MS = 1000L
        /** A `.ts`/RTSP channel paused this long reopens at live on play. */
        private const val PROGRESSIVE_REOPEN_AFTER_PAUSE_MS = 10_000L

        /** Media3's IO/source failures. Everything in the 2000 block is worth retrying. */

        /** Denominator used to express media3's float pixel ratio as a rational for PiP. */
        private const val SAR_DENOMINATOR = 10000
        private const val BACKGROUND_PROGRESS_MS = 5000L

        const val EVENT_LOAD_START = "onVideoLoadStart"
        const val EVENT_LOAD = "onVideoLoad"
        const val EVENT_PROGRESS = "onVideoProgress"
        const val EVENT_SEEK = "onVideoSeek"
        const val EVENT_END = "onVideoEnd"
        const val EVENT_PLAYING = "onVideoPlaying"
        const val EVENT_PAUSED = "onVideoPaused"
        const val EVENT_STOPPED = "onVideoStopped"
        const val EVENT_BUFFERING = "onVideoBuffering"
        const val EVENT_ERROR = "onVideoError"
        const val EVENT_CUES = "onCues"
        const val EVENT_SUBTITLE_CUES = "onSubtitleCues"
        const val EVENT_CREDITS = "onCredits"
        const val EVENT_PIP_PREVIOUS = "onPipPrevious"
        const val EVENT_PIP_NEXT = "onPipNext"

        val EVENTS = arrayOf(
            EVENT_LOAD_START, EVENT_LOAD, EVENT_PROGRESS, EVENT_SEEK, EVENT_END,
            EVENT_PLAYING, EVENT_PAUSED, EVENT_STOPPED, EVENT_BUFFERING, EVENT_ERROR,
            EVENT_CUES, EVENT_SUBTITLE_CUES, EVENT_CREDITS, EVENT_PIP_PREVIOUS, EVENT_PIP_NEXT
        )
    }
}

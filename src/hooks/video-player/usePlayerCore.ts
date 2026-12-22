/**
 * usePlayerCore Hook
 */


import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GlidePlayerRef } from '@/components/VideoPlayer/GlidePlayer';
import { useSharedValue, useFrameCallback } from 'react-native-reanimated';
import { getResumablePosition } from '@/utils/playbackResume';
import {
    PlayerState,
    PlayerLoadData,
    PlayerProgressData,
    PlayerSeekEvent,
    PlayerBufferingEvent,
    UsePlayerCoreReturn,
    PLAYER_CONSTANTS,
} from './types';

// ─── CONSTANTS ────────────────────────────────────────────────────────────────

/** Minimum ms between live preview seeks while scrubbing. */
const LIVE_PREVIEW_THROTTLE_MS = 40;
const SEEK_SETTLE_WINDOW_MS = 700;
const SEEK_CONFIRM_EPSILON_SEC = 0.35;
const PLAY_PAUSE_INTENT_GUARD_MS = 900;

// ─── INITIAL STATE ────────────────────────────────────────────────────────────

const initialPlayerState: PlayerState = {
    paused: false,
    duration: 0,
    isVideoLoaded: false,
    isPlaying: false,
    isBuffering: false,
    isSeeking: false,
    playerStopped: false,
    errorText: null,
    isLive: false,
    seekable: true,
};

// ─── HOOK OPTIONS ─────────────────────────────────────────────────────────────

interface UsePlayerCoreOptions {
    videoPath: string;
    onAudioTracksLoaded?: (tracks: Array<{ id: number; name: string }>) => void;
    onSubtitleTracksLoaded?: (tracks: any[]) => void;
    /** A seek refused because the file has no index. */
    onSeekRefused?: () => void;
    onPlaybackPositionRestore?: (position: number) => void;
    getResumePosition?: () => number | null;
    sleepTimer?: number | null;
    onSleepTimerEnd?: () => void;
    onProgressSave?: () => void;
    initialPaused?: boolean;
    playbackRate?: number;
    /** Something on screen shows the position (the controls); false: the clock stops. */
    liveClock?: boolean;
}

/**
 * A shared value only JS writes, with JS's own copy to read. Reading `.value` of a plain shared value
 * from JS stops JS until the UI thread answers: about ten of those per progress tick (TV profile,
 * 2026-12-19). `value` here never waits; worklets use `shared`.
 */
function useJsShared<T>(initial: T) {
    const shared = useSharedValue(initial);
    return useMemo(() => {
        let now = shared.value;
        return {
            shared,
            get value(): T { return now; },
            set value(next: T) { now = next; shared.value = next; },
        };
    }, [shared]);
}

// ─── HOOK ─────────────────────────────────────────────────────────────────────

export function usePlayerCore(options: UsePlayerCoreOptions): UsePlayerCoreReturn {
    const { getResumePosition, initialPaused = false } = options;

    /**
     * The screen passes these inline, so they are new objects on every render. Read through
     * a ref rather than closed over, and the handlers below keep one identity for the life
     * of the screen -- which is what lets PlayerControls and the gesture tree memoise at
     * all, since every one of them hangs off this hook's return.
     */
    const optsRef = useRef(options);
    optsRef.current = options;

    // ── REFS ─────────────────────────────────────────────────────────────────

    const videoRef = useRef< GlidePlayerRef | null>(null);

    // Time tracking — refs are source of truth; state drives display only
    const currentTimeRef = useRef<number>(0);
    /** The link's measured speed this play, bytes/s; 0 until known. */
    const downloadBpsRef = useRef<number>(0);

    // Resume position (cleared after first use)
    const resumePosRef = useRef<number | null>(getResumePosition?.() ?? null);
    // "Start over" chosen before load: native already opened at the resume offset.
    const restartOnLoadRef = useRef(false);

    // Buffering debounce
    const bufferingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    /** Buffering as native last said it, kept here until the video has loaded (see handleBuffering). */
    const openBufferingRef = useRef(false);
    const loadedRef = useRef(false);

    // Live preview throttle
    const livePreviewTimerRef = useRef<NodeJS.Timeout | null>(null);
    const lastLivePreviewAtRef = useRef<number>(0);

    // Seek settling
    const seekSettledUntilRef = useRef<number>(0);
    /** The last time the video was moved by anything (the app, the notification, a headset, an audio-track change): its wait is a seek's, not a stall. */
    const lastSeekAtRef = useRef<number>(0);
    const pendingCommittedSeekRef = useRef<number | null>(null);
    const lastPauseIntentAtRef = useRef<number>(0);
    const lastPauseIntentValueRef = useRef<boolean>(initialPaused);

    // Player stopped flag
    const playerStoppedRef = useRef<boolean>(false);

    /** Duration, for the callbacks that must not re-create themselves when it lands. */
    const durationRef = useRef<number>(0);

    // ── STATE ─────────────────────────────────────────────────────────────────

    const [state, setState] = useState<PlayerState>({
        ...initialPlayerState,
        paused: initialPaused,
    });

    // ── SHARED VALUES (Reanimated gesture worklets) ───────────────────────────

    const currentTimeShared = useSharedValue(0);
    const durationShared = useJsShared(0);
    const isScrubbingShared = useJsShared(false);
    const seekableShared = useJsShared(true);

    const isPlayingShared = useJsShared(false);
    const lastSyncTimestamp = useJsShared(0);
    const lastSyncPosition = useJsShared(0);
    const playbackRateShared = useJsShared(options.playbackRate ?? 1.0);

    useEffect(() => {
        const now = Date.now();
        // Re-anchor at the live (extrapolated) playhead, not the last 250 ms tick, or it jumps back.
        lastSyncPosition.value = currentTimeShared.value;
        lastSyncTimestamp.value = now;
        playbackRateShared.value = options.playbackRate ?? 1.0;
    }, [options.playbackRate, playbackRateShared, currentTimeShared, lastSyncPosition,
        lastSyncTimestamp]);

    // ── FRAME CALLBACK ────────────────────────────────────────────────────────

    // Only while the controls are up. Hidden, the seek bar stays mounted to fade, and moving
    // its thumb (a layout prop) every frame kept the main thread re-laying out the screen
    // for the whole film: video on a 1 GB TV stuttered. Progress ticks set the position then.
    const liveClock = options.liveClock ?? true;
    // Live: none. Played at 1x the distance from the live point doesn't change, and native
    // reports it as is (pinned to the end while at live).
    const isLiveShared = useJsShared(false);
    const playingUi = isPlayingShared.shared;
    const scrubbingUi = isScrubbingShared.shared;
    const durationUi = durationShared.shared;
    const liveUi = isLiveShared.shared;
    const syncAtUi = lastSyncTimestamp.shared;
    const syncPosUi = lastSyncPosition.shared;
    const rateUi = playbackRateShared.shared;
    const clock = useFrameCallback(() => {
        if (playingUi.value && !scrubbingUi.value && durationUi.value > 0 && !liveUi.value) {
            const now = Date.now();
            const elapsed = (now - syncAtUi.value) / 1000;
            let predicted = syncPosUi.value + elapsed * rateUi.value;
            if (predicted > durationUi.value) {predicted = durationUi.value;}
            currentTimeShared.value = predicted;
        }
    }, liveClock);
    useEffect(() => { clock.setActive(liveClock); }, [clock, liveClock]);
    const liveClockRef = useRef(liveClock);
    liveClockRef.current = liveClock;

    /**
     * Duration is the only thing progress and seek events put into React state, and both
     * must keep the shared value in step with it. Anything below the threshold is decoder
     * jitter, not a real change.
     */
    const syncDuration = useCallback((durSec: number) => {
        if (Math.abs(durSec - durationShared.value) <= 1.0) {return;}
        durationShared.value = durSec;
        durationRef.current = durSec;
        setState(prev => ({ ...prev, duration: durSec }));
    }, [durationShared]);

    // ═════════════════════════════════════════════════════════════════════════
    // SEEK IMPLEMENTATION
    // ═════════════════════════════════════════════════════════════════════════

    /**
     * applySeekToNative — the single exit point for all seeks to native.
     * Every call reaches native as a seek command; nothing is deduplicated.
     */
    const applySeekToNative = useCallback((timeInSeconds: number, isPreview: boolean = false) => {
        if (!state.isVideoLoaded || !state.duration || state.duration === 0) {
            if (__DEV__) {console.warn('[SEEK] applySeekToNative dropped — no duration yet');}
            return;
        }

        const clamped = Math.max(0, Math.min(state.duration, timeInSeconds));

        const player = videoRef.current;
        if (player) {
            if (isPreview) {
                player.previewSeek(clamped);
            } else {
                player.seek(clamped);
            }
        } else if (__DEV__) {
            console.warn('[SEEK] applySeekToNative — no player instance');
        }
    }, [state.isVideoLoaded, state.duration]);

    /**
     * previewSeek — called continuously while the user drags the seekbar.
     * Updates UI refs immediately; throttles native seeks.
     */
    const previewSeek = useCallback((timeInSeconds: number) => {
        if (!seekableShared.value) {return;}
        const clamped = Math.max(0, Math.min(state.duration || 0, timeInSeconds));

        currentTimeRef.current = clamped;
        currentTimeShared.value = clamped;
        lastSyncPosition.value = clamped;
        lastSyncTimestamp.value = Date.now();

        const now = Date.now();
        const sinceLast = now - lastLivePreviewAtRef.current;

        if (sinceLast >= LIVE_PREVIEW_THROTTLE_MS) {
            applySeekToNative(clamped, true);
            lastLivePreviewAtRef.current = now;
            if (livePreviewTimerRef.current) {
                clearTimeout(livePreviewTimerRef.current);
                livePreviewTimerRef.current = null;
            }
        } else {
            if (livePreviewTimerRef.current) {clearTimeout(livePreviewTimerRef.current);}
            const wait = LIVE_PREVIEW_THROTTLE_MS - sinceLast;
            livePreviewTimerRef.current = setTimeout(() => {
                livePreviewTimerRef.current = null;
                lastLivePreviewAtRef.current = Date.now();
                applySeekToNative(clamped, true);
            }, wait);
        }
    }, [state.duration, currentTimeShared, lastSyncPosition, lastSyncTimestamp, applySeekToNative, seekableShared]);


    /**
     * commitSeek — the single entry point for a finished seek.
     *
     * Returns whether the seek was accepted. Callers that display the requested time must
     * honour a `false`: until the duration is known, `applySeekToNative` drops the seek, so
     * anything already shown is a position the player will never move to. That is the
     * whole of the "HUD shows 00:00 when you skip right after opening a video" report —
     * the jump handlers clamp against `duration`, which is 0 for roughly 430 ms after the
     * source opens, so a skip in that window asks for 0, is dropped, and leaves the HUD
     * announcing a seek to the start that never happened.
     */
    const commitSeek = useCallback((timeInSeconds: number): boolean => {
        if (livePreviewTimerRef.current) {
            clearTimeout(livePreviewTimerRef.current);
            livePreviewTimerRef.current = null;
        }

        const duration = state.duration || 0;
        // Go live is always allowed: a short live window hides the bar, but pausing still falls behind.
        const goLive = isLiveShared.value && timeInSeconds >= duration;
        const unseekable = state.isVideoLoaded && !seekableShared.value && !goLive;
        if (unseekable) {optsRef.current.onSeekRefused?.();}
        if (!state.isVideoLoaded || duration <= 0 || unseekable) {
            // Refusing the seek must still end the gesture. The touch is over either way,
            // and leaving these set latches the scrubber in its active state at the
            // touched position: `isScrubbing` also suppresses playing/paused handling and
            // position updates, so the HUD then reports 0:00 while playback runs on.
            // Only the playhead and the HUD value are withheld, never the gesture's end.
            isScrubbingShared.value = false;
            setState(prev => (prev.isSeeking ? { ...prev, isSeeking: false } : prev));
            if (__DEV__) {console.warn('[SEEK] commitSeek refused — no duration yet');}
            return false;
        }

        const clamped = Math.max(0, Math.min(duration, timeInSeconds));

        currentTimeRef.current = clamped;
        currentTimeShared.value = clamped;
        lastSyncPosition.value = clamped;
        lastSyncTimestamp.value = Date.now();
        lastLivePreviewAtRef.current = Date.now();

        applySeekToNative(clamped);

        pendingCommittedSeekRef.current = clamped;
        seekSettledUntilRef.current = Date.now() + SEEK_SETTLE_WINDOW_MS;
        lastSeekAtRef.current = Date.now();

        playerStoppedRef.current = false;

        setState(prev => ({
            ...prev,
            isSeeking: false,
            // When reviving from stopped/ended state, also clear paused so React
            // doesn't re-send paused=true to native and immediately pause the
            // newly-created player.
            ...(prev.playerStopped
                ? { playerStopped: false, paused: false, isPlaying: true }
                : {}),
        }));

        if (state.playerStopped && __DEV__) {console.log('[SEEK] commitSeek: reviving from stopped state');}

        isScrubbingShared.value = false;
        return true;
    }, [state.duration, state.isVideoLoaded, state.playerStopped, applySeekToNative,
        currentTimeShared, lastSyncPosition, lastSyncTimestamp, isScrubbingShared, seekableShared, isLiveShared]);

    /** setIsSeeking — marks scrub start/end for UI feedback. */
    const setIsSeeking = useCallback((seeking: boolean) => {
        isScrubbingShared.value = seeking;
        setState(prev => ({ ...prev, isSeeking: seeking }));
        if (__DEV__) {console.log('[SEEK] setIsSeeking=' + seeking);}
    }, [isScrubbingShared]);

    /** clearResumePosition — prevents handleLoad from restoring the saved position. */
    const clearResumePosition = useCallback(() => {
        resumePosRef.current = null;
        // Before load commitSeek(0) is refused and native is already at the resume offset.
        if (durationRef.current <= 0) {restartOnLoadRef.current = true;}
        if (__DEV__) {console.log('[SEEK] clearResumePosition');}
    }, []);

    // ═════════════════════════════════════════════════════════════════════════
    // PLAYBACK CONTROLS
    // ═════════════════════════════════════════════════════════════════════════

    const play = useCallback(() => {
        const wasStopped = playerStoppedRef.current;
        const duration = durationRef.current;

        lastPauseIntentValueRef.current = false;
        lastPauseIntentAtRef.current = Date.now();
        playerStoppedRef.current = false;
        // No isPlayingShared here: only native starts the clock (handlePlaying). Started
        // early, it ran from the anchor taken before the pause and threw the playhead
        // forward by the whole pause until Playing pulled it back.

        // Native restarts an ended video on play (GlidePlayerView.setPaused); match it here.
        // The near-end check is the secondary guard, for an end event that never arrived.
        if (wasStopped || (duration > 0 && Math.abs(currentTimeRef.current - duration) < 1.0)) {
            currentTimeRef.current = 0;
            currentTimeShared.value = 0;
            lastSyncPosition.value = 0;
            lastSyncTimestamp.value = Date.now();
        }

        setState(prev => ({
            ...prev,
            paused: false,
            isPlaying: true,
            playerStopped: false,
        }));
    }, [currentTimeShared, lastSyncPosition, lastSyncTimestamp]);

    const pause = useCallback(() => {
        if (__DEV__) {console.log('[CONTROL] pause() | currentTime=' + currentTimeRef.current.toFixed(2));}
        lastPauseIntentValueRef.current = true;
        lastPauseIntentAtRef.current = Date.now();

        isPlayingShared.value = false;

        // Buffering stays as the player says: it keeps loading while paused and won't say so again on Play.
        setState(prev => ({ ...prev, paused: true, isPlaying: false }));

        optsRef.current.onProgressSave?.();
    }, [isPlayingShared]);

    const stop = useCallback(() => {
        if (__DEV__) {console.log('[CONTROL] stop()');}
        lastPauseIntentValueRef.current = true;
        lastPauseIntentAtRef.current = Date.now();

        videoRef.current?.stopPlayer?.();
        isPlayingShared.value = false;

        setState(prev => ({
            ...prev,
            paused: true,
            isPlaying: false,
            isBuffering: false,
            playerStopped: true,
        }));
    }, [isPlayingShared]);

    const togglePlayPause = useCallback(() => {
        if (__DEV__) {console.log('[CONTROL] togglePlayPause | paused=' + state.paused);}
        if (state.paused) {play();} else {pause();}
    }, [state.paused, play, pause]);

    // ═════════════════════════════════════════════════════════════════════════
    // PLAYER EVENT HANDLERS
    // ═════════════════════════════════════════════════════════════════════════

    const handleLoad = useCallback((data: PlayerLoadData) => {
        const durationSec = (data.duration ?? 0) / 1000;

        if (durationSec <= 1 && !data.isLive) {
            if (__DEV__) {console.log('[LOAD] ignored — junk duration=' + durationSec + 's');}
            return;
        }

        if (__DEV__) {console.log('[LOAD] duration=' + durationSec.toFixed(2) + 's'
            + ' audioTracks=' + (data.audioTracks?.length ?? 0));}

        playerStoppedRef.current = false;
        loadedRef.current = true;
        setState(prev => ({
            ...prev,
            duration: durationSec,
            isVideoLoaded: true,
            isBuffering: openBufferingRef.current,
            playerStopped: false,
            errorText: null,
            isLive: !!data.isLive,
            seekable: data.seekable !== false,
        }));

        durationShared.value = durationSec;
        durationRef.current = durationSec;
        seekableShared.value = data.seekable !== false;
        isLiveShared.value = !!data.isLive;
        // Live opens at the live point, not at 0.
        if (data.isLive) {
            currentTimeShared.value = durationSec;
            currentTimeRef.current = durationSec;
        }

        const { onAudioTracksLoaded, onSubtitleTracksLoaded } = optsRef.current;

        if (data.audioTracks && data.audioTracks.length > 0 && onAudioTracksLoaded) {
            const tracks = data.audioTracks
                .filter(t => t.id !== -1)
                // language too: without it every carried track looked untagged and matched by position.
                // formatId: auto sync names the heard track to native by it, since id is the player's order.
                // The rest (channels, codec, label, isDefault) feed the info line's "5.1" and the Audio rows.
                .map(t => ({ ...t, name: t.name || `Track ${t.id}`, isSelected: Boolean(t.isSelected) }));
            if (__DEV__) {console.log('[LOAD] audioTracks:', tracks.map(t => `${t.name}${t.isSelected ? ' (selected)' : ''}`).join(', '));}
            onAudioTracksLoaded(tracks);
        }

        if (data.subtitleTracks && data.subtitleTracks.length > 0 && onSubtitleTracksLoaded) {
            onSubtitleTracksLoaded(data.subtitleTracks);
        }

        const resumeTime = resumePosRef.current;
        if (resumeTime !== null) {
            resumePosRef.current = null;
        }
        if (restartOnLoadRef.current) {
            restartOnLoadRef.current = false;
            videoRef.current?.seek(0);
            currentTimeRef.current = 0;
            currentTimeShared.value = 0;
            lastSyncPosition.value = 0;
            lastSyncTimestamp.value = Date.now();
            return;
        }
        const validResumeTime = getResumablePosition(resumeTime, durationSec);
        if (validResumeTime !== null) {
            // No seek. The player was told to open the demuxer at this offset via the source's
            // startTime, so by the time onLoad fires playback is already there. All that
            // is left is to align the UI's position refs with it.
            //
            // Previously seeking 100 ms after onLoad caused the request to drop during
            // player startup ramp, restarting playback from zero.
            if (__DEV__) {console.log('[LOAD] resume position=' + validResumeTime.toFixed(2) + 's (opened at offset)');}

            currentTimeRef.current = validResumeTime;
            currentTimeShared.value = validResumeTime;
            lastSyncPosition.value = validResumeTime;
            lastSyncTimestamp.value = Date.now();
        }
    }, [durationShared, seekableShared, currentTimeShared, lastSyncPosition, lastSyncTimestamp, isLiveShared]);

    /**
     * handleProgress — Player position update during playback.
     */
    const handleProgress = useCallback((data: PlayerProgressData) => {
        // Native's stop tick (pause, buffering, error). First, so no early return below can
        // leave the clock running while the player is not.
        if (data.isPlaying === false) {isPlayingShared.value = false;}
        if (data.downloadBps) {downloadBpsRef.current = data.downloadBps;}
        if (isScrubbingShared.value) {return;}
        if (playerStoppedRef.current) {return;}

        const timeSec = (data.currentTime ?? 0) / 1000;
        const durSec = (data.duration ?? 0) / 1000;

        // Live can stop mid-play: an ended playlist plays out as a normal video.
        if (data.isLive !== undefined && data.isLive !== isLiveShared.value) {
            isLiveShared.value = data.isLive;
            setState(prev => ({ ...prev, isLive: !!data.isLive }));
        }
        if (data.seekable !== undefined && data.seekable !== seekableShared.value) {
            seekableShared.value = data.seekable;
            setState(prev => ({ ...prev, seekable: !!data.seekable }));
        }

        if (durSec <= 1) {return;}

        currentTimeRef.current = timeSec;

        const now = Date.now();

        const pendingCommittedSeek = pendingCommittedSeekRef.current;
        if (pendingCommittedSeek !== null) {
            const delta = Math.abs(timeSec - pendingCommittedSeek);
            if (delta <= SEEK_CONFIRM_EPSILON_SEC) {
                pendingCommittedSeekRef.current = null;
            } else if (now < seekSettledUntilRef.current) {
                return;
            } else {
                pendingCommittedSeekRef.current = null;
            }
        } else if (now < seekSettledUntilRef.current) {
            return;
        }

        const elapsed = (now - lastSyncTimestamp.value) / 1000;
        const predicted = lastSyncPosition.value + elapsed * playbackRateShared.value;
        const drift = Math.abs(timeSec - predicted);

        // Live has no clock to predict with (see isLiveShared): every tick is the place as is.
        if (drift > 1.0 || !isPlayingShared.value || !liveClockRef.current || isLiveShared.value) {
            lastSyncPosition.value = timeSec;
            lastSyncTimestamp.value = now;
            // A stopped clock shows the reported position as is.
            if (drift > 2.0 || !isPlayingShared.value || !liveClockRef.current || isLiveShared.value) {currentTimeShared.value = timeSec;}
        }

        if (data.isPlaying !== false && !state.paused && !isPlayingShared.value) {
            if (__DEV__) {console.log('[PROGRESS] waking up isPlayingShared');}
            isPlayingShared.value = true;
            lastSyncTimestamp.value = now;
            lastSyncPosition.value = timeSec;
        }

        // Position is already in currentTimeRef and currentTimeShared above, so a progress
        // tick renders nothing. Only a genuine duration change reaches React state.
        syncDuration(durSec);
    }, [currentTimeShared, syncDuration, isScrubbingShared, lastSyncPosition, lastSyncTimestamp,
        isPlayingShared, state.paused, playbackRateShared, isLiveShared, seekableShared]);

    /**
     * handleEnd — video reached end.
     */

    const handleEnd = useCallback(() => {
        // Repeat never gets here: native loops (REPEAT_MODE_ONE) and never reports the end.
        const { sleepTimer = null } = optsRef.current;
        if (__DEV__) {console.log('[END] video ended | sleepTimer=' + sleepTimer);}

        if (sleepTimer === -1) {
            if (__DEV__) {console.log('[END] sleep timer triggered');}
            optsRef.current.onSleepTimerEnd?.();
        }

        const endTime = durationRef.current;
        playerStoppedRef.current = true;
        isPlayingShared.value = false;
        currentTimeShared.value = endTime;
        currentTimeRef.current = endTime;

        setState(prev => ({
            ...prev,
            paused: true,
            isPlaying: false,
            isBuffering: false,
            playerStopped: true,
        }));

        optsRef.current.onProgressSave?.();
        if (__DEV__) {console.log('[END] playerStopped=true');}
    }, [currentTimeShared, isPlayingShared]);

    /**
     * handleError — Player error.
     */
    const handleError = useCallback((e: any) => {
        const msg = e?.error || e?.message || 'Playback error';
        if (__DEV__) {console.error('[ERROR] Player error:', e);}
        isPlayingShared.value = false;
        // A fatal error leaves the native player idle. Mirror that as paused, so the next
        // play is a real paused -> playing change: GlidePlayerView.setPaused(false) prepares
        // an idle player again from where it stopped. Left "playing", play changed nothing
        // and the video stayed dead.
        setState(prev => ({ ...prev, errorText: String(msg), isBuffering: false, paused: true, isPlaying: false }));
    }, [isPlayingShared]);

    const clearError = useCallback(() => {
        setState(prev => (prev.errorText ? { ...prev, errorText: null } : prev));
    }, []);

    /**
     * handleBuffering — debounced buffering state.
     */
    const handleBuffering = useCallback((event: PlayerBufferingEvent | any) => {
        const isBuffering = typeof event === 'boolean'
            ? event
            : (typeof event?.isBuffering === 'boolean'
                ? event.isBuffering
                : ((typeof event?.bufferRate === 'number') ? event.bufferRate < 100 : false));

        openBufferingRef.current = isBuffering;
        // Opening is one long wait the screen already shows by `isVideoLoaded`: saying "buffering" as
        // well redrew the whole player for nothing (~300 ms on a TV). handleLoad takes it from the ref.
        if (!loadedRef.current) {return;}

        if (bufferingTimeoutRef.current) {clearTimeout(bufferingTimeoutRef.current);}

        // Every live seek while scrubbing reports buffering then ready; a new state object for
        // an unchanged flag re-rendered the whole player at the preview-seek rate.
        if (isBuffering) {
            setState(prev => (prev.isBuffering ? prev : { ...prev, isBuffering: true }));
        } else {
            bufferingTimeoutRef.current = setTimeout(() => {
                setState(prev => (prev.isBuffering ? { ...prev, isBuffering: false } : prev));
            }, PLAYER_CONSTANTS.BUFFERING_TIMEOUT_MS);
        }
    }, []);

    const handlePlaying = useCallback(() => {
        if (isScrubbingShared.value) {
            if (__DEV__) {console.log('[PLAYING] handlePlaying skipped — scrubbing');}
            return;
        }

        const now = Date.now();
        if (lastPauseIntentValueRef.current && (now - lastPauseIntentAtRef.current) < PLAY_PAUSE_INTENT_GUARD_MS) {
            return;
        }

        playerStoppedRef.current = false;
        isPlayingShared.value = true;
        lastSyncTimestamp.value = now;
        lastSyncPosition.value = currentTimeRef.current;

        setState(prev => {
            if (prev.isPlaying && !prev.paused) {return prev;} // already correct
            return {
                ...prev,
                isPlaying: true,
                paused: false,
                isBuffering: false,
                playerStopped: false,
            };
        });
    }, [isPlayingShared, lastSyncTimestamp, lastSyncPosition, isScrubbingShared]);

    const handlePaused = useCallback(() => {
        if (isScrubbingShared.value) {
            if (__DEV__) {console.log('[PLAYING] handlePaused skipped — scrubbing');}
            return;
        }

        const now = Date.now();
        if (!lastPauseIntentValueRef.current && (now - lastPauseIntentAtRef.current) < PLAY_PAUSE_INTENT_GUARD_MS) {
            return;
        }

        isPlayingShared.value = false;

        setState(prev => {
            if (!prev.isPlaying && prev.paused) {return prev;} // already correct
            return { ...prev, isPlaying: false, paused: true };
        });

        optsRef.current.onProgressSave?.();
    }, [isPlayingShared, isScrubbingShared]);

    /**
     * handleStopped — Player native Stopped event.
     */
    const handleStopped = useCallback(() => {
        if (__DEV__) {console.log('[PLAYING] handleStopped');}
        lastPauseIntentValueRef.current = true;
        lastPauseIntentAtRef.current = Date.now();

        playerStoppedRef.current = true;
        isPlayingShared.value = false;

        setState(prev => ({
            ...prev,
            paused: true,
            isPlaying: false,
            isBuffering: false,
            playerStopped: true,
        }));
    }, [isPlayingShared]);

    /**
     * handleSeek — Player native seek position change (e.g. from notification controls).
     */
    const handleSeek = useCallback((data: PlayerSeekEvent) => {
        if (isScrubbingShared.value) {return;}

        const timeSec = (data.currentTime ?? 0) / 1000;
        const durSec = (data.duration ?? 0) / 1000;

        if (durSec <= 1) {return;}

        const now = Date.now();
        lastSeekAtRef.current = now;
        const pendingCommittedSeek = pendingCommittedSeekRef.current;
        if (pendingCommittedSeek !== null) {
            const delta = Math.abs(timeSec - pendingCommittedSeek);
            if (delta <= SEEK_CONFIRM_EPSILON_SEC) {
                pendingCommittedSeekRef.current = null;
            } else if (now < seekSettledUntilRef.current) {
                return;
            } else {
                pendingCommittedSeekRef.current = null;
            }
        }

        currentTimeRef.current = timeSec;
        currentTimeShared.value = timeSec;
        lastSyncPosition.value = timeSec;
        lastSyncTimestamp.value = now;

        syncDuration(durSec);
    }, [currentTimeShared, syncDuration, lastSyncPosition, lastSyncTimestamp, isScrubbingShared]);

    // ── CLEANUP ───────────────────────────────────────────────────────────────

    useEffect(() => {
        return () => {
            if (bufferingTimeoutRef.current) {clearTimeout(bufferingTimeoutRef.current);}
            if (livePreviewTimerRef.current) {clearTimeout(livePreviewTimerRef.current);}
        };
    }, []);

    // ── RETURN ────────────────────────────────────────────────────────────────

    return useMemo(() => ({
        videoRef,
        currentTimeRef,
        downloadBpsRef,
        seekSettledUntilRef,
        lastSeekAtRef,
        state,
        currentTimeShared,
        durationShared: durationShared.shared,
        isScrubbingShared: isScrubbingShared.shared,
        seekableShared: seekableShared.shared,
        play,
        pause,
        stop,
        togglePlayPause,
        previewSeek,
        commitSeek,
        setIsSeeking,
        clearResumePosition,
        /** Non-null until onLoad: the saved position the player opens at hasn't landed yet. */
        resumePosRef,
        handleLoad,
        handleProgress,
        handleEnd,
        handleError,
        clearError,
        handleBuffering,
        handlePlaying,
        handlePaused,
        handleStopped,
        handleSeek,
    }), [
        videoRef, currentTimeRef, state,
        currentTimeShared, durationShared, isScrubbingShared, seekableShared,
        play, pause, stop, togglePlayPause,
        previewSeek, commitSeek, setIsSeeking, clearResumePosition,
        handleLoad, handleProgress, handleEnd, handleError, clearError,
        handleBuffering, handlePlaying, handlePaused, handleStopped, handleSeek,
    ]);
}

/**
 * Video Player Hook Types
 * Shared types for all video player hooks
 */

import type { GlidePlayerRef, PlayerResizeMode } from '@/components/VideoPlayer/GlidePlayer';
import { SharedValue } from 'react-native-reanimated';
import { SubtitleCue, VideoBookmark } from '@/types';
import { IS_TV } from '@/utils/tv';
import type { SubtitleTrack } from '@/utils/SubtitleExtractor';
import type { StreamCue } from '@/utils/mergeStreamCues';

// ============================================================================
// CONSTANTS
// ============================================================================

export const PLAYER_CONSTANTS = {
    BUFFER_EPS: 0.25,
    HUD_HIDE_MS: 800,
    RIPPLE_DURATION_MS: 800,
    SPEED_HUD_HIDE_MS: 1500,
    // TV: eyes go from the screen to the remote and back between presses; 3 s hid them mid-way.
    CONTROLS_AUTO_HIDE_MS: IS_TV ? 8000 : 3000,
    BUFFERING_TIMEOUT_MS: 300,
    // The resume position, not a recording of where you are. Every tick rewrites the
    // whole history file, and exit, pause and backgrounding all save anyway, so the only
    // thing this interval protects against is the process being killed outright.
    PROGRESS_SAVE_INTERVAL_MS: 20000,
    RESUME_DELAY_MS: 100,
    // Gesture thresholds
    SEEK_SENSITIVITY: 0.10,
    BRIGHTNESS_SENSITIVITY: 0.008, // Increased from 0.004
    VOLUME_SENSITIVITY: 0.008,     // Increased from 0.004
    SPEED_SENSITIVITY: 0.010,
    ZOOM_MIN: 1,
    ZOOM_MAX: 3,
    /** Top/bottom strips left to the notification shade and home gesture. */
    SYSTEM_EDGE_DP: 48,
} as const;

// ============================================================================
// PLAYER EVENT DATA TYPES
// ============================================================================

export interface PlayerLoadData {
    duration: number;
    /** Wall clock (ms) when native sent it: how late JS heard (the loading screen's lag). */
    sentAt?: number;
    /** A live stream: duration is 0 here; progress then reports up to its live point (0 if none). */
    isLive?: boolean;
    /** False for a file without an index (a Matroska file without Cues): it only plays through. */
    seekable?: boolean;
    videoSize?: { height: number; width: number };
    /** HDR picture (PQ or HLG). */
    hdr?: boolean;
    audioTracks?: Array<NativeAudioTrack>;
    textTracks?: Array<{ id: number; name: string }>;
    subtitleTracks?: Array<{ id: number; name: string; language?: string; isDefault?: boolean }>;
    /** The container's chapters, by start; start in ms, title may be empty. */
    chapters?: Array<{ title: string; start: number }>;
}

export interface PlayerProgressData {
    isPlaying?: boolean;
    currentTime: number;
    duration: number;
    position: number;
    remainingTime?: number;
    /** How fast the link delivered while read, bytes/s (after 2 s of reading); network links only. */
    downloadBps?: number;
    /** Live now (false once an ended playlist plays out as a normal video). */
    isLive?: boolean;
    /** Live: at the live point (native snaps the place to it within about a segment). */
    atLive?: boolean;
    /** Can change on live: the window grows past 30 s, or the playlist ends. */
    seekable?: boolean;
}

export interface PlayerBufferingEvent {
    isBuffering?: boolean;
    bufferRate?: number;
}

export interface PlayerSeekEvent {
    currentTime: number;
    duration: number;
    position: number;
}

// ============================================================================
// TRACK TYPES
// ============================================================================

export interface NativeAudioTrack {
    id: number;
    name: string;
    /** The container's language code, as Media3 normalises it. Absent when untagged. */
    language?: string;
    isSelected?: boolean;
    /** The container's own id for the track (Media3 Format.id): [id] is the player's order, not the file's. */
    formatId?: string;
    /** Speaker channels: 6 is 5.1. */
    channels?: number;
    /** The sample MIME type: audio/ac3, audio/mp4a-latm… */
    codec?: string;
    /** The container's track title ("Director commentary"). */
    label?: string;
    /** The file marks it as the default track. */
    isDefault?: boolean;
}

/**
 * A track choice taken to the next episode. Track ids and indexes are per file, so it is
 * carried as what identifies "the same track" in another file of the series.
 */
export interface CarriedTrack {
    language?: string;
    title?: string;
    /** Position in the track list; used only when the tracks carry no language. */
    ordinal: number;
}

const knownLanguage = (language?: string) => {
    const l = language?.trim().toLowerCase();
    return l && l !== 'und' ? l : undefined;
};

/**
 * Position of `want`'s equivalent in `tracks`, or -1: the same language (preferring the same
 * title among several, e.g. English vs English SDH), or the same position when untagged.
 */
export function matchCarriedTrack(
    tracks: { language?: string; title?: string }[],
    want: CarriedTrack,
): number {
    const language = knownLanguage(want.language);
    if (!language) {
        // A position only means something among untagged tracks too (episodes of one rip). Into
        // a tagged file it picked whatever sat there: Anora's first track is a commentary.
        const untagged = tracks.every(t => !knownLanguage(t.language));
        return untagged && want.ordinal < tracks.length ? want.ordinal : -1;
    }
    const same = tracks.flatMap((t, i) => (knownLanguage(t.language) === language ? [i] : []));
    return same.find(i => tracks[i].title === want.title) ?? same[0] ?? -1;
}

export function carriedAudio(tracks: NativeAudioTrack[], selectedId?: number): CarriedTrack | undefined {
    const ordinal = tracks.findIndex(t => t.id === selectedId);
    return ordinal < 0 ? undefined : { language: tracks[ordinal].language, title: tracks[ordinal].name, ordinal };
}

export type SavedAudioTrack = Pick<NativeAudioTrack, 'id' | 'formatId' | 'language'>;

/**
 * History's audio choice in this run's list. The id is the player's order, which follows the
 * decoders (FFmpeg or passthrough), so the file's own track id goes first, then the language.
 */
export function resolveSavedAudio(tracks: NativeAudioTrack[], saved: SavedAudioTrack): number | undefined {
    const language = knownLanguage(saved.language);
    const sameLanguage = language ? tracks.filter(t => knownLanguage(t.language) === language) : [];
    return (
        (saved.formatId ? tracks.find(t => t.formatId === saved.formatId) : undefined)
        ?? sameLanguage.find(t => t.id === saved.id) ?? sameLanguage[0]
        ?? tracks.find(t => t.id === saved.id)
    )?.id;
}

/** null when subtitles are off; undefined for a choice that cannot carry (an external file). */
export function carriedSubtitle(
    tracks: SubtitleTrack[],
    selectedIndex: number | null,
): CarriedTrack | null | undefined {
    if (selectedIndex === null) {return null;}
    const ordinal = tracks.findIndex(t => t.index === selectedIndex);
    return ordinal < 0 ? undefined : { language: tracks[ordinal].language, title: tracks[ordinal].title, ordinal };
}

export interface ExternalSubtitle {
    name: string;
    cues: SubtitleCue[];
    isSDH: boolean;
    /**
     * `beside`: a file next to the video ("Film.srt"), found when the player opens. `opener`: sent
     * with it by another app. `addon`: from an addon; listed in the Addons tab, not Files.
     */
    source: 'file' | 'api' | 'beside' | 'opener' | 'addon';
}

// ============================================================================
// HUD STATE TYPES
// ============================================================================

interface SeekHUDState {
    show: boolean;
    time: number;
    startTime: number;  // Time when seek started (for difference calculation)
    direction: 'forward' | 'backward' | null;
    side: 'left' | 'right' | null;  // For double-tap opposite-side positioning
}

interface BrightnessHUDState {
    show: boolean;
    value: number;
}

interface VolumeHUDState {
    show: boolean;
    value: number;
}

interface SpeedHUDState {
    show: boolean;
    rate: number;
}

interface ZoomHUDState {
    scale: number;
}

interface ResizeModeHUDState {
    show: boolean;
    mode: string;
}

interface RippleHUDState {
    show: boolean;
    side: 'left' | 'right';
    /** Accumulated double-tap seek, shown as "20s". */
    seconds: number;
    /** Where the latest tap of the run landed (window coordinates), for the touch pulse. */
    x: number;
    y: number;
    /** Latest tap time: changes on every tap, retriggering the pulse. */
    at: number;
}

export interface HUDState {
    seek: SeekHUDState;
    brightness: BrightnessHUDState;
    volume: VolumeHUDState;
    speed: SpeedHUDState;
    resize: ResizeModeHUDState;
    zoom: ZoomHUDState;
    ripple: RippleHUDState;
}

// HUD Action types for useReducer
export type HUDAction =
    | { type: 'SHOW_SEEK'; time: number; startTime: number; direction: 'forward' | 'backward' | null; side: 'left' | 'right' | null }
    | { type: 'HIDE_SEEK' }
    | { type: 'SHOW_BRIGHTNESS'; value: number }
    | { type: 'HIDE_BRIGHTNESS' }
    | { type: 'SHOW_VOLUME'; value: number }
    | { type: 'HIDE_VOLUME' }
    | { type: 'SHOW_SPEED'; rate: number }
    | { type: 'HIDE_SPEED' }
    | { type: 'SHOW_RESIZE'; mode: string }
    | { type: 'HIDE_RESIZE' }
    | { type: 'UPDATE_ZOOM'; scale: number }
    | { type: 'SHOW_RIPPLE'; side: 'left' | 'right'; seconds: number; x: number; y: number; at: number }
    | { type: 'HIDE_RIPPLE' }
    | { type: 'RESET_ALL' }
    | { type: 'RESET_SPEED' };

// ============================================================================
// UI STATE TYPES
// ============================================================================

/** Panel types that can be opened (only one at a time) */
export type PanelType =
    | 'quickSettings'
    | 'bookmarkPanel'
    | 'chapterPanel'
    | 'playlist'
    | 'audioSelector'
    | 'subtitleSelector';

export interface UIState {
    controlsVisible: boolean;
    locked: boolean;
    lockIconVisible: boolean;
    // Panel states - only one should be true at a time
    quickSettingsOpen: boolean;
    bookmarkPanelOpen: boolean;
    chapterPanelOpen: boolean;
    playlistOpen: boolean;
    audioSelectorOpen: boolean;
    subtitleSelectorOpen: boolean;
}

// ============================================================================
// PLAYER CORE STATE TYPES
// ============================================================================

/**
 * Deliberately holds no current time. Playback position advances continuously, so
 * keeping it here re-rendered every consumer of this state twice a second during idle
 * playback. Position lives in `currentTimeShared` for anything animated and
 * `currentTimeRef` for anything that samples it during an event.
 */
export interface PlayerState {
    paused: boolean;
    duration: number;
    isVideoLoaded: boolean;
    isPlaying: boolean;
    isBuffering: boolean;
    isSeeking: boolean;
    playerStopped: boolean;
    errorText: string | null;
    /** A live stream: duration is its live point (native caps the position there), not a length. */
    isLive: boolean;
    /** False for a file without an index, and for live with too little (or no) window to go back in. */
    seekable: boolean;
}

export interface PlayerSettings {
    muted: boolean;
    repeat: boolean;
    sleepTimer: number | null; // null = off, -1 = end of video, number = minutes
    /** Epoch ms a minutes timer fires at; carried to the next video so it keeps counting. */
    sleepTimerEndsAt: number | null;
    resizeMode: PlayerResizeMode;
    skipDuration: 5 | 10 | 30; // seconds for skip forward/backward
    backgroundPlayEnabled: boolean; // Continue audio when app is backgrounded
    videoEnhancement: boolean;
    /** 0..1.5; 1 is the tuned look. Applies live, unlike the toggle. */
    videoEnhancementStrength: number;

    // Equalizer
    equalizerEnabled: boolean;
    equalizerPreset: string;
    customEqualizerBands: number[]; // 10 bands
    /** Quieter action, clearer voices (docs/volume-leveler.md). */
    volumeLeveler: boolean;

    // Synchronization
    audioDelay: number;
    subtitleDelay: number;
    /** Frame-rate retiming from auto sync: a cue at c is shown at c * ratio + delay. 1 = none. */
    subtitleRatio: number;

    // Subtitle Appearance
    subtitleFontSize: number;
    subtitleColor: string;
    subtitleFontWeight: number; // 400-900
    subtitleOutlineWidth: number; // 0-6
    subtitleBackgroundColor: string;
    subtitleBackgroundOpacity: number;
    subtitleEdgeStyle: 'none' | 'outline' | 'dropShadow';
}

/**
 * What Next / Previous / autoplay / a playlist pick hand the next video's screen, which
 * `navigation.replace` mounts fresh. Audio and subtitle delay stay per-video (history).
 */
export interface PlayerCarry {
    settings: PlayerSettings;
    playbackRate: number;
    nightMode: boolean;
    hapticsEnabled: boolean;
    orientationLocked: boolean;
    /** Autoplay into the next episode keeps a locked screen locked. */
    screenLocked: boolean;
    /** 0-1, in per-video brightness mode. Absent when the player never set one. */
    brightness?: number;
    /** 0-200; only the part above 100 (the player's boost) is carried. */
    volume?: number;
    audioTrack?: CarriedTrack;
    /** null: subtitles were off. Absent: no opinion (an external file is per video). */
    subtitleTrack?: CarriedTrack | null;
}

// ============================================================================
// HOOK RETURN TYPES
// ============================================================================

export interface UsePlayerCoreReturn {
    // Refs - allowing null for useRef initialization
    videoRef: React.RefObject< GlidePlayerRef | null>;
    currentTimeRef: React.MutableRefObject<number>;
    /** The link's measured speed this play, bytes/s; 0 until known. */
    downloadBpsRef: React.MutableRefObject<number>;
    /** Until when a committed seek is still landing (ms since epoch): buffering then is the seek's. */
    seekSettledUntilRef: React.MutableRefObject<number>;
    lastSeekAtRef: React.MutableRefObject<number>;

    // State
    state: PlayerState;

    // Shared values for gestures
    currentTimeShared: SharedValue<number>;
    durationShared: SharedValue<number>;
    isScrubbingShared: SharedValue<boolean>;
    /** False once a file without an index loads: every seek is refused. */
    seekableShared: SharedValue<boolean>;

    // Actions
    play: () => void;
    pause: () => void;
    stop: () => void;
    togglePlayPause: () => void;
    previewSeek: (timeInSeconds: number) => void;
    /** Returns false when there is no duration yet and the seek was dropped. */
    commitSeek: (timeInSeconds: number) => boolean;
    setIsSeeking: (seeking: boolean) => void;
    clearResumePosition: () => void;
    /** Non-null until onLoad: the saved position the player opens at has not landed yet. */
    resumePosRef: React.MutableRefObject<number | null>;

    // Player event handlers
    handleLoad: (data: PlayerLoadData) => void;
    handleProgress: (data: PlayerProgressData) => void;
    handleEnd: () => void;
    handleError: (e: any) => void;
    clearError: () => void;
    handleBuffering: (event: PlayerBufferingEvent | any) => void;
    handlePlaying: () => void;
    handlePaused: () => void;
    handleStopped: () => void;
    handleSeek: (data: PlayerSeekEvent) => void;



    // Display helpers
}

export interface UsePlayerUIReturn {
    state: UIState;
    isLockedShared: SharedValue<boolean>;

    // Actions
    toggleControls: () => void;
    showControls: () => void;
    hideControls: () => void;
    scheduleAutoHide: () => void;
    lock: () => void;
    unlock: () => void;
    showLockIconTemporarily: () => void;
    /** Paused or scrubbing: controls stay up until this clears. */
    setAutoHideBlocked: (blocked: boolean) => void;
    /** TalkBack is on: controls never auto-hide. */
    screenReaderEnabled: boolean;

    // Panel actions
    openPanel: (panel: PanelType) => void;
    closePanel: (panel: PanelType) => void;
    closeAllPanels: () => void;
    /** When the controls last went away; TV Back ignores a press just after. */
    controlsHiddenAtRef: React.MutableRefObject<number>;
}

export interface UsePlayerHUDReturn {
    state: HUDState;

    // Actions
    showSeekHUD: (time: number, direction?: 'forward' | 'backward' | null, side?: 'left' | 'right' | null, isGestureActive?: boolean) => void;
    hideSeekHUD: () => void;
    setSeekStartTime: (time: number, forceNewStart?: boolean) => void;
    showBrightnessHUD: (value: number, isGestureActive?: boolean) => void;
    hideBrightnessHUD: () => void;
    showVolumeHUD: (value: number, isGestureActive?: boolean) => void;
    hideVolumeHUD: () => void;
    showSpeedHUD: (rate: number, isGestureActive?: boolean) => void;
    hideSpeedHUD: () => void;
    showResizeHUD: (mode: string) => void;
    hideResizeHUD: () => void;
    resetSpeed: () => void;
    updateZoom: (scale: number) => void;
    resetAll: () => void;
    showRipple: (side: 'left' | 'right', seconds: number, x: number, y: number) => void;
    hideRipple: () => void;
}

export interface UsePlayerTracksReturn {
    // Audio
    audioTracks: NativeAudioTrack[];
    selectedAudioTrackId: number | undefined;
    /** The selection as history saves it. */
    savedAudioTrack: SavedAudioTrack | undefined;
    selectAudioTrack: (trackId: number | null) => void;

    // Subtitles
    subtitleTracks: SubtitleTrack[];
    /** Embedded-track discovery has finished, found or not. Until then an empty list means "not yet". */
    subtitleTracksReady: boolean;
    selectedSubtitleTrackIndex: number | null;
    subtitleCues: SubtitleCue[];
    subtitleCuesLoading: boolean;
    /** Ordinal among subtitle streams for the native player; -1 disables text output. */
    nativeTextTrackOrdinal: number;
    selectSubtitleTrack: (trackIndex: number | null) => void;

    // External subtitles
    externalSubtitles: ExternalSubtitle[];
    currentExternalName: string | null;
    loadExternalCues: (cues: SubtitleCue[], name: string, isSDH: boolean, source?: ExternalSubtitle['source']) => void;
    /** A stream's built-in dialogue subtitle to sync others against (auto sync); null when none is loaded enough. */
    getReferenceCues: () => SubtitleCue[] | null;

    // Haptic cues
    hapticCues: SubtitleCue[];

    // Selectors for TrackSelector component
    audioTracksForSelector: any[];
    subtitleTracksForSelector: any[];

    // Native Text Track ID

    // Actions
    /** Tracks the native player found at load, handed back by the screen. */
    setAudioTracksFromNative: (tracks: NativeAudioTrack[]) => void;
    setSubtitleTracksFromPlayer: (tracks: SubtitleTrack[]) => void;
    /** A batch of a stream's built-in text subtitle cues from the player (one event a second at most). */
    addStreamCues: (cues: Array<StreamCue & { track: number }>) => void;
}

export interface UsePlayerBookmarksReturn {
    bookmarks: VideoBookmark[];

    // Actions
    addBookmark: () => void;
    deleteBookmark: (bookmarkId: string) => void;
    jumpToBookmark: (timestamp: number) => void;
    /** Plain snackbar. */
    showToastWithMessage: (message: string) => void;
}

export interface UsePlayerSettingsReturn {
    settings: PlayerSettings;

    // Actions
    toggleMute: () => void;
    toggleRepeat: () => void;
    setResizeMode: (mode: PlayerResizeMode) => void;
    setSleepTimer: (minutes: number | null) => void;
    toggleBackgroundPlay: () => void;
    toggleVideoEnhancement: () => void;
    setVideoEnhancementStrength: (strength: number) => void;

    // Equalizer Actions
    toggleEqualizer: () => void;
    setEqualizerPreset: (presetId: string) => void;
    setCustomEqualizerBands: (bands: number[]) => void;
    setSingleBand: (index: number, value: number) => void;
    toggleVolumeLeveler: () => void;

    // Synchronization Actions
    setAudioDelay: (delay: number) => void;
    setSubtitleDelay: (delay: number) => void;
    setSubtitleRatio: (ratio: number) => void;

    // Computed for Player
    audioEqualizer: number[] | undefined;
}

// ============================================================================
// HELPER FUNCTIONS (moved outside component for optimization)
// ============================================================================

/** Seconds either side of a bookmark that count as "at" it. */
export const BOOKMARK_ACTIVE_WINDOW_SECONDS = 2;

/**
 * Nearest bookmark within the active window, or null. Runs as a worklet on the UI
 * thread, so it must stay free of closures over anything but its arguments.
 */
export function findActiveBookmarkId(
    timeline: Array<{ id: string; timestamp: number }>,
    time: number
): string | null {
    'worklet';
    let bestId: string | null = null;
    let bestDistance = BOOKMARK_ACTIVE_WINDOW_SECONDS;
    for (let i = 0; i < timeline.length; i++) {
        const distance = Math.abs(time - timeline[i].timestamp);
        if (distance < bestDistance) {
            bestDistance = distance;
            bestId = timeline[i].id;
        }
    }
    return bestId;
}

/** Seconds to M:SS ("0:27"), or H:MM:SS from an hour up. */
export const formatTime = (seconds: number): string => {
    if (!isFinite(seconds) || seconds < 0) { return '0:00'; }
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    const mm = hrs > 0 && mins < 10 ? `0${mins}` : `${mins}`;
    const ss = secs < 10 ? `0${secs}` : `${secs}`;
    return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
};

/**
 * Calls `fn` at most once per `ms`: the first call at once, then the latest of the calls
 * made during the wait when it ends. `flush` runs a waiting call now.
 */
export const throttle = <A extends unknown[]>(fn: (...args: A) => void, ms: number) => {
    let last = -Infinity;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pending: A | null = null;
    const run = (args: A) => {
        last = Date.now();
        fn(...args);
    };
    const flush = () => {
        if (timer !== null) { clearTimeout(timer); timer = null; }
        if (pending) { const args = pending; pending = null; run(args); }
    };
    const throttled = (...args: A) => {
        pending = args;
        const wait = ms - (Date.now() - last);
        if (wait <= 0) { flush(); } else if (timer === null) { timer = setTimeout(flush, wait); }
    };
    throttled.flush = flush;
    return throttled;
};

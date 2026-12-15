import React, { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { jsProfile, mbps, playMark, short, trace } from '@/utils/trace';
import { joinMeta, prettyTitle } from '@/components/VideoRow';
import {
    StyleSheet,
    View,
    useWindowDimensions,
    BackHandler,
    AppStateStatus,
    AppState,
    NativeModules,
    type HostInstance,
} from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets, initialWindowMetrics } from 'react-native-safe-area-context';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SystemBars } from 'react-native-edge-to-edge';
import { nextDisplayMode } from '@/components/VideoPlayer/PlayerIcons';

// Native Modules
const { DisplayBrightnessModule: BrightnessModule } = NativeModules;

import { currentActivityName, finishCurrentActivity, setStopPoint, usePipModeListener } from '@/native/PipModule';
import { ExternalPlayerContext, usePlayerActivity } from '@/navigation/ExternalPlayerContext';

// Components
import AnimatedVideoView from '@/components/VideoPlayer/AnimatedVideoView';
import { PanelBackContext } from '@/components/VideoPlayer/SidePanel';
import { VideoHUD } from '@/components/VideoPlayer/VideoHUD';
import { PlayerControls } from '@/components/VideoPlayer/PlayerControls';
import { LockButton } from '@/components/VideoPlayer/LockButton';
import { HapticMarkButtons } from '@/components/VideoPlayer/HapticMarkButtons';
import { SnackbarHost, showSnackbar } from '@/components/ui';
import { confirmUnsave } from '@/components/VideoOptionsBottomSheet';
import { PlayerErrorCard } from '@/components/VideoPlayer/PlayerErrorCard';
import { UpNextCard, UP_NEXT_COUNTDOWN_MS } from '@/components/VideoPlayer/UpNextCard';
import { SkipChapterButton } from '@/components/VideoPlayer/SkipChapterButton';
import { BufferingCard, ResumedCard, SLOW_MS, SwitchingScreen, useAfter, WaitingScreen } from '@/components/VideoPlayer/PlayerMessages';
import { findSkips, skipIndexAt } from '@/utils/skipChapters';
import { isEnhancementError } from '@/utils/playerErrors';
import { cutoutInset, type CutoutRect } from '@/utils/cutoutInset';
import { BookmarkPanel } from '@/components/VideoPlayer/BookmarkPanel';
import { ChapterPanel } from '@/components/VideoPlayer/ChapterPanel';
import { QuickSettingsPanel } from '@/components/VideoPlayer/QuickSettingsPanel';
import { PlaylistPanel } from '@/components/VideoPlayer/PlaylistPanel';
import { PlayerSubtitleOverlay } from '@/components/VideoPlayer/PlayerSubtitleOverlay';
import { TrackSelector } from '@/components/TrackSelector';
import { FloatingSyncPanel } from '@/components/FloatingSyncPanel';
import { useSubtitleAutoSync } from '@/hooks/video-player/useSubtitleAutoSync';
import { RecapModal } from '@/components/VideoPlayer/RecapModal';
import { clockTime } from '@/utils/formatUtils';
import { qualityOfSize } from '@/services/addons/mkv';
import { languageName } from '@/services/addons/subtitles';
import { audioFormat, CHANNELS } from '@/utils/audioFormat';

import { RESUMED_CARD_MS } from '@/hooks/video-player/useResumePlayback';
import { getResumablePosition } from '@/utils/playbackResume';

// Hooks
import {
    usePlayerCore,
    usePlayerUI,
    anyPanelOpen,
    usePlayerHUD,
    usePlayerGestures,
    usePlayerTracks,
    usePlayerBookmarks,
    usePlayerSettings,
    usePlayerRecap,
    useResumePlayback,
    useTvRemote,
    tvSeekTarget,
    tvFocus,
    tvFocusHome,
    type TvKeyEvent,
    ShakeDetector,
    formatTime,
    PLAYER_CONSTANTS,
    UsePlayerTracksReturn,
} from '@/hooks/video-player';
import type { PlayerLoadData } from '@/hooks/video-player/types';
import { IS_TV } from '@/utils/tv';
import { metrics } from '@/theme/theme';
import { useSubtitleDisplay } from '@/hooks/useSubtitleDisplay';
import { useAlbumVideos } from '@/hooks/useMediaService';

// Services and stores
import { VideoOrientationService } from '@/services/VideoOrientationService';
import { NavigationService } from '@/services/NavigationService';
import { isTelegram, TelegramService, useTelegramSaves } from '@/services/TelegramService';
import { DeepLinkService } from '@/services/DeepLinkService';
import { EXTERNAL_SUBTITLE_INDEX } from '@/services/ExternalSubtitleStore';
import { isReplayable, useVideoHistoryStore } from '@/store/videoHistoryStore';
import { hapticPresetAt, useAppStore } from '@/store/appStore';
import { useSubtitleCueStore } from '@/store/subtitleCueStore';

// Types
import { ExternalOpen, VideoFile, VideoSort } from '@/types';
import type { AddonPlayContext } from '@/services/addons/types';
import type { PlayerCarry, PlayerProgressData } from '@/hooks/video-player';
import { useAddonSubtitles } from '@/hooks/video-player/useAddonSubtitles';
import { useAddonNext } from '@/hooks/video-player/useAddonNext';
import { AddonService, allAnswers, onAnswers } from '@/services/addons/AddonService';
import { fallbackParams, refreshedParams, sameFile, withAllBackups, fasterParams, historyKey, insteadParams, sourceLine, sourceName, tryInsteadText, isChannel, keepsBuffering, nextSources, playerParams, storedContext, switchText } from '@/services/addons/play';
import { LinkChecks, checkedLinks, hostOf, markFailed, markNoSeek } from '@/services/addons/linkCheck';
import { useAddonStore } from '@/store/addonStore';
import type { FailReason } from '@/services/addons/types';
import { PlayRecord, rankContext } from '@/services/addons/playRecord';
import { network } from '@/native/GlideNative';
import type { RootStackParamList as AppStackParamList } from '@/types';
import { carriedAudio, carriedSubtitle } from '@/hooks/video-player/types';
import { type HapticMark } from '@/native/HapticModule';

// ============================================================================
// TYPES
// ============================================================================

type RouteParams = {
    videoPath: string;
    videoName?: string;
    contentUri?: string; // Original content:// URI for CameraRoll operations
    playMode?: string;
    albumName?: string;
    bucketId?: string;
    isExternalOpen?: boolean;
    /** Seconds. The opening app's resume point (Stremio's), where Glide has no history of its own. */
    startPosition?: number;
    /** What the opening app sent beyond the link: headers, subtitles, a playlist, secure_uri. */
    external?: ExternalOpen;
    imdbId?: string;
    cleanTitle?: string;
    carry?: PlayerCarry;
    /** Started from a folder's "Play all": plays through even with auto-play next off. */
    playAll?: boolean;
    /** The folder screen's order: Next, Previous and the playlist follow it. */
    videoSort?: VideoSort;
    /** Played from an addon source (docs/addons.md 8.1). */
    addon?: AddonPlayContext;
    /** Opened by next/previous while in PiP, where the resume prompt can't be answered. */
    fromPip?: boolean;
    /** Opened by Previous: the screen slides in from the left. */
    previous?: boolean;
    /** Start over: from the beginning, not where it stopped. */
    startOver?: boolean;
    /** Recap (the video page): the recap opens once the video and its subtitles are ready. */
    recap?: boolean;
};

type Props = {
    route: { params: RouteParams };
};

/** How long Skip intro / Skip recap shows on its own once the chapter starts. */
const SKIP_PROMPT_SECONDS = 8;
/** The seek bar stays up this long after a remote seek, so taps in a row read as one. */
const TV_SEEK_LINGER_MS = 800;
/** A file without an index (a Matroska file without Cues) only plays through. */
const UNSEEKABLE_MESSAGE = "Can't seek in this video: the file has no index";
const UNSEEKABLE_LIVE_MESSAGE = "This channel can't go back";
/** Its speed is logged this long after the first frame. */
const SPEED_CHECK_MS = 10_000;
/** Leaving a source for another this soon counts as a failure (§5). */
const SWITCHED_MS = 120_000;
/** One stall this long asks "Keeps buffering" (§6). */
const LONG_STALL_MS = 10_000;
/** The prompt goes after this: on TV it holds the remote. */
const BUFFER_PROMPT_MS = 20_000;
/** A source that won't start: seconds the notice shows before the next one plays. */
const SWITCH_DELAY_S = 5;
/** Native's error for a server past its own limit (PixelDrain's 403 codes), then `@host`. */
const HOST_LIMITED = 'source_host_limited@';
/**
 * Files already asked again after a refusal, by addon, video and file, with when: a fresh link
 * refused too moves on. By file, not link: an addon handing out a new refused link each time looped.
 * After 10 minutes a refusal may ask again (a link that expired mid-film, an hour in).
 */
const askedAgain = new Map<string, number>();
const ASK_AGAIN_MS = 10 * 60_000;
const fileKey = (a: AddonPlayContext) => `${a.addonId}|${a.type}/${a.videoId}|${a.filename ?? a.bytes ?? a.bingeGroup ?? ''}`;
/** Buffering this soon after a seek is the seek's own wait. */
const SEEK_GRACE_MS = 2_000;

// Temporary diagnostics: when each part of the screen rendered and committed.
const renderMarks: Array<[string, number]> = [];
const commitMarks: Array<[string, number]> = [];
function DrawMark({ n }: { n: string }) {
    renderMarks.push([n, Date.now()]);
    React.useLayoutEffect(() => { commitMarks.push([n, Date.now()]); });
    return null;
}

// ============================================================================
// COMPONENT
// ============================================================================

export default function VideoPlayerScreen({ route }: Props) {
    // Diagnostics (TV start lag): when this render began; logged below when a draw is slow.
    const drawAt = useRef(0);
    drawAt.current = Date.now(); // eslint-disable-line react-hooks/refs
    renderMarks.length = 0; commitMarks.length = 0;
    const bodyEndAt = useRef(0);
    const {
        videoPath,
        videoName = 'Video',
        contentUri, // Original content:// URI for history storage
        isExternalOpen,
        startPosition,
        external,
        playMode,
        albumName: routeAlbumName,
        bucketId: routeBucketId,
        imdbId,
        cleanTitle,
        carry,
        playAll,
        videoSort,
        fromPip,
        addon,
        startOver,
        recap: recapAsked,
    } = route.params;

    // "The.Boys.S05E04.1080p" → "The Boys" + "S5 E4", as in the library.
    const displayTitle = useMemo(() => prettyTitle(videoName), [videoName]);

    // The parent folder when the caller didn't name one ("Open with"). Not for another app's
    // stream (a server path like Stremio's torrent hash), nor when secure_uri hides the link.
    const albumName = useMemo(
        // An addon's link has no folder: its last path part ("file") isn't a name.
        () => routeAlbumName || (addon || external && (external.secureUri || NavigationService.isNetworkStream(videoPath))
            ? null : DeepLinkService.getFolderNameFromUri(videoPath)),
        [videoPath, routeAlbumName, external, addon],
    );

    // The opening app's video_list, or else the folder's videos.
    const externalVideos = useMemo(() => external?.playlist?.map((v): VideoFile => ({
        name: v.name, path: v.uri, size: 0, modifiedDate: 0, duration: 0, isDirectory: false,
    })), [external]);
    // Next / Previous / a playlist pick stay an external open with the same headers; the
    // subtitles the app sent belong to the video it opened.
    const externalListParams = useMemo(() => (externalVideos
        ? { isExternalOpen, external: { ...external, subtitles: undefined } }
        : {}), [externalVideos, isExternalOpen, external]);

    // ========================================================================

    // Define navigation param list mapping for type safety (partial)
    type RootStackParamList = {
        VideoPlayer: RouteParams;
    };

    const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
    const isScreenFocused = useIsFocused();
    const inExternalPlayer = useContext(ExternalPlayerContext);
    const playerActivity = usePlayerActivity();
    const { width, height } = useWindowDimensions();
    const insets = useSafeAreaInsets();

    // Store actions
    const getVideoHistory = useVideoHistoryStore(state => state.getVideoHistory);
    const updatePlaybackPosition = useVideoHistoryStore(state => state.updatePlaybackPosition);
    const incrementViewCount = useVideoHistoryStore(state => state.incrementViewCount);
    const persistNow = useVideoHistoryStore(state => state.persistNow);
    const setStopFrame = useVideoHistoryStore(state => state.setStopFrame);

    // Fine-grained global settings selectors
    const brightnessMode = useAppStore(state => state.settings.brightnessMode);
    const globalBrightness = useAppStore(state => state.settings.globalBrightness);
    const pipBrightnessMode = useAppStore(state => state.settings.pipBrightnessMode);
    const hapticStrength = useAppStore(state => state.settings.hapticSettings.strength);
    const hapticPreset = hapticPresetAt(hapticStrength).key;
    const defaultAudioLanguage = useAppStore(state => state.settings.defaultAudioLanguage);
    const seekDuration = useAppStore(state => state.settings.seekDuration);
    const autoPlayNext = useAppStore(state => state.settings.autoPlayNext);
    const volumeLevelerDefault = useAppStore(state => state.settings.volumeLevelerDefault);
    const shakeThreshold = useAppStore(state => state.settings.shakeThreshold);
    const shakeEnabled = useAppStore(state => state.settings.shakeEnabled ?? false);
    const shakeAction = useAppStore(state => state.settings.shakeAction ?? 'play_pause');
    const showSeekButtons = useAppStore(state => state.settings.showSeekButtons);
    const updateSettings = useAppStore(state => state.updateSettings);

    // Track if view has been counted
    const hasIncrementedView = useRef(false);
    const controlsInsetsRef = useRef(insets);
    const savePlaybackRef = useRef<() => void>(() => { });
    const isMounted = useRef(true);

    useEffect(() => {
        return () => {
            isMounted.current = false;
        };
    }, []);

    // Brightness tracking
    const brightnessRef = useRef<number | undefined>(undefined);
    const appStateRef = useRef<AppStateStatus>((AppState.currentState ?? 'active') as AppStateStatus);

    const handleBrightnessChange = useCallback((val: number) => {
        brightnessRef.current = val;
    }, []);

    const handleBrightnessSave = useCallback((val: number) => {
        if (brightnessMode === 'global') {
            updateSettings({ globalBrightness: val });
        }
    }, [brightnessMode, updateSettings]);

    // ========================================================================
    // VIDEO SOURCE
    // ========================================================================

    const source = useMemo(() => {
        if (NavigationService.isNetworkStream(videoPath)) {
            // `addon`: native waits up to 60 s for a debrid link and refuses its placeholder clip;
            // `live`: a channel, which should fail in seconds instead (docs/addons.md 8.6).
            // `stream`: an HLS or DASH link whose name doesn't say so plays as one (its link test knew).
            return {
                uri: videoPath, isNetwork: true, headers: external?.headers, addon: !!addon, live: !!addon && isChannel(addon),
                stream: addon ? addon.kind ?? checkedLinks(network().kind).get(videoPath)?.stream : undefined,
            };
        }
        if (videoPath.startsWith('content://')) {
            return { uri: videoPath, isNetwork: false };
        }
        let finalUri = videoPath;
        if (videoPath.startsWith('file://')) {
            finalUri = videoPath.substring(7);
        }
        if (!finalUri.startsWith('/')) {
            finalUri = `/${finalUri}`;
        }
        return { uri: finalUri, isNetwork: false };
    }, [videoPath, external?.headers, addon]);

    const isLandscape = useMemo(() => width > height, [width, height]);
    const isNetworkStream = useMemo(() => NavigationService.isNetworkStream(videoPath), [videoPath]);
    // Where history keeps this video: an addon play by its title and episode, never by the
    // source's link, which expires (docs/addons.md 8.4).
    const historyPath = useMemo(() => (addon ? historyKey(addon.type, addon.videoId) : videoPath), [addon, videoPath]);
    // Telegram: Download in the top bar, with its progress.
    const telegramSaves = useTelegramSaves();
    const tgSave = isTelegram(videoPath) ? telegramSaves.find(s => s.uri === videoPath) : undefined;
    const download = !isTelegram(videoPath) ? undefined : !tgSave ? null
        : tgSave.state === 'saved' ? 'saved' as const : tgSave.total ? Math.floor((tgSave.done * 100) / tgSave.total) : 0;
    // A fully downloaded Telegram film reads like a local file (auto sync, built-in subtitles).
    const readsFile = tgSave?.state === 'saved';
    // Shares and app links have history too; rtsp and the sending app's own local server don't.
    const keepsHistory = !isNetworkStream || isReplayable(historyPath);
    // No resume prompt: nothing saved, another app's stream, which sends its own start, or a live
    // channel, which always plays from now (docs/addons.md 8.6).
    const noResume = !keepsHistory || (inExternalPlayer && isNetworkStream) || (!!addon && isChannel(addon));

    const [orientationLocked, setOrientationLocked] = React.useState(carry?.orientationLocked ?? false);

    // UI and HUD hooks (needed by handlers below)
    const ui = usePlayerUI(orientationLocked, carry?.screenLocked);
    // Stable across renders, unlike `ui` itself (new with every state change): handlers built on
    // these keep the memoised controls and panels from re-rendering.
    const { showControls, scheduleAutoHide, hideControls, openPanel, closePanel, closeAllPanels } = ui;
    const hud = usePlayerHUD();

    // ========================================================================
    // ORIENTATION LOCK STATE
    // ========================================================================

    const [scrubbing, setScrubbing] = React.useState(false);
    /** Audio/Subtitles/Playlist/Bookmarks opened from the Playback panel get a back arrow to it. */
    const [openedFromPlayback, setOpenedFromPlayback] = React.useState(false);
    const panelBack = useRef<(() => void) | null>(null);
    const [syncPanelType, setSyncPanelType] = React.useState<'audio' | 'subtitle' | null>(null);
    // ========================================================================
    // HISTORY HELPERS
    // ========================================================================

    const getResumeState = useCallback(() => {
        // Another app's stream: that app keeps the resume point and sends it as startPosition.
        const history = inExternalPlayer && NavigationService.isNetworkStream(videoPath) ? null : getVideoHistory(historyPath, videoName);
        if (history) {
            return {
                // Start over (Recents, the video page): from the beginning, the rest as last time.
                resumePosition: startOver ? null : getResumablePosition(
                    history.lastPausedPosition,
                    history.duration
                ),
                audioTrackId: history.selectedAudioTrackId,
                audioFormatId: history.selectedAudioFormatId,
                audioLanguage: history.selectedAudioLanguage,
                subtitleTrackIndex: history.selectedSubtitleTrackId,
                audioDelay: history.audioDelay,
                subtitleDelay: history.subtitleDelay,
                subtitleRatio: history.subtitleRatio,
                brightness: history.brightness,
                volumeLeveler: history.volumeLeveler,
                videoEnhancement: history.videoEnhancement,
                resizeMode: history.resizeMode,
                playbackRate: history.playbackRate,
                duration: history.duration,
                // Resume plays last time's copy (Title's Play, ResumeFinder): this is it.
                lastCopy: !!history.addon?.url && history.addon.url === videoPath,
            };
        }
        return { resumePosition: null, lastCopy: false };
    }, [videoPath, historyPath, videoName, getVideoHistory, inExternalPlayer, startOver]);

    // Get initial state once
    const {
        resumePosition,
        audioTrackId: initialAudioTrackId,
        audioFormatId: initialAudioFormatId,
        audioLanguage: initialAudioLanguage,
        subtitleTrackIndex: initialSubtitleTrackIndex,
        audioDelay: initialAudioDelay,
        subtitleDelay: initialSubtitleDelay,
        subtitleRatio: initialSubtitleRatio,
        brightness: initialVideoBrightness,
        volumeLeveler: initialVolumeLeveler,
        videoEnhancement: initialVideoEnhancement,
        resizeMode: initialResizeMode,
        playbackRate: initialPlaybackRate,
        duration: savedDuration,
        lastCopy,
    } = useMemo(() => getResumeState(), [getResumeState]);

    // Next / Previous keep the speed you are watching at; otherwise this video's own.
    const [basePlaybackRate, setBasePlaybackRate] = React.useState(carry?.playbackRate ?? initialPlaybackRate ?? 1.0);
    const [temporaryHoldRate, setTemporaryHoldRate] = React.useState<number | null>(null);

    const handleToggleOrientationLock = useCallback(() => {
        if (orientationLocked) {
            // Unlock -> Enable Auto
            VideoOrientationService.enableAuto(playerActivity);
            setOrientationLocked(false);
        } else {
            // Lock -> Disable Auto (Locks to current)
            VideoOrientationService.disableAuto(playerActivity);
            setOrientationLocked(true);
        }
        showControls();
        scheduleAutoHide();
    }, [orientationLocked, playerActivity, scheduleAutoHide, showControls]);

    // ========================================================================
    // NIGHT MODE STATE
    // ========================================================================

    // Night Mode simply puts a semi-transparent black overlay over the video
    const [nightMode, setNightMode] = React.useState(carry?.nightMode ?? false);

    const toggleNightMode = useCallback(() => {
        setNightMode(prev => !prev);
        showControls();
        scheduleAutoHide();
    }, [scheduleAutoHide, showControls]);

    // Haptics State (User toggle)
    const [hapticsEnabled, setHapticsEnabled] = React.useState(carry?.hapticsEnabled ?? true);

    const effectivePlaybackRate = useMemo(
        () => temporaryHoldRate ?? basePlaybackRate,
        [temporaryHoldRate, basePlaybackRate]
    );

    // Determine initial brightness based on mode
    const startBrightness = useMemo(() => {
        if (brightnessMode === 'global') {
            return globalBrightness;
        }
        // Next / Previous keep the level you are watching at over this episode's old one.
        return carry?.brightness ?? initialVideoBrightness;
    }, [brightnessMode, globalBrightness, initialVideoBrightness, carry]);

    // ========================================================================
    // PLAYER HOOKS (ORDER MATTERS - dependencies flow down)
    // ========================================================================

    /**
     * The hooks below need each other in both directions: settings needs the toast that
     * bookmarks owns, the core player needs the track setters, and bookmarks needs the
     * player. Only one declaration order is possible, so the backward references go
     * through these, filled immediately after the hooks have run.
     *
     * They used to be read straight off the later `const`s, which works only because every
     * one of those callbacks happens to run after mount. Any hook that called one while
     * initialising would have thrown a ReferenceError.
     */
    const tracksRef = useRef<UsePlayerTracksReturn | null>(null);
    const showToastRef = useRef<(message: string) => void>(() => { });
    const isLiveRef = useRef(false);
    const handleSeekRefused = useCallback(() => showToastRef.current(isLiveRef.current ? UNSEEKABLE_LIVE_MESSAGE : UNSEEKABLE_MESSAGE), []);
    // Leaves like Back does, so an "Open with" video closes its Activity instead of going black.
    const handleGoBackRef = useRef<() => void>(() => { });

    // Settings hook (independent, needed by other hooks)
    const settingsHook = usePlayerSettings({
        showToast: (message) => showToastRef.current(message),
        onSleepTimerEnd: () => handleGoBackRef.current(),
        initialAudioDelay,
        initialSubtitleDelay,
        initialSubtitleRatio,
        initialVolumeLeveler: initialVolumeLeveler ?? volumeLevelerDefault,
        initialVideoEnhancement,
        initialResizeMode,
        carried: carry?.settings,
    });

    // Display mode and speed, saved for this video only where they differ from the defaults.
    const savedView = useMemo(() => ({
        resizeMode: settingsHook.settings.resizeMode === 'contain' ? undefined : settingsHook.settings.resizeMode,
        playbackRate: basePlaybackRate === 1 ? undefined : basePlaybackRate,
    }), [settingsHook.settings.resizeMode, basePlaybackRate]);

    // Core player hook
    const player = usePlayerCore({
        videoPath,
        getResumePosition: () => resumePosition, // Adapt to hook's expected signature
        sleepTimer: settingsHook.settings.sleepTimer,
        onSleepTimerEnd: () => handleGoBackRef.current(),
        onProgressSave: () => savePlaybackRef.current(),
        onAudioTracksLoaded: (tracks) => tracksRef.current?.setAudioTracksFromNative(tracks),
        onSubtitleTracksLoaded: (tracks) => tracksRef.current?.setSubtitleTracksFromPlayer(tracks),
        onSeekRefused: handleSeekRefused,
        initialPaused: false,
        playbackRate: effectivePlaybackRate,
        liveClock: ui.state.controlsVisible && !ui.state.locked,
    });
    isLiveRef.current = player.state.isLive;

    // PIP Mode State from native listener
    const isInPipMode = usePipModeListener(playerActivity);
    // Auto-enter eligibility only. Whether overlays are on screen no longer
    // matters: the native controller hides everything except the video surface
    // when PiP opens, so blocking PiP while the controls are up would just mean
    // swipe-to-home does nothing for a few seconds after the user taps.
    const pipEnabled = !IS_TV && isScreenFocused
        && player.state.isPlaying
        && !player.state.paused;
    const pipPresentationActive = isInPipMode;

    // Hide controls when entering PIP mode (simple effect, no state toggling)
    useEffect(() => {
        if (isInPipMode) {
            hideControls();

            // Handle brightness for PiP
            if (pipBrightnessMode === 'system') {
                // Determine if we need to switch to system brightness
                // If brightness was modified, revert to system (-1)
                BrightnessModule?.resetBrightness(playerActivity);
            }
        } else {
            // Exiting PiP - restore player brightness if needed
            if (pipBrightnessMode === 'system' && brightnessRef.current !== undefined) {
                // Convert 0-1 brightness to 0-1 float for setBrightness
                // brightnessRef.current is already 0-1
                BrightnessModule?.setBrightness(brightnessRef.current, playerActivity);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isInPipMode, pipBrightnessMode]);

    // Gestures hook
    const gestures = usePlayerGestures({
        player,
        ui,
        hud,
        onSeekRefused: handleSeekRefused,
        basePlaybackRate,
        onTemporarySpeedChange: setTemporaryHoldRate,
        initialBrightness: startBrightness,
        carriedVolume: carry?.volume,
        onBrightnessChange: handleBrightnessChange,
        onBrightnessSave: handleBrightnessSave,
        resizeMode: settingsHook.settings.resizeMode,
        isInPipMode,
    });

    // Tracks hook
    const tracksHook = usePlayerTracks({
        videoPath,
        currentTimeRef: player.currentTimeRef,
        findHapticCues: !IS_TV && playMode === 'with-haptics',
        videoName,
        imdbId,
        initialAudioTrackId: initialAudioTrackId,
        initialAudioFormatId,
        initialAudioLanguage,
        // A carried subtitle choice (including Off) replaces this episode's history.
        initialSubtitleTrackIndex: carry?.subtitleTrack !== undefined ? undefined : initialSubtitleTrackIndex,
        carriedAudioTrack: carry?.audioTrack,
        carriedSubtitleTrack: carry?.subtitleTrack,
        subtitleDelay: settingsHook.settings.subtitleDelay,
        defaultAudioLanguage: defaultAudioLanguage,
        openerSubtitles: external?.subtitles,
        isStream: isNetworkStream && !readsFile,
    });
    const addonSubtitles = useAddonSubtitles(videoPath, videoName, imdbId, addon);

    // Every cue crosses the bridge: native reads the tags (HapticMeaning) and fits the lines to the
    // film's speech so the captions name the right sounds (HapticCaptions).
    const hapticCues = useMemo(() => tracksHook.hapticCues
        .map(c => ({ startMs: Math.round(c.startTime * 1000), endMs: Math.round(c.endTime * 1000), text: c.text })),
    [tracksHook.hapticCues]);

    tracksRef.current = tracksHook;

    // Bookmarks hook (needs player for seek)
    const bookmarksHook = usePlayerBookmarks({
        videoPath,
        videoName,
        duration: player.state.duration,
        currentTimeRef: player.currentTimeRef,
        onSeekToBookmark: player.commitSeek,
    });

    showToastRef.current = bookmarksHook.showToastWithMessage;

    const { runAutoSync, autoSyncRunning } = useSubtitleAutoSync({
        videoPath,
        cues: tracksHook.subtitleCues,
        isExternal: tracksHook.selectedSubtitleTrackIndex === EXTERNAL_SUBTITLE_INDEX,
        isStream: isNetworkStream && !readsFile,
        playing: player.state.isPlaying && !player.state.paused,
        currentTimeRef: player.currentTimeRef,
        delayMs: settingsHook.settings.subtitleDelay,
        ratio: settingsHook.settings.subtitleRatio,
        setDelay: settingsHook.setSubtitleDelay,
        setRatio: settingsHook.setSubtitleRatio,
        showToast: bookmarksHook.showToastWithMessage,
        selectedAudioFormatId: tracksHook.audioTracks.find(t => t.id === tracksHook.selectedAudioTrackId)?.formatId,
        audioTracksLoaded: tracksHook.audioTracks.length > 0 || player.state.duration > 0,
        getReferenceCues: tracksHook.getReferenceCues,
    });

    // AI Recap & Resume Setup
    // Where "Continue watching" resumes from: the saved position at open, then wherever a long pause began.
    const [promptPosition, setPromptPosition] = React.useState(resumePosition ?? 0);
    const resumeModalSetterRef = useRef<((v: boolean) => void) | null>(null);
    const handleDismissResumeModal = useCallback(() => {
        resumeModalSetterRef.current?.(false);
    }, []);

    // AI Recap Hook
    const recap = usePlayerRecap({
        videoPath,
        videoName,
        cleanTitle,
        albumName,
        imdbId,
        isNetworkStream,
        resumePosition: promptPosition,
        subtitleTracks: tracksHook.subtitleTracks,
        subtitleTracksReady: tracksHook.subtitleTracksReady,
        subtitleCues: tracksHook.subtitleCues,
        subtitleDelayMs: settingsHook.settings.subtitleDelay,
        subtitleRatio: settingsHook.settings.subtitleRatio,
        onPause: player.pause,
        onDismissResumeModal: handleDismissResumeModal,
        onPlay: player.play,
        showToast: bookmarksHook.showToastWithMessage,
    });

    // Resume Playback Hook
    const resume = useResumePlayback({
        noResume,
        resumePosition: promptPosition,
        imdbId,
        albumName,
        isRecapEligible: recap.isRecapEligible,
        recapVisible: recap.recapVisible,
        isPaused: player.state.paused,
        started: player.state.isVideoLoaded,
        // The prompt holds the player paused and muted, and nobody can answer it in PiP: a
        // PiP skip to a part-watched video played silently. Such a skip resumes instead.
        // A source tried after another failed opens where that one was, without asking again.
        promptBlocked: !!fromPip || isInPipMode || !!addon?.tries?.why,
        currentTimeRef: player.currentTimeRef,
        onPromptPosition: setPromptPosition,
        onPlay: player.play,
        onSeekToStart: () => {
            player.clearResumePosition();
            player.commitSeek(0);
        },
        onRecap: recap.handleRecapTrigger,
        onRestartPersist: () => {
            if (videoPath && videoName) {
                const effectiveDuration =
                    player.state.duration > 0
                        ? player.state.duration
                        : (savedDuration ?? 0);
                updatePlaybackPosition(
                    historyPath,
                    videoName,
                    0,
                    effectiveDuration,
                    tracksHook.savedAudioTrack,
                    tracksHook.selectedSubtitleTrackIndex ?? undefined,
                    settingsHook.settings.audioDelay,
                    settingsHook.settings.subtitleDelay,
                    settingsHook.settings.subtitleRatio,
                    brightnessMode === 'video' ? brightnessRef.current : undefined,
                    undefined,
                    settingsHook.settings.volumeLeveler === volumeLevelerDefault ? undefined : settingsHook.settings.volumeLeveler,
                    settingsHook.settings.videoEnhancement ? settingsHook.settings.videoEnhancementStrength : undefined,
                    savedView,
                );
                persistNow();
            }
        },
    });

    resumeModalSetterRef.current = resume.setResumeModalVisible;

    const {
        recapVisible,
        setRecapVisible,
        recapText,
        isGeneratingRecap,
        setIsGeneratingRecap,
        recapLoadingMessage,
        setRecapLoadingMessage,
        cancelRecap,
    } = recap;

    // Like Continue watching: closing never starts playback; only Resume does.
    // Closing Recap any way (X, outside, Back, Resume) carries on playing.
    const playerPlay = player.play;
    // Recap from the video page, still to fill; closing it first drops the request.
    const recapPending = useRef(!!recapAsked);
    const closeRecap = useCallback(() => {
        recapPending.current = false;
        cancelRecap();
        setRecapVisible(false);
        setIsGeneratingRecap(false);
        setRecapLoadingMessage(undefined);
        playerPlay();
    }, [cancelRecap, setRecapVisible, setIsGeneratingRecap, setRecapLoadingMessage, playerPlay]);

    const {
        resumeModalVisible,
        resumeModalData,
        handleResumeModalAction,
    } = resume;

    // Recap from the video page: once, when the video shows and its subtitles are checked. Not
    // possible here, it says so as the Recap button in the player would.
    const { recapChecked, handleRecapTrigger, openRecapEarly } = recap;
    // The panel shows at once, loading, rather than after the subtitle check (owner, 2026-12-09).
    useEffect(() => {
        if (recapPending.current && player.state.isVideoLoaded) { openRecapEarly(); }
    }, [player.state.isVideoLoaded, openRecapEarly]);
    useEffect(() => {
        if (!recapPending.current || !recapChecked || !player.state.isVideoLoaded) { return; }
        recapPending.current = false;
        handleRecapTrigger();
    }, [recapChecked, handleRecapTrigger, player.state.isVideoLoaded]);

    // Where the end credits start, in seconds, once native has found them (a chapter or the
    // frames). Up next shows from there, and stopping in the credits counts as watched.
    const [creditsAt, setCreditsAt] = React.useState<number | null>(null);
    const handleCredits = useCallback((e: { start: number }) => setCreditsAt(e.start / 1000), []);

    // The file's chapters, in seconds, for the seek bar. One chapter marks nothing, so none.
    const [chapters, setChapters] = React.useState<{ title: string; start: number }[]>([]);
    const coreHandleLoad = player.handleLoad;
    // The picture's quality and HDR, for the line under the title.
    const [picture, setPicture] = React.useState<{ quality?: string; hdr?: boolean }>({});
    // TV: the loading screen fades out on the UI thread as soon as the picture is ready, not after the
    // player's redraw for it (~0.7 s on the TV). Not while a link is being refreshed: it stays then.
    const coverHidden = useSharedValue(false);
    const refreshingRef = useRef(false);
    // The open timeline for the STARTED line: tap on Play (title page only), this screen's mount, the source ready.
    const timeline = useRef({ tap: playMark.tap, mount: performance.now(), ready: 0 });
    const handleLoad = useCallback((data: PlayerLoadData) => {
        timeline.current.ready ||= performance.now();
        if (data.sentAt) { trace('play', `ready reached JS ${Date.now() - data.sentAt}ms after native sent it`); }
        if (IS_TV && !refreshingRef.current) { coverHidden.value = true; }
        setPicture({ quality: data.videoSize && qualityOfSize(data.videoSize.width, data.videoSize.height), hdr: data.hdr });
        const list = data.chapters ?? [];
        setChapters(list.length > 1
            ? list.map((c, i) => ({ title: c.title || `Chapter ${i + 1}`, start: c.start / 1000 }))
            : []);
        coreHandleLoad(data);
    }, [coreHandleLoad, coverHidden]);

    // ========================================================================
    // SAVING LOGIC (Defined after hooks to avoid circular dependencies)
    // ========================================================================

    // A network video: the sources' background tests wait, so they don't take its bandwidth.
    useEffect(() => (isNetworkStream ? LinkChecks.hold() : undefined), [isNetworkStream]);
    // The play record (docs/ux-overhaul.md §5): a minute played marks it worked. A failure to start
    // (below) or a switch within 2 minutes of playing skips the link for 2 minutes, then it is tested
    // again before it can be picked (owner, 2026-12-08: free servers come back, but it was re-picked
    // within seconds). The first outcome of a play counts. `host`: refused for its server's own limit.
    const outcomeNoted = useRef(false);
    const noteOutcome = useCallback((worked: boolean, host?: string) => {
        if (!addon || isChannel(addon) || outcomeNoted.current) { return; }
        outcomeNoted.current = true;
        trace('play', `outcome: ${worked ? 'worked' : "didn't work, skipped for 2 min"} ${short(videoPath)}`);
        const { addonId, bingeGroup, releaseGroup, quality } = addon;
        if (worked) { PlayRecord.noteWorked(`${addon.type}/${addon.metaId}`, { addonId, bingeGroup, releaseGroup, quality }); } else { markFailed(videoPath, network().kind, host); }
    }, [addon, videoPath]);

    // Where and when it first played: "worked" is a minute played from there, not a resume point past
    // it, and a minute of time too (a seek ahead read as a minute after 14 s, 2026-12-07).
    const playedFrom = useRef<number | null>(null);
    const playedAt = useRef(0);
    // The connection it opened on: a play that moved (Wi-Fi to mobile) says nothing about either.
    const netAtOpen = useRef(network().kind);
    useEffect(() => {
        if (player.state.isVideoLoaded && playedFrom.current === null) {
            playedFrom.current = player.currentTimeRef.current;
            playedAt.current = Date.now();
        }
    }, [player.state.isVideoLoaded, player.currentTimeRef]);
    const ranAMinuteNow = useCallback(() => playedFrom.current !== null && player.currentTimeRef.current - playedFrom.current >= 60
        && Date.now() - playedAt.current >= 60_000, [player.currentTimeRef]);
    /** `hop`: another source opens at this place next, so the credits are not "finished". */
    const savePlaybackProgress = useCallback((atExit = false, hop = false) => {
        if (!videoPath || !videoName) {return;}
        const ranAMinute = ranAMinuteNow();
        if (ranAMinute) { noteOutcome(true); }
        // The link's speed, for ranking the next title's sources; a local server's says nothing.
        // Only from a play that ran a minute: a failed or cancelled start reads a dying server, not the line.
        const kind = network().kind;
        if (atExit && addon && ranAMinute && kind === netAtOpen.current && player.downloadBpsRef.current > 0 && !/^https?:\/\/(127\.|localhost|\[::1\])/i.test(videoPath)) {
            PlayRecord.noteSpeed(player.downloadBpsRef.current, kind);
        }

        // Before the stream check: Stremio's videos are streams, and it keeps their progress.
        if (inExternalPlayer && player.state.duration > 0) {
            const inCredits = !hop && creditsAt !== null && player.currentTimeRef.current >= creditsAt;
            setStopPoint(videoPath, inCredits ? player.state.duration : player.currentTimeRef.current, player.state.duration);
        }

        if (!keepsHistory) {return;}

        // Live: a place in a moving window means nothing later. The entry (from the view count)
        // stays as "watched recently" without a position (docs/addons.md 8.6).
        if (player.state.duration > 0 && !player.state.isLive) {
            // Exiting before the player opened at the saved position would overwrite it with 0.
            // Only until then: a scrub back to 0:00 afterwards is a real position to keep.
            // In the credits is finished: no resume prompt, and Recents moves on.
            const inCredits = !hop && creditsAt !== null && player.currentTimeRef.current >= creditsAt;
            const currentTime = inCredits ? player.state.duration : player.currentTimeRef.current;
            if (player.resumePosRef.current !== null) {
                if (__DEV__) {console.log('[VideoPlayer] Skipping save: the saved position has not loaded yet');}
                return;
            }

            updatePlaybackPosition(
                historyPath,
                videoName,
                currentTime,
                player.state.duration,
                tracksHook.savedAudioTrack,
                tracksHook.selectedSubtitleTrackIndex ?? undefined,
                settingsHook.settings.audioDelay,
                settingsHook.settings.subtitleDelay,
                settingsHook.settings.subtitleRatio,
                // Only save brightness to history if in video mode
                brightnessMode === 'video' ? brightnessRef.current : undefined,
                undefined,
                // This video's own choice only where it differs from Settings' default.
                settingsHook.settings.volumeLeveler === volumeLevelerDefault ? undefined : settingsHook.settings.volumeLeveler,
                settingsHook.settings.videoEnhancement ? settingsHook.settings.videoEnhancementStrength : undefined,
                savedView,
            );
            // Recents shows the frame you stopped at; a finished video goes back to the
            // usual one rather than the end credits.
            if (atExit) {
                const stopped = currentTime > 0 && currentTime < player.state.duration;
                setStopFrame(historyPath, videoName, stopped ? Math.round(currentTime * 1000) : undefined);
            }
        }
    }, [
        videoPath,
        historyPath,
        videoName,
        updatePlaybackPosition,
        setStopFrame,
        player.state.duration,
        player.state.isLive,
        player.currentTimeRef,
        player.downloadBpsRef,
        noteOutcome,
        addon,
        player.resumePosRef,
        tracksHook.savedAudioTrack,
        tracksHook.selectedSubtitleTrackIndex,
        settingsHook.settings.audioDelay,
        settingsHook.settings.subtitleDelay,
        settingsHook.settings.subtitleRatio,
        settingsHook.settings.volumeLeveler,
        settingsHook.settings.videoEnhancement,
        settingsHook.settings.videoEnhancementStrength,
        savedView,
        volumeLevelerDefault,
        brightnessMode,
        creditsAt,
        inExternalPlayer,
        keepsHistory,
    ]);

    // Keep ref updated for usePlayerCore
    useEffect(() => {
        savePlaybackRef.current = savePlaybackProgress;
    }, [savePlaybackProgress]);

    // Force synchronous save (atomic write)
    const forceSave = useCallback(() => {
        savePlaybackProgress();
        persistNow();
    }, [savePlaybackProgress, persistNow]);

    /**
     * Leaving the player, from wherever. The back button, a navigation pop and the screen
     * unmounting can all fire for a single exit -- and under an external open the Activity
     * finishes without either of the last two -- so every trigger calls this and it runs
     * once. Kept in a ref so the unmount path never holds a stale copy.
     */
    const exitedRef = useRef(false);
    // `handingOver`: Next / Previous / playlist / Up next replace this screen with another player,
    // which sets its own orientation. Releasing here too came after that (unmount follows the new
    // screen's mount), flashing portrait and leaving the new controls laid out for the wrong size.
    const exitPlayer = useCallback((handingOver = false) => {
        if (exitedRef.current) {return;}
        exitedRef.current = true;

        BrightnessModule?.resetBrightness(playerActivity);
        savePlaybackProgress(true);
        persistNow();
        player.stop();
        if (!handingOver) { VideoOrientationService.release(playerActivity); }
    }, [savePlaybackProgress, persistNow, player, playerActivity]);

    const exitPlayerRef = useRef(exitPlayer);
    exitPlayerRef.current = exitPlayer;

    // ========================================================================
    // SUBTITLE DISPLAY
    // ========================================================================

    useSubtitleDisplay({
        currentTimeRef: player.currentTimeRef,
        subtitleCues: tracksHook.subtitleCues,
        isPlaying: player.state.isPlaying,
        subtitleDelay: settingsHook.settings.subtitleDelay,
        subtitleRatio: settingsHook.settings.subtitleRatio,
        playbackRate: effectivePlaybackRate,
    });

    // ========================================================================
    // DERIVED VALUES
    // ========================================================================

    // Use exact device metrics for static margins to avoid "wasted" space while ensuring safety
    const effectiveInsets = useMemo(() => {
        const topInset = initialWindowMetrics?.insets.top ?? 0;
        // Use the actual notch height, but ensure at least 16px padding
        // This is tighter than the previous generic 50px bucket
        const safeMargin = Math.max(topInset, 16);

        return {
            // TV overscan adds its margin top and bottom (0 on phones).
            top: safeMargin + metrics.overscanY,
            // Portrait: the real gesture/nav bar inset. Landscape: the bar is at the side.
            bottom: (isLandscape ? 20 : Math.max(insets.bottom, 8)) + metrics.overscanY,
            // The real side insets: the camera cutout in landscape (reported even with the bars
            // hidden), and a side navigation bar. Each on its own side, so the far side is not
            // padded for a cutout it does not have.
            left: insets.left,
            right: insets.right,
        };
    }, [isLandscape, insets.bottom, insets.left, insets.right]);

    // Where the camera cutout is, re-read when a rotation changes the window or its insets.
    const [cutoutRects, setCutoutRects] = React.useState<CutoutRect[] | null>(null);
    useEffect(() => {
        let live = true;
        VideoOrientationService.getCutoutRects().then(rects => { if (live) { setCutoutRects(rects); } });
        return () => { live = false; };
    }, [width, height, insets.left, insets.right]);

    const shouldShowBuffer = useMemo(() =>
        player.state.isVideoLoaded && player.state.isBuffering && !player.state.isSeeking && !player.state.paused,
        [player.state.isVideoLoaded, player.state.isBuffering, player.state.isSeeking, player.state.paused]
    );
    // A stream fetches before its first frame too: the seek bar's loading line covers that wait.
    const streamWaiting = isNetworkStream && !player.state.errorText && (!player.state.isVideoLoaded || player.state.isBuffering);

    // ========================================================================
    // NAVIGATION HANDLERS
    // ========================================================================

    const handleGoBack = useCallback(() => {
        exitPlayer();

        if (isExternalOpen) {
            finishCurrentActivity().then((finished) => {
                if (!finished) {
                    BackHandler.exitApp();
                }
            }).catch(() => {
                BackHandler.exitApp();
            });
        } else {
            navigation.goBack();
        }
        showControls();
        scheduleAutoHide();
    }, [navigation, exitPlayer, isExternalOpen, scheduleAutoHide, showControls]);
    handleGoBackRef.current = handleGoBack;

    // Next / Previous / autoplay / a playlist pick remount the screen; this keeps the session.
    const carryNow: PlayerCarry = {
        settings: settingsHook.settings,
        playbackRate: basePlaybackRate,
        nightMode,
        hapticsEnabled,
        orientationLocked,
        screenLocked: ui.state.locked,
        brightness: brightnessMode === 'video' ? brightnessRef.current : undefined,
        volume: gestures.volume,
        audioTrack: carriedAudio(tracksHook.audioTracks, tracksHook.selectedAudioTrackId),
        subtitleTrack: carriedSubtitle(tracksHook.subtitleTracks, tracksHook.selectedSubtitleTrackIndex),
    };
    const carryRef = useRef(carryNow);
    carryRef.current = carryNow;

    // Play on the idle player is the retry: native prepares it again from where it failed.
    const handleRetry = useCallback(() => {
        player.clearError();
        player.play();
    }, [player]);

    // Live: the bar ends at the live point, so going live is a seek to its end.
    const handleGoLive = useCallback(() => {
        player.commitSeek(player.state.duration);
        player.play();
    }, [player]);

    // Colour enhancement's GL pipeline can fail on some files or GPUs. Turning it off reopens
    // the media at the current position (native), so that is the recovery, not an error card.
    const { videoEnhancement } = settingsHook.settings;
    const { toggleVideoEnhancement } = settingsHook;
    const { handleError: playerHandleError } = player;
    const handlePlayerError = useCallback((e: any) => {
        if (videoEnhancement && isEnhancementError(String(e?.error ?? ''))) {
            toggleVideoEnhancement();
            showSnackbar({ text: "Colour enhancement isn't supported for this video, so it's off", tone: 'reject' });
            return;
        }
        playerHandleError(e);
    }, [videoEnhancement, toggleVideoEnhancement, playerHandleError]);

    const handlePlayVideo = useCallback((video: VideoFile) => {
        closeAllPanels();
        // @ts-ignore
        navigation.replace('VideoPlayer', {
            videoPath: video.path,
            videoName: video.name,
            albumName: albumName || undefined,
            bucketId: routeBucketId || video.bucketId,
            playMode,
            playAll,
            videoSort,
            carry: carryRef.current,
            ...externalListParams,
        });
    }, [navigation, albumName, routeBucketId, playMode, playAll, videoSort, closeAllPanels, externalListParams]);

    // ========================================================================
    // CONTROL HANDLERS
    // ========================================================================

    const handleToggleResizeMode = useCallback(() => {
        // Same list as the Display page, so the pill and the panel always agree.
        const nextMode = nextDisplayMode(settingsHook.settings.resizeMode);

        // Update settings and show HUD
        settingsHook.setResizeMode(nextMode);
        hud.showResizeHUD(nextMode);
        showControls();
        scheduleAutoHide();
    }, [settingsHook, hud, scheduleAutoHide, showControls]);

    // The panel's switch carries the feedback.
    const handleToggleHaptics = useCallback(() => setHapticsEnabled(prev => !prev), []);
    const handleHapticMark = useCallback((kind: HapticMark) => {
        // A tester's mark on the film's haptics at a media time (haptics layer 5); debug builds only.
        NativeModules.HapticsLab?.mark(kind, videoName, player.currentTimeRef.current * 1000);
    }, [videoName, player]);

    const handleEnterPip = useCallback(() => {
        closeAllPanels();
        hideControls();
        player.videoRef.current?.enterPictureInPicture();
    }, [player, closeAllPanels, hideControls]);

    const handleTogglePlayPause = useCallback(() => {
        player.togglePlayPause();
        showControls();
        scheduleAutoHide();
    }, [player, scheduleAutoHide, showControls]);

    const handleSlidingStart = useCallback(() => {
        setScrubbing(true);
        player.setIsSeeking(true);
    }, [player]);

    // The seek bar's own preview bubble is the readout; no centre pill while scrubbing it.
    const handleSliderChange = useCallback((val: number) => {
        gestures.sharedValues.seekTime.value = val;
        player.previewSeek(val);
    }, [player, gestures]);

    const handleSliderChangeComplete = useCallback((val: number) => {
        player.commitSeek(val);
        hud.hideSeekHUD();
        setScrubbing(false);
        showControls();
    }, [player, hud, showControls]);

    // Jump handlers
    const handleJumpBackward = useCallback(() => {
        // If HUD is already showing seek, use its value as base for accumulation
        const isCurrentlySeeking = hud.state.seek.show;
        const baseTime = isCurrentlySeeking
            ? gestures.sharedValues.seekTime.value
            : player.currentTimeRef.current;

        const seekTime = seekDuration || 30;
        const newTime = Math.max(0, baseTime - seekTime);

        // Set start time for difference display - false means don't reset if already seeking
        hud.setSeekStartTime(player.currentTimeRef.current, false);

        // Nothing is shown until the seek is accepted. Before the duration is known the
        // clamp above collapses to 0 and the seek is dropped, so announcing it would
        // display a jump to the start that never happens.
        if (!player.commitSeek(newTime)) {
            return;
        }
        gestures.sharedValues.seekTime.value = newTime;
        // Live: the seek bar already reads the time behind live; the HUD would show a clock time.
        if (!player.state.isLive) { hud.showSeekHUD(newTime, 'backward', null, false); }
        showControls();
        scheduleAutoHide();
    }, [player, hud, gestures, seekDuration, scheduleAutoHide, showControls]);

    const handleJumpForward = useCallback(() => {
        // If HUD is already showing seek, use its value as base for accumulation
        const isCurrentlySeeking = hud.state.seek.show;
        const baseTime = isCurrentlySeeking
            ? gestures.sharedValues.seekTime.value
            : player.currentTimeRef.current;

        const seekTime = seekDuration || 30;
        const newTime = Math.min(player.state.duration, baseTime + seekTime);

        // Set start time for difference display - false means don't reset if already seeking
        hud.setSeekStartTime(player.currentTimeRef.current, false);

        // See handleJumpBackward: no HUD until the seek is accepted.
        if (!player.commitSeek(newTime)) {
            return;
        }
        gestures.sharedValues.seekTime.value = newTime;
        // Live: the seek bar already reads the time behind live; the HUD would show a clock time.
        if (!player.state.isLive) { hud.showSeekHUD(newTime, 'forward', null, false); }
        showControls();
        scheduleAutoHide();
    }, [player, hud, gestures, seekDuration, scheduleAutoHide, showControls]);

    // ========================================================================
    // QUICK SETTINGS HANDLERS (Memoized)
    // ========================================================================

    const handleQSClose = useCallback(() => closePanel('quickSettings'), [closePanel]);
    // openPanel closes the Playback panel; these remember where to go back to.
    const openFromPlayback = useCallback((panel: 'playlist' | 'audioSelector' | 'subtitleSelector' | 'bookmarkPanel' | 'chapterPanel') => {
        setOpenedFromPlayback(true);
        openPanel(panel);
    }, [openPanel]);
    const handleQSOpenPlaylist = useCallback(() => openFromPlayback('playlist'), [openFromPlayback]);
    const handleQSOpenAudio = useCallback(() => openFromPlayback('audioSelector'), [openFromPlayback]);
    const handleQSOpenSubtitle = useCallback(() => openFromPlayback('subtitleSelector'), [openFromPlayback]);
    const handleQSOpenBookmarkPanel = useCallback(() => openFromPlayback('bookmarkPanel'), [openFromPlayback]);
    const handleQSOpenChapterPanel = useCallback(() => openFromPlayback('chapterPanel'), [openFromPlayback]);

    // ========================================================================
    // MEMOIZED CONTROL HANDLERS (Optimization)
    // ========================================================================

    const handleToggleAudio = useCallback(() => {
        setOpenedFromPlayback(false);
        openPanel('audioSelector');
    }, [openPanel]);

    const handleToggleSubtitle = useCallback(() => {
        setOpenedFromPlayback(false);
        openPanel('subtitleSelector');
    }, [openPanel]);

    const handleDownload = useCallback(() => {
        if (!tgSave) {
            TelegramService.save(videoPath, { name: displayTitle.title, duration: player.state.duration }).catch(() => {});
            return;
        }
        confirmUnsave(videoPath, tgSave.state === 'saved');
    }, [tgSave, videoPath, displayTitle.title, player.state.duration]);

    const handleAddBookmark = useCallback(() => {
        bookmarksHook.addBookmark();
        scheduleAutoHide();
    }, [bookmarksHook, scheduleAutoHide]);

    const handleToggleBookmarkPanel = useCallback(() => {
        setOpenedFromPlayback(false);
        openPanel('bookmarkPanel');
    }, [openPanel]);
    const handleToggleChapterPanel = useCallback(() => {
        setOpenedFromPlayback(false);
        openPanel('chapterPanel');
    }, [openPanel]);
    const handleTogglePlaylist = useCallback(() => {
        setOpenedFromPlayback(false);
        openPanel('playlist');
    }, [openPanel]);

    const handleToggleQuickSettings = useCallback(() => openPanel('quickSettings'), [openPanel]);
    const handleBackToPlayback = useCallback(() => openPanel('quickSettings'), [openPanel]);

    // Overlay handlers, stable so a rotation (or any render) leaves the memoised panels alone.
    const handlePlaylistClose = useCallback(() => closePanel('playlist'), [closePanel]);
    const handleAudioSelectorClose = useCallback(() => closePanel('audioSelector'), [closePanel]);
    const handleSubtitleSelectorClose = useCallback(() => closePanel('subtitleSelector'), [closePanel]);
    const handleBookmarkPanelClose = useCallback(() => closePanel('bookmarkPanel'), [closePanel]);
    const handleChapterPanelClose = useCallback(() => closePanel('chapterPanel'), [closePanel]);
    const handleSyncPanelClose = useCallback(() => setSyncPanelType(null), []);
    const handleOpenSyncPanel = useCallback((type: 'audio' | 'subtitle') => {
        setSyncPanelType(type);
        closeAllPanels();
    }, [closeAllPanels]);
    const { setEqualizerPreset, setCustomEqualizerBands } = settingsHook;
    const { selectAudioTrack } = tracksHook;
    // Stable, so the audio TrackSelector's memo holds across player state changes.
    const handleSelectAudioTrack = useCallback((id: number | null) => {
        player.lastSeekAtRef.current = Date.now();
        selectAudioTrack(id);
    }, [player.lastSeekAtRef, selectAudioTrack]);
    const handleResetEqualizer = useCallback(() => {
        setEqualizerPreset('flat');
        setCustomEqualizerBands([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    }, [setEqualizerPreset, setCustomEqualizerBands]);
    const handleToggleShake = useCallback(() => updateSettings({ shakeEnabled: !shakeEnabled }), [updateSettings, shakeEnabled]);
    const handleResumeRestart = useCallback(() => handleResumeModalAction('restart'), [handleResumeModalAction]);
    const handleResumeRecap = useCallback(() => handleResumeModalAction('recap'), [handleResumeModalAction]);
    // Under the title (board page 4): "S1 E2 · 1080p · HDR · 5.1 · English · Torrentio"; a file on
    // the device names its folder where an addon would be.
    const playingAudio = tracksHook.audioTracks.find(t => t.id === tracksHook.selectedAudioTrackId);
    const infoLine = joinMeta(
        displayTitle.detail,
        picture.quality,
        picture.hdr && 'HDR',
        (playingAudio?.channels ?? 0) > 2 && CHANNELS[playingAudio!.channels!],
        playingAudio?.language && playingAudio.language !== 'und' && languageName(playingAudio.language),
        addon ? addon.addonName : albumName,
    );
    const handleRecapStartOver = useCallback(() => {
        closeRecap();
        handleResumeModalAction('restart');
    }, [closeRecap, handleResumeModalAction]);

    // The panel shows the value; the hold chip is for the hold gesture.
    const handlePlaybackRateChange = useCallback((rate: number) => {
        setTemporaryHoldRate(null);
        setBasePlaybackRate(rate);
    }, []);

    const handleToggleBackgroundPlay = useCallback(() => {
        settingsHook.toggleBackgroundPlay();
        showControls();
        scheduleAutoHide();
    }, [settingsHook, scheduleAutoHide, showControls]);

    // ========================================================================
    // PLAYLIST NAVIGATION
    // ========================================================================

    // The folder's videos, unless the opening app sent its own video_list.
    const { videos: folderVideos } = useAlbumVideos(externalVideos ? null : albumName || null, routeBucketId, videoSort);
    const albumVideos = externalVideos ?? folderVideos;

    // Find current video index in playlist
    const currentVideoIndex = useMemo(() => {
        return albumVideos.findIndex(v => v.path === videoPath);
    }, [albumVideos, videoPath]);

    // Calculate if we have prev/next videos. A stream has no folder to step through, only
    // the list an opening app sent with it.
    const canStep = !isNetworkStream || !!externalVideos;
    const hasPrevious = canStep && currentVideoIndex > 0;
    // An addon show's next episode (docs/addons.md 8.2) takes the folder's place.
    const addonNext = useAddonNext(addon);
    const hasNext = !!addonNext || (canStep && currentVideoIndex >= 0 && currentVideoIndex < albumVideos.length - 1);
    const nextItem = addonNext
        ? { name: addonNext.name, path: addonNext.path, image: addonNext.video.thumbnail ?? addonNext.meta.background }
        : albumVideos[currentVideoIndex + 1];

    // Back to the title page with its source sheet open: Choose another source, a source that
    // isn't ready, or a next episode without last time's source. Replaces the player when the
    // title page isn't under it.
    const appNavigation = navigation as unknown as NativeStackNavigationProp<AppStackParamList>;
    const chooseSource = useCallback((videoId: string, notice?: 'notReady' | 'failed') => {
        if (!addon) { return; }
        trace('play', `back to the source list${notice ? ` (${notice})` : ''}`);
        appNavigation.popTo('Title', { type: addon.type, id: addon.metaId, sheet: { videoId, notice, at: Date.now() } }, { merge: true });
    }, [addon, appNavigation]);
    // A source that fails to start (docs/ux-overhaul.md §6): an error, not ready, or no data at all for
    // 15 s (the player's `addon_no_data`; a slow one keeps loading). The next ranked source plays from the same
    // place; with none left, or after MAX_TRIES, the source list. A channel's feed: at any time (8.6).
    const started = player.state.isVideoLoaded;
    const errorText = player.state.errorText;
    const { downloadBpsRef, durationShared } = player;
    // The link's speed, logged only. Never a reason to switch: 10 s in, the reading still carries the
    // connection's setup and reads low while the video plays fine. Only real stalls ask (Keeps buffering).
    useEffect(() => {
        if (!addon || isChannel(addon) || !started) { return; }
        // No reading yet (paused under Continue watching: no progress ticks): decide when one comes.
        let poll: ReturnType<typeof setInterval> | undefined;
        const check = () => {
            if (!downloadBpsRef.current) { return false; }
            clearInterval(poll);
            trace('speed', `10s into playing: link reads ${mbps(downloadBpsRef.current)}, the video needs ${addon.bytes && durationShared.value ? mbps((addon.bytes / durationShared.value) * 1.2) : '?'} (with 20% spare)`);
            return true;
        };
        const id = setTimeout(() => { if (!check()) { poll = setInterval(check, 1000); } }, SPEED_CHECK_MS);
        return () => { clearTimeout(id); clearInterval(poll); };
    }, [addon, started, durationShared, downloadBpsRef]);
    const why: FailReason | null = errorText === 'addon_not_ready' ? 'notReady' : errorText === 'addon_no_data' ? 'noFrame' : errorText ? 'error' : null;
    useEffect(() => { if (errorText) { trace('play', `player error shown: ${errorText} (${started ? 'mid-film' : 'before it started'})`); } }, [errorText, started]);
    // The loading screen leaves only when JS hears the start: log each stretch the JS thread was
    // stuck while the video opens (to 10 s after it started), to find what holds it up.
    useEffect(() => {
        let last = Date.now();
        const id = setInterval(() => {
            const late = Date.now() - last - 100;
            if (late > 250) { trace('play', `JS thread stuck ${late}ms`); }
            last = Date.now();
        }, 100);
        const stop = started ? setTimeout(() => clearInterval(id), 10_000) : undefined;
        return () => { clearInterval(id); clearTimeout(stop); };
    }, [started]);
    // Sampling profile of the start: on at mount, saved 12 s after it started (or on leaving).
    const profiling = useRef(true);
    const stopProfile = useCallback(() => { if (profiling.current) { profiling.current = false; jsProfile(false); } }, []);
    useEffect(() => { jsProfile(true); return stopProfile; }, [stopProfile]);
    useEffect(() => {
        if (!started) { return; }
        const id = setTimeout(stopProfile, 12_000);
        return () => clearTimeout(id);
    }, [started, stopProfile]);
    useEffect(() => {
        if (started) {
            trace('play', `STARTED${short(videoPath)} at ${Math.round(player.currentTimeRef.current)}s after ${Math.round((Date.now() - openedAt.current) / 100) / 10}s`);
            const t = timeline.current, now = Math.round(performance.now());
            if (t.ready) {
                trace('play', `open timeline: ${t.tap ? `tap to mount ${Math.round(t.mount - t.tap)} ms, ` : ''}mount to source ready ${Math.round(t.ready - t.mount)} ms, ready to first frame ${now - Math.round(t.ready)} ms, total ${now - Math.round(t.tap || t.mount)} ms`);
                t.ready = 0;
            }
        }
    }, [started, videoPath, player.currentTimeRef]);
    useEffect(() => {
        if (!why) { return; }
        if (errorText === 'source_no_ranges') { markNoSeek(videoPath); }
        // PixelDrain-style limits (native `source_host_limited@host`): every link on that server waits.
        const host = errorText?.startsWith(HOST_LIMITED) ? errorText.slice(HOST_LIMITED.length) : undefined;
        // It played a minute first (a link expiring mid-film): it worked; the link itself waits now.
        if (ranAMinuteNow()) { noteOutcome(true); markFailed(videoPath, network().kind, host); } else { noteOutcome(false, host); }
    }, [why, errorText, videoPath, noteOutcome, ranAMinuteNow]);
    // Mid-film an error keeps its card: another source could change the audio or subtitles.
    const atStart = !!addon && !!why && (!started || isChannel(addon));
    // Backups as of the failure: the slower addons may have answered since it started.
    // The film's own length when known, so the backups' fit isn't judged at a guessed 120 / 45 min.
    const everyBackup = useCallback((p: RouteParams) => (addon ? withAllBackups(p, allAnswers(p.videoPath),
        rankContext({ type: addon.type, id: addon.metaId, runtime: durationShared.value > 0 ? `${Math.round(durationShared.value / 60)} min` : addon.runtime }))
        : p), [addon, durationShared]);
    // Up next's pick plays as soon as last time's addon answers: when it fails before the slower
    // addons have, their sources are its backups. Each answer while nothing is left to try looks again.
    const [answersSeen, setAnswersSeen] = React.useState(0);
    const params = useMemo(() => (why ? everyBackup(route.params) : route.params),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [why, everyBackup, route.params, answersSeen]);
    // A refused link may be old (HdHub hands out links past their expiry): ask its addon once more for
    // the same file before moving on, mid-film too (the next player opens at the place). Once per
    // link, so a fresh link refused too moves on. Not for a server's own limit: asking again won't help.
    const refused = !!why && errorText === 'ERROR_CODE_IO_BAD_HTTP_STATUS' && !!addon && !isChannel(addon)
        && Date.now() - (askedAgain.get(fileKey(addon)) ?? 0) > ASK_AGAIN_MS;
    const [asking, setAsking] = React.useState(false);
    const refreshing = refused || asking;
    refreshingRef.current = refreshing; // eslint-disable-line react-hooks/refs
    // Cancelled only when this player closes: `refused` turns false as soon as the ask starts.
    const freshAbort = useRef(new AbortController());
    useEffect(() => () => freshAbort.current.abort(), []);
    useEffect(() => {
        if (!refused || !addon) { return; }
        askedAgain.set(fileKey(addon), Date.now());
        setAsking(true);
        AddonService.fresh(addon.type, addon.metaId, addon.videoId, addon.addonId, freshAbort.current.signal).then(streams => {
            const s = sameFile(streams, addon, videoPath);
            trace('play', s ? `refused: fresh link from ${addon.addonName} ${short(s.url)}` : `refused: no fresh link from ${addon.addonName}`);
            if (s) { hopToRef.current(refreshedParams(route.params, s)); } else { setAsking(false); }
        }, () => setAsking(false));
        // Once, when the refusal comes.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refused]);
    // Backups known not to play now are passed over: tested dead or refused since, or on the server
    // that just said it is past its limit (its links wait; the record of it lands after this render).
    const hop = useMemo(() => {
        if (!atStart || !why || refreshing) { return null; }
        const checked = checkedLinks(network().kind);
        const limited = errorText?.startsWith(HOST_LIMITED) ? errorText.slice(HOST_LIMITED.length) : undefined;
        return fallbackParams(params, why, url => checked.get(url)?.ok === false || (!!limited && hostOf(url).replace(/:\d+$/, '') === limited));
    }, [atStart, why, params, refreshing, errorText]);
    // Resuming last time's copy (it may be the copy the user prefers): when it fails or shows no
    // picture for 10 s, the Resuming screen asks before switching (board "Resume: when the last
    // source fails"). A slow copy sat 40 s+ on "Taking longer than expected" (2026-12-09).
    const resumingLast = !!addon && !isChannel(addon) && lastCopy && !noResume && (resumePosition ?? 0) > 15 && (addon.tries?.n ?? 1) === 1;
    const stuck = useAfter(resumingLast && !started && !errorText, LONG_STALL_MS);
    const askNext = useMemo(() => {
        if (!resumingLast || started) { return null; }
        if (hop) { return hop; }
        if (!stuck) { return null; }
        const checked = checkedLinks(network().kind);
        return fallbackParams(everyBackup(route.params), 'slow', url => checked.get(url)?.ok === false);
    }, [resumingLast, started, hop, stuck, everyBackup, route.params]);
    // Once: this player is on its way out, and callbacks changing meanwhile must not hop twice.
    const hopped = useRef(false);
    const hopTo = useCallback((next: RouteParams) => {
        if (hopped.current) { return; }
        hopped.current = true;
        savePlaybackProgress(false, true); // the place the next player opens at, credits included
        appNavigation.replace('VideoPlayer', { ...next, carry: carryRef.current, fromPip: isInPipMode } as AppStackParamList['VideoPlayer']);
    }, [savePlaybackProgress, appNavigation, isInPipMode]);
    // Before switching, a notice says what happened. "Try the next source by itself" on: the next
    // plays after a countdown; off: it waits for Play next source.
    const autoNext = useAddonStore(s => s.autoNextSource);
    const hopToRef = useRef(hopTo);
    useEffect(() => { hopToRef.current = hopTo; }, [hopTo]);
    const [left, setLeft] = React.useState<number | null>(null);
    const instant = errorText === 'ERROR_CODE_IO_BAD_HTTP_STATUS' || !!errorText?.startsWith(HOST_LIMITED);
    useEffect(() => {
        if (!hop) { return; }
        if (__DEV__) { console.log(`[Addons] Source failed (${hop.addon?.tries?.why}), next: try ${hop.addon?.tries?.n} of ${hop.addon?.tries?.of}`); }
        if (!autoNext || resumingLast) { return; }
        // Refused (an HTTP error, a server's limit): nothing to read in a countdown, the next goes now.
        // Three refusals in a row took 77 s to play anything (2026-12-07).
        if (instant) { hopToRef.current(hop); return; }
        let n = SWITCH_DELAY_S;
        const id = setInterval(() => {
            n -= 1;
            if (n > 0) { setLeft(n); return; }
            clearInterval(id);
            hopToRef.current(hop);
        }, 1000);
        return () => { clearInterval(id); setLeft(null); };
    }, [hop, autoNext, instant, resumingLast]);
    // The error card's "Try instead": the next source left (board page 2).
    const instead = hop ? undefined : params.addon?.fallback?.[0];
    const switching = hop?.addon?.tries && !resumingLast ? switchText(hop.addon, autoNext ? left ?? SWITCH_DELAY_S : undefined) : null;
    const waitingForBackups = atStart && !hop && !!allAnswers(videoPath)?.some(a => a.state === 'loading');
    useEffect(() => (waitingForBackups ? onAnswers(() => setAnswersSeen(n => n + 1)) : undefined), [waitingForBackups]);
    // Nothing left to try: the list, saying why.
    const tried = (addon?.tries?.n ?? 1) > 1;
    const giveUp = atStart && !hop && !refreshing && !waitingForBackups && (tried || why === 'notReady');
    useEffect(() => {
        if (giveUp && addon) { chooseSource(addon.videoId, tried ? 'failed' : 'notReady'); }
    }, [giveUp, addon, tried, chooseSource]);
    // Never black while it loads (board page 2): the picture, the title and what is loading, after a
    // moment (a local file opens before it would show). After 8 s an addon play offers All sources.
    const loading = (!started && !errorText && !giveUp) || refreshing;
    // Loading again (a refreshed link): the loading screen shows in full again.
    useEffect(() => { if (loading) { coverHidden.value = false; } }, [loading, coverHidden]);
    // Before the first frame there is nothing to seek, zoom or speed up: swipes would only bring up the controls.
    const noGesture = useMemo(() => Gesture.Tap().enabled(false), []);
    // Where the video was when an error came: "continue watching from 4:53" (the sending app closed).
    const [stoppedAt, setStoppedAt] = React.useState<string>();
    const { currentTimeRef } = player;
    useEffect(() => { if (errorText) { setStoppedAt(formatTime(currentTimeRef.current)); } }, [errorText, currentTimeRef]);
    // An addon play comes from a screen that drew this already (the film page, Resuming): at once.
    const waitShown = useAfter(loading, 400) || (loading && !!addon);
    const waitSlow = useAfter(loading, SLOW_MS);
    // Choose another source, Cancel: within 2 minutes that says this one didn't do (§5).
    const openedAt = useRef(0);
    useEffect(() => { openedAt.current = Date.now(); }, []);
    const switchSource = useCallback(() => {
        if (!addon) { return; }
        // Leaving a slow load isn't the source failing: only once it played.
        if (started && Date.now() - openedAt.current < SWITCHED_MS) { noteOutcome(false); }
        trace('play', `user chose another source after ${Math.round((Date.now() - openedAt.current) / 1000)}s (${started ? 'playing' : 'still loading'})`);
        chooseSource(addon.videoId);
    }, [addon, started, noteOutcome, chooseSource]);

    // Mid-film (§6): after 2 stalls in 5 minutes or one over 10 s, offer a faster source, once a
    // play. Never switches by itself.
    const [bufferAsk, setBufferAsk] = React.useState<'ask' | 'done' | null>(null);
    const stallStarts = useRef<number[]>([]);
    const { lastSeekAtRef } = player;
    // The player re-opening the video (a colour switch on HDR, or one not yet armed): that wait
    // is the reload's, not the line's, until it plays again.
    const reopening = useRef(false);
    const onReopen = useCallback(() => { if (started) { reopening.current = true; } }, [started]);
    useEffect(() => { if (!player.state.isBuffering) { reopening.current = false; } }, [player.state.isBuffering]);
    const stalled = !!addon && !isChannel(addon) && started && player.state.isBuffering && !player.state.isSeeking && !player.state.paused && !bufferAsk;
    useEffect(() => {
        if (!stalled) { return; }
        const now = Date.now();
        if (now < lastSeekAtRef.current + SEEK_GRACE_MS) { trace('play', 'buffering right after a seek: not a stall'); return; }
        if (reopening.current) { trace('play', 'buffering while the video re-opens: not a stall'); return; }
        stallStarts.current = [...stallStarts.current, now];
        trace('play', `STALL mid-film (#${stallStarts.current.length}; ${stallStarts.current.filter(t => now - t < 300_000).length} in 5 min) link reads ${mbps(downloadBpsRef.current)}`);
        if (keepsBuffering(stallStarts.current, now)) { trace('play', 'two stalls in 5 min: offering a smoother source'); setBufferAsk('ask'); return; }
        // A seek or double-tap meanwhile: the wait is now the seek's, not this stall's.
        const seekMark = lastSeekAtRef.current;
        const t0 = Date.now();
        const id = setTimeout(() => {
            if (lastSeekAtRef.current === seekMark) { trace('play', 'stall over 10 s: offering a smoother source'); setBufferAsk('ask'); } else { trace('play', 'stall timer cancelled: user seeked'); }
        }, LONG_STALL_MS);
        return () => { clearTimeout(id); if (Date.now() - t0 < LONG_STALL_MS) { trace('play', `stall ended after ${Date.now() - t0}ms`); } };
    }, [stalled, lastSeekAtRef, downloadBpsRef]);
    // The card names the smoother source it would switch to (board page 2), chosen as it shows.
    const [smoother, setSmoother] = React.useState<typeof route.params | null>(null);
    useEffect(() => {
        if (bufferAsk !== 'ask') { return; }
        // No usual speed yet: a guess would blame the server; fit what this link carries.
        // Every addon's sources, not only those that had answered when it started (a resume, Up next).
        setSmoother(fasterParams(everyBackup(route.params), downloadBpsRef.current, durationShared.value, PlayRecord.speed(network().kind) ?? 0));
        const id = setTimeout(() => setBufferAsk('done'), BUFFER_PROMPT_MS);
        return () => clearTimeout(id);
    }, [bufferAsk, route.params, downloadBpsRef, durationShared, everyBackup]);
    const switchFaster = useCallback(() => {
        trace('play', `user pressed Switch${smoother ? '' : ' (nothing smoother: the list)'}`);
        setBufferAsk('done');
        if (!smoother) { switchSource(); return; }
        if (Date.now() - openedAt.current < SWITCHED_MS) { noteOutcome(false); }
        hopTo(smoother);
    }, [smoother, switchSource, noteOutcome, hopTo]);

    // Up next starts looking for the next episode's source, so Play rarely waits.
    const advancing = useRef(false);
    const handleAddonNext = useCallback(() => {
        if (!addonNext || advancing.current) { return; }
        advancing.current = true;
        closeAllPanels();
        showToastRef.current('Finding a source for the next episode');
        addonNext.find().then(found => {
            if (!isMounted.current) { return; }
            if (found) {
                appNavigation.replace('VideoPlayer', {
                    // Its fallbacks: the rest of what the addons have answered so far, ranked (§6).
                    ...playerParams(addonNext.meta, addonNext.video, found.source,
                        nextSources(found.answers, found.source, rankContext(addonNext.meta))),
                    carry: carryRef.current,
                    fromPip: isInPipMode,
                } as AppStackParamList['VideoPlayer']);
            } else {
                chooseSource(addonNext.video.id);
            }
        }, () => {
            // The search failed: the list, where Retry and every source are.
            if (isMounted.current) { advancing.current = false; chooseSource(addonNext.video.id); }
        });
    }, [addonNext, appNavigation, chooseSource, closeAllPanels, isInPipMode]);

    const handlePrevious = useCallback(() => {
        if (!hasPrevious) {return;}
        const prevVideo = albumVideos[currentVideoIndex - 1];
        if (prevVideo) {
            closeAllPanels();
            navigation.replace('VideoPlayer', {
                videoPath: prevVideo.path,
                videoName: prevVideo.name,
                albumName: albumName || undefined,
                bucketId: routeBucketId || prevVideo.bucketId,
                playMode: playMode,
                playAll,
                videoSort,
                carry: carryRef.current,
                fromPip: isInPipMode,
                previous: true,
                ...externalListParams,
            });
        }
    }, [hasPrevious, albumVideos, currentVideoIndex, navigation, albumName, routeBucketId, playMode, playAll, videoSort, isInPipMode, closeAllPanels, externalListParams]);

    const handleNext = useCallback(() => {
        if (addonNext) { handleAddonNext(); return; }
        if (!hasNext) {return;}
        const nextVideo = albumVideos[currentVideoIndex + 1];
        if (nextVideo) {
            closeAllPanels();
            navigation.replace('VideoPlayer', {
                videoPath: nextVideo.path,
                videoName: nextVideo.name,
                albumName: albumName || undefined,
                bucketId: routeBucketId || nextVideo.bucketId,
                playMode: playMode,
                playAll,
                videoSort,
                carry: carryRef.current,
                fromPip: isInPipMode,
                ...externalListParams,
            });
        }
    }, [hasNext, albumVideos, currentVideoIndex, navigation, albumName, routeBucketId, playMode, playAll, videoSort, isInPipMode, closeAllPanels, externalListParams, addonNext, handleAddonNext]);

    const handleShakeAction = useCallback(() => {
        if (shakeAction === 'play_pause') {
            handleTogglePlayPause();
            return;
        }
        if (shakeAction === 'next') {
            if (hasNext) { handleNext(); }
            return;
        }
        if (shakeAction === 'previous') {
            if (hasPrevious) { handlePrevious(); }
            return;
        }
        if (shakeAction === 'seek_forward') {
            handleJumpForward();
            return;
        }
        if (shakeAction === 'seek_backward') {
            handleJumpBackward();
        }
    }, [
        shakeAction,
        handleTogglePlayPause,
        handleNext,
        handlePrevious,
        handleJumpForward,
        handleJumpBackward,
        hasNext,
        hasPrevious,
    ]);

    // "Up next" once the credits start, or the video ends: with autoplay, a countdown that plays
    // it; without, just the name and a button. It belongs to that end only: anything that takes
    // this video back out of it (Play after the end, a seek before the credits) drops it, so a
    // later end can't bring an old countdown back. ✕ in the credits watches them; the end
    // offers it again.
    const [upNext, setUpNext] = React.useState<{ autoplay: boolean } | null>(null);
    const [inCredits, setInCredits] = React.useState(false);
    const atEnd = player.state.playerStopped || inCredits;
    const upNextShown = upNext !== null && atEnd && hasNext;
    // "End of video" sleep stops at the end, and Repeat plays this one again (native loops, so
    // only the credits could get here): neither hands over to the next.
    const offerUpNext = hasNext && settingsHook.settings.sleepTimer !== -1 && !settingsHook.settings.repeat;
    const upNextAutoplay = Boolean(autoPlayNext || playAll);
    useEffect(() => {
        if (!atEnd) { setUpNext(null); }
    }, [atEnd]);
    useEffect(() => {
        if (upNextShown) { addonNext?.find(); }
    }, [upNextShown, addonNext]);
    useEffect(() => {
        if (inCredits && offerUpNext) { setUpNext({ autoplay: upNextAutoplay }); }
        // Only on reaching the credits, not when a setting changes in them.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [inCredits]);
    // Stable: the video view keeps its first onProgress (it doesn't re-render for handlers).
    const creditsAtRef = useRef(creditsAt);
    creditsAtRef.current = creditsAt;

    // "Skip intro" / "Skip recap" while a chapter named for one plays: on its own for the
    // first seconds, then only with the controls, so it doesn't sit over an opening.
    const skips = useMemo(() => findSkips(chapters, player.state.duration), [chapters, player.state.duration]);
    const skipsRef = useRef(skips);
    skipsRef.current = skips;
    const [skipIndex, setSkipIndex] = React.useState(-1);
    const [skipEarly, setSkipEarly] = React.useState(false);
    // ✕ on Skip intro / recap: that chapter plays on without the prompt.
    const [skipClosed, setSkipClosed] = React.useState(-1);
    useEffect(() => { setSkipClosed(-1); }, [skips]);

    const handlePlayerProgress = player.handleProgress;
    const handleProgress = useCallback((data: PlayerProgressData) => {
        handlePlayerProgress(data);
        const t = (data.currentTime ?? 0) / 1000;
        const at = creditsAtRef.current;
        setInCredits(at !== null && t >= at);
        const i = skipIndexAt(skipsRef.current, t);
        setSkipIndex(i);
        setSkipEarly(i >= 0 && t < skipsRef.current[i].start + SKIP_PROMPT_SECONDS);
    }, [handlePlayerProgress]);

    // Paused in the credits holds the countdown; Play starts it over. Unmounting (Back, PiP
    // closed) clears it, so leaving never plays the next video.
    const held = inCredits && !player.state.playerStopped && player.state.paused;
    const countdown = upNextShown && upNext.autoplay && !held;
    const [upNextEndsAt, setUpNextEndsAt] = React.useState<number | null>(null);
    useEffect(() => {
        setUpNextEndsAt(countdown ? Date.now() + UP_NEXT_COUNTDOWN_MS : null);
    }, [countdown]);
    useEffect(() => {
        if (upNextEndsAt === null) { return; }
        const timer = setTimeout(handleNext, upNextEndsAt - Date.now());
        return () => clearTimeout(timer);
    }, [upNextEndsAt, handleNext]);

    const handleVideoEnd = useCallback(() => {
        player.handleEnd();
        // "End of video" sleep has already left the player.
        if (!offerUpNext) { return; }
        // Already counting down from the credits: the end doesn't restart it.
        setUpNext((current) => current ?? { autoplay: upNextAutoplay });
    }, [player, offerUpNext, upNextAutoplay]);

    // A file that breaks in its last stretch (a damaged tail in the credits) has been watched:
    // end it like the real end, so the next episode follows instead of an error card.
    const handleErrorOrEnd = useCallback((e: any) => {
        const duration = player.state.duration;
        const left = duration - player.currentTimeRef.current;
        // Not live: a live window's "end" is now, so every feed error read as the end of the film.
        if (!player.state.isLive && duration > 0 && left < Math.max(60, duration * 0.03)) {
            trace('play', `error ${Math.round(left)}s before the end: treated as the end`);
            handleVideoEnd();
            return;
        }
        handlePlayerError(e);
    }, [player, handleVideoEnd, handlePlayerError]);

    // ========================================================================
    // LIFECYCLE EFFECTS
    // ========================================================================

    // Update insets ref when controls are visible
    useEffect(() => {
        if (ui.state.controlsVisible && !ui.state.quickSettingsOpen) {
            controlsInsetsRef.current = insets;
        }
    }, [insets, ui.state.controlsVisible, ui.state.quickSettingsOpen]);

    // App state handling - respect background play setting
    useEffect(() => {
        const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
            const wasBackgrounded = appStateRef.current === 'background' || appStateRef.current === 'inactive';

            if (nextState === 'active' && wasBackgrounded && !isInPipMode) {
                const brightnessToRestore = brightnessRef.current;
                if (brightnessToRestore !== undefined) {
                    BrightnessModule?.setBrightness(brightnessToRestore, playerActivity);
                }
            }

            if (nextState === 'background' || nextState === 'inactive') {
                // We rely on the native player's onHostPause to handle background behavior.
                // But we MUST save progress synchronously here to prevent data loss if app is killed.
                forceSave();
            }

            appStateRef.current = nextState;
        });
        return () => subscription.remove();
    }, [forceSave, isInPipMode, playerActivity]);

    // Increment view count on first play
    useEffect(() => {
        if (keepsHistory && player.state.isPlaying && !hasIncrementedView.current && historyPath && videoName) {
            // An app link's headers and secure flag go with it, for Recents to open it again. An
            // addon play keeps its title and episode instead: the headers belong to the source.
            const link = addon ? { addon: storedContext(addon) }
                : external?.headers || external?.secureUri ? { headers: external.headers, secureUri: external.secureUri } : undefined;
            incrementViewCount(historyPath, videoName, contentUri, undefined, link);
            hasIncrementedView.current = true;
        }
    }, [keepsHistory, player.state.isPlaying, historyPath, videoName, contentUri, incrementViewCount, external, addon]);

    // Periodic progress save, plus one on pause -- which is where the interval's cleanup
    // runs, and the moment the position is worth keeping. The interval itself only has to
    // cover the app being killed outright mid-playback.
    useEffect(() => {
        if (!player.state.isPlaying || !videoPath || !videoName) {return;}

        const intervalId = setInterval(() => {
            savePlaybackProgress();
        }, PLAYER_CONSTANTS.PROGRESS_SAVE_INTERVAL_MS);

        return () => {
            clearInterval(intervalId);
            savePlaybackProgress();
        };
    }, [player.state.isPlaying, videoPath, videoName, savePlaybackProgress]);

    // Cleanup on unmount
    useEffect(() => {
        return () => exitPlayerRef.current();
    }, []);

    // Set orientation immediately on mount (avoid waiting for nav transition). A rotation
    // lock carried from the previous video holds; the toggle handles changes after that.
    useEffect(() => {
        // Released in exitPlayer, which knows whether another player is taking over.
        if (orientationLocked || ui.state.locked) { VideoOrientationService.disableAuto(playerActivity); } else { VideoOrientationService.enableAuto(playerActivity); }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- mount only
    }, []);

    // Back button handler
    useEffect(() => {
        const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
            // Both Activities share this runtime, so a Back pressed in the library while this
            // video is in PiP or playing behind it reaches this handler first. It is not ours.
            if (isInPipMode) { return false; }
            const front = currentActivityName();
            if (isExternalOpen && front !== undefined && front !== 'VideoPlayerActivity') {
                return false;
            }
            // Panels, the sync panel and Recap are all views in this window,
            // not Modals, so Back closes them here, topmost first. An open panel with a back
            // arrow (a sub-page, or opened from Playback) steps back like the arrow does.
            if (recapVisible) { closeRecap(); return true; }
            if (syncPanelType) { setSyncPanelType(null); return true; }
            if (anyPanelOpen(ui.state) && panelBack.current) { panelBack.current(); return true; }
            if (anyPanelOpen(ui.state)) { closeAllPanels(); return true; }
            // TV: Up next holds the remote's focus, and the controls go before the video does.
            if (IS_TV && upNextShown) { setUpNext(null); return true; }
            if (IS_TV && bufferAsk === 'ask') { setBufferAsk('done'); return true; }
            if (IS_TV && ui.state.controlsVisible && !ui.state.locked) { hideControls(); return true; }
            // Locked: Back (and the edge swipe) must not leave the video; show how to unlock.
            if (ui.state.locked) { ui.showLockIconTemporarily(); return true; }
            // TV: a Back right after the controls hid (Back or timer) is the same press; it must not exit.
            if (IS_TV && Date.now() - ui.controlsHiddenAtRef.current < 1000) { return true; }
            handleGoBack();
            return true;
        });
        return () => backHandler.remove();
    }, [
        handleGoBack, isInPipMode, isExternalOpen, syncPanelType, closeAllPanels, ui.state, recapVisible,
        closeRecap, upNextShown, hideControls, ui.showLockIconTemporarily, ui.controlsHiddenAtRef, bufferAsk,
    ]);

    // Navigation beforeRemove
    useEffect(() => {
        const unsubscribe = navigation.addListener('beforeRemove', e => exitPlayer(e.data.action.type === 'REPLACE'));
        return unsubscribe;
    }, [navigation, exitPlayer]);

    // Controls only auto-hide while playing and not scrubbing.
    const displayPaused = player.state.paused || recapVisible;
    const controlsShown = ui.state.controlsVisible && !ui.state.locked;
    const { setAutoHideBlocked } = ui;
    useEffect(() => {
        setAutoHideBlocked(displayPaused || scrubbing);
    }, [displayPaused, scrubbing, setAutoHideBlocked]);

    // ========================================================================
    // TV REMOTE
    // ========================================================================

    const screenRef = useRef<HostInstance>(null);
    const playButtonRef = useRef<HostInstance>(null);
    const seekBarRef = useRef<HostInstance>(null);

    // Left / Right (and fast forward / rewind) scrub the way a swipe does: the seek bar shows in
    // its scrubbing state, frames follow, and the seek lands on release.
    const tvSeekRef = useRef<{ target: number; linger: ReturnType<typeof setTimeout> | null } | null>(null);
    useEffect(() => () => { if (tvSeekRef.current?.linger) { clearTimeout(tvSeekRef.current.linger); } }, []);
    const tvSeekStep = (direction: 1 | -1, repeat: number) => {
        const duration = player.state.duration;
        if (duration <= 0) { return; }
        if (!player.seekableShared.value) {
            if (repeat === 0) { handleSeekRefused(); }
            return;
        }
        const { swipeSeekStart, seekTime, swipeSeeking } = gestures.sharedValues;
        let seek = tvSeekRef.current;
        if (!seek) {
            const start = player.currentTimeRef.current;
            swipeSeekStart.value = start;
            seekTime.value = start;
            swipeSeeking.value = true;
            seek = tvSeekRef.current = { target: start, linger: null };
        }
        if (seek.linger) { clearTimeout(seek.linger); seek.linger = null; }
        if (!player.isScrubbingShared.value) { player.setIsSeeking(true); }
        seek.target = tvSeekTarget(seek.target, direction, repeat, duration);
        seekTime.value = seek.target;
        player.previewSeek(seek.target);
        scheduleAutoHide();
    };
    const tvSeekEnd = () => {
        const seek = tvSeekRef.current;
        if (!seek || seek.linger) { return; }
        player.commitSeek(seek.target);
        scheduleAutoHide();
        seek.linger = setTimeout(() => {
            gestures.sharedValues.swipeSeeking.value = false;
            tvSeekRef.current = null;
        }, TV_SEEK_LINGER_MS);
    };

    const handleTvKey = (e: TvKeyEvent) => {
        if (!e.consumed) {
            // Play / pause went to the media session; moving focus keeps the controls up.
            if (e.key === 'playPause') {
                if (!controlsShown) { tvFocusHome(); }
                showControls();
            } else if (controlsShown) {
                scheduleAutoHide();
            }
            return;
        }
        const direction = e.key === 'left' || e.key === 'rewind' ? -1
            : e.key === 'right' || e.key === 'fastForward' ? 1 : 0;
        if (direction !== 0) {
            if (e.action === 'down') { tvSeekStep(direction, e.repeat); } else { tvSeekEnd(); }
            return;
        }
        if (e.action !== 'down' || e.repeat > 0) { return; }
        if (e.key === 'center' && skipEarly && !controlsShown) {
            player.commitSeek(skips[skipIndex].end);
        } else if (e.key === 'center') {
            handleTogglePlayPause();
            tvFocusHome();
        } else if (e.key === 'up' || e.key === 'info') {
            showControls();
            tvFocusHome();
        } else if (e.key === 'captions') {
            handleToggleSubtitle();
        } else if (e.key === 'audio') {
            handleToggleAudio();
        } else if (e.key === 'down') {
            showControls();
            tvFocus(seekBarRef);
        } else if (e.key === 'next' && canStep) {
            handleNext();
        } else if (e.key === 'previous' && canStep) {
            handlePrevious();
        }
    };

    useTvRemote({
        mode: !isScreenFocused || isInPipMode ? 'off' : controlsShown ? 'focus' : 'hidden',
        screenRef,
        seekBarRef,
        homeRef: playButtonRef,
        onKey: handleTvKey,
    });

    const bookmarkTimes = useMemo(() => bookmarksHook.bookmarks.map(b => b.timestamp), [bookmarksHook.bookmarks]);

    const handleCues = useCallback((event: any) => {
        // A cue list is drawn instead (a file's, an external one, or a stream's own): native's single line is not.
        if (tracksRef.current?.subtitleCues.length) {return;}
        const rawCues = event?.cues;
        if (Array.isArray(rawCues) && rawCues.length > 0) {
            const text = rawCues.map((c: any) => c.text).filter(Boolean).join('\n');
            if (text) {
                const now = player.currentTimeRef.current;
                useSubtitleCueStore.getState().setCurrentCue({
                    index: 0,
                    text,
                    startTime: now,
                    endTime: now + 2,
                });
                return;
            }
        }
        useSubtitleCueStore.getState().clearCue();
    }, [player.currentTimeRef]);

    const handleSubtitleCues = useCallback((event: { cues: Array<{ track: number; start: number; end: number; text: string }> }) => {
        tracksRef.current?.addStreamCues(event.cues);
    }, []);

    // ========================================================================
    // RENDER
    // ========================================================================

    // A slow draw holds the JS thread (the loading screen and controls wait): how long the render
    // took (to layout effects), and to the end of this screen's effects.
    React.useLayoutEffect(() => {
        const ms = Date.now() - drawAt.current;
        if (ms > 100) {
            trace('play', `player drew in ${ms}ms`);
            const now = Date.now();
            const parts: string[] = [`body ${bodyEndAt.current - drawAt.current}`];
            const add = (k: string, d: number) => { if (d >= 15) { parts.push(`${k} ${d}`); } };
            const r = renderMarks, c = commitMarks;
            if (r.length) {
                add('gap', r[0][1] - bodyEndAt.current);
                for (let i = 0; i + 1 < r.length; i++) { add(r[i][0], r[i + 1][1] - r[i][1]); }
                if (c.length) { add('commit', c[0][1] - r[r.length - 1][1]); }
            }
            for (let i = 0; i + 1 < c.length; i++) { add(c[i][0] + 'c', c[i + 1][1] - c[i][1]); }
            if (c.length) { add('tail', now - c[c.length - 1][1]); }
            trace('play', 'player parts: ' + parts.join(' | '));
            const was = whyPrev.current, changed: string[] = [];
            for (const k in whyNow) { if (!was || !Object.is(was[k], whyNow[k])) { changed.push(k); } }
            trace('play', 'player why: ' + (was ? (changed.join(' ') || '(none of the tracked)') : '(first render)'));
        }
        whyPrev.current = whyNow;
    });
    useEffect(() => {
        const ms = Date.now() - drawAt.current;
        if (ms > 150) { trace('play', `player draw + effects ${ms}ms`); }
    });
    const whyPrev = useRef<Record<string, unknown> | null>(null);
    const whyNow: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(ui.state)) { whyNow['ui.' + k] = v; }
    for (const [k, v] of Object.entries(player.state)) { whyNow['player.' + k] = v; }
    for (const [k, v] of Object.entries(settingsHook.settings)) { whyNow['settings.' + k] = v; }
    Object.entries({
        orientationLocked, scrubbing, openedFromPlayback, syncPanelType, basePlaybackRate, temporaryHoldRate, nightMode, hapticsEnabled,
        promptPosition, creditsAt, chapters, picture, cutoutRects, answersSeen, asking, left, stoppedAt, bufferAsk, smoother, upNext,
        inCredits, skipIndex, skipEarly, skipClosed, upNextEndsAt, controlsShown, loading, started, switching, askNext, waitShown,
        upNextShown, displayPaused, shouldShowBuffer, streamWaiting, bookmarkTimes, infoLine, displayTitle, effectiveInsets, download, tgSave,
        hop, refreshing, errorText,
    }).forEach(([k, v]) => { whyNow['local.' + k] = v; });
    bodyEndAt.current = Date.now(); // eslint-disable-line react-hooks/refs
    return (
        <PanelBackContext.Provider value={panelBack}>
        <View ref={screenRef} collapsable={false} style={styles.container}>
            <DrawMark n="Video" />
            {/* Video with gestures */}
            <GestureDetector gesture={loading ? noGesture : gestures.composedGesture}>
                <View style={styles.video}>
                    <AnimatedVideoView
                        ref={player.videoRef}
                        source={source}
                        paused={player.state.paused || recapVisible}
                        rate={effectivePlaybackRate}
                        muted={settingsHook.settings.muted}
                        // "End of video" sleep needs the end, which native looping never reaches.
                        repeat={settingsHook.settings.repeat && settingsHook.settings.sleepTimer !== -1}
                        // TVs draw video on a hardware plane that ignores display modes, and the GPU
                        // path that obeys them (as colour enhancement does) loses resolution: see
                        // docs/android-tv.md. Both are off on TV, whatever a stored setting says.
                        resizeMode={IS_TV ? 'contain' : settingsHook.settings.resizeMode}
                        playInBackground={settingsHook.settings.backgroundPlayEnabled}
                        pipEnabled={pipEnabled}
                        pipPresentationActive={pipPresentationActive}
                        onPipPrevious={hasPrevious ? handlePrevious : undefined}
                        onPipNext={hasNext ? handleNext : undefined}
                        videoEnhancement={!IS_TV && settingsHook.settings.videoEnhancement}
                        videoEnhancementStrength={settingsHook.settings.videoEnhancementStrength}
                        audioTrack={tracksHook.selectedAudioTrackId}
                        preferredAudioLanguage={carry?.audioTrack?.language}
                        textTrack={tracksHook.nativeTextTrackOrdinal}
                        title={videoName}
                        artist={albumName || 'Glide'}
                        animatedStyle={gestures.videoAnimatedStyle}
                        audioEqualizer={settingsHook.audioEqualizer}
                        volumeLeveler={settingsHook.settings.volumeLeveler}
                        audioDelay={settingsHook.settings.audioDelay}
                        haptics={!IS_TV && playMode === 'with-haptics' && hapticsEnabled}
                        hapticCues={hapticCues}
                        hapticPreset={hapticPreset}
                        hapticStrength={hapticStrength}
                        initialResumeSeconds={resumePosition ?? startPosition}
                        onLoad={handleLoad}
                        onProgress={handleProgress}
                        onEnd={handleVideoEnd}
                        onError={handleErrorOrEnd}
                        onBuffering={player.handleBuffering}
                        onPlaying={player.handlePlaying}
                        onPaused={player.handlePaused}
                        onStopped={player.handleStopped}
                        onSeek={player.handleSeek}
                        onLoadStart={onReopen}
                        onCues={handleCues}
                        onSubtitleCues={handleSubtitleCues}
                        onCredits={handleCredits}
                    />
                </View>
            </GestureDetector>



            <DrawMark n="Shake" />
            {shakeEnabled && !IS_TV && (
                <ShakeDetector
                    onShake={handleShakeAction}
                    shakeThreshold={shakeThreshold}
                    isLocked={ui.state.locked}
                    isSeeking={player.state.isSeeking}
                    isInPip={isInPipMode}
                    isQuickSettingsOpen={ui.state.quickSettingsOpen}
                />
            )}

            <DrawMark n="SyncPanel" />
            {/* Floating Sync Panel */}
            {!pipPresentationActive && syncPanelType && (
                <FloatingSyncPanel
                    type={syncPanelType}
                    value={syncPanelType === 'audio' ? settingsHook.settings.audioDelay : settingsHook.settings.subtitleDelay}
                    onChange={syncPanelType === 'audio' ? settingsHook.setAudioDelay : settingsHook.setSubtitleDelay}
                    ratio={syncPanelType === 'subtitle' ? settingsHook.settings.subtitleRatio : undefined}
                    onRatioChange={syncPanelType === 'subtitle' ? settingsHook.setSubtitleRatio : undefined}
                    onClose={handleSyncPanelClose}
                    subtitleCues={tracksHook.subtitleCues}
                    subtitleCuesLoading={tracksHook.subtitleCuesLoading}
                    waitsForLines={isNetworkStream && !readsFile && tracksHook.selectedSubtitleTrackIndex !== null}
                    currentTimeRef={player.currentTimeRef}
                    onAutoSync={syncPanelType === 'subtitle' ? runAutoSync : undefined}
                    autoSyncRunning={autoSyncRunning}
                />
            )}

            <DrawMark n="Bars" />
            {/* Bars follow the controls. A stack entry, so leaving restores the app's own (RootNavigator).
                None in PiP: the bars are then the library's, which React follows (GlideBaseActivity). */}
            {!isInPipMode && <SystemBars style="light" hidden={!ui.state.controlsVisible} />}

            <DrawMark n="Night" />
            {/* Night Mode Overlay - Sits between video and controls/HUD */}
            {!pipPresentationActive && nightMode && (
                <View
                    style={styles.nightMode}
                    pointerEvents="none"
                />
            )}

            <DrawMark n="Waiting" />
            {/* Loading: the picture and what is loading, under the controls (board page 2) */}
            {!pipPresentationActive && (waitShown || !!askNext) && !switching && (
                <WaitingScreen
                    instant={!!addon}
                    picture={addon?.background}
                    title={addon?.title ?? displayTitle.title}
                    source={addon ? sourceLine(addon) : undefined}
                    resuming={!noResume && (resumePosition ?? 0) > 15 ? {
                        line: [addon ? (addon.episode !== undefined ? `S${addon.season ?? 1} E${addon.episode}` : undefined) : displayTitle.detail, addon?.episodeTitle, formatTime(resumePosition ?? 0)].filter(Boolean).join(' · '),
                        progress: savedDuration ? (resumePosition ?? 0) / savedDuration : undefined,
                    } : undefined}
                    slow={waitSlow && !!addon}
                    onAllSources={addon ? switchSource : undefined}
                    onCancel={handleGoBack}
                    ask={askNext?.addon ? {
                        next: sourceName(askNext.addon),
                        onYes: () => { trace('play', `resume: user switched from last time's copy to ${sourceName(askNext.addon!)}`); hopTo(askNext); },
                        onSources: switchSource,
                    } : undefined}
                    hidden={coverHidden}
                />
            )}

            <DrawMark n="HUD" />
            {/* HUD indicators: none over the loading screen (it has no controls) */}
            {!pipPresentationActive && !loading && !askNext && (
                <VideoHUD
                    showBrightnessHUD={hud.state.brightness.show}
                    brightnessHUD={gestures.sharedValues.currentBrightness}
                    showVolumeHUD={hud.state.volume.show}
                    volumeHUD={gestures.sharedValues.currentVolume}
                    maxVolume={gestures.maxVolume}
                    showSpeedHUD={hud.state.speed.show}
                    playbackRate={effectivePlaybackRate}
                    zoomActive={hud.state.zoom.scale > 1}
                    zoomHUDScale={hud.state.zoom.scale}
                    ripple={hud.state.ripple}
                    showResizeHUD={hud.state.resize.show}
                    resizeMode={hud.state.resize.mode}
                    paused={player.state.paused}
                    controlsVisible={controlsShown}
                    topInset={effectiveInsets.top}
                />
            )}

            <DrawMark n="Controls" />
            {/* Controls - hide in PIP mode. Mounted while hidden so they can fade out. */}
            {!pipPresentationActive && (
                <PlayerControls
                    // Nothing to control before the first frame: the loading screen (board page 2, no
                    // controls) has Cancel and All sources; switching has its own buttons.
                    showControls={controlsShown && !switching && !loading}
                    title={displayTitle.title}
                    subtitle={infoLine || undefined}
                    videoEnhancement={settingsHook.settings.videoEnhancement}
                    onToggleVideoEnhancement={IS_TV ? undefined : settingsHook.toggleVideoEnhancement}
                    onBack={handleGoBack}
                    onOpenSubtitles={handleToggleSubtitle}
                    onOpenAudio={handleToggleAudio}
                    onAddBookmark={isNetworkStream ? undefined : handleAddBookmark}
                    download={download}
                    downloadPaused={tgSave?.state === 'paused'}
                    onDownload={handleDownload}
                    onOpenPlayback={handleToggleQuickSettings}
                    playbackRate={basePlaybackRate}
                    paused={displayPaused}
                    onTogglePlayPause={handleTogglePlayPause}
                    currentTime={player.currentTimeShared}
                    duration={player.durationShared}
                    currentTimeSeconds={player.currentTimeRef.current}
                    durationSeconds={player.state.duration}
                    seekPreviewTime={gestures.sharedValues.seekTime}
                    isScrubbingShared={player.isScrubbingShared}
                    seekable={player.seekableShared}
                    onSeekRefused={handleSeekRefused}
                    swipeSeeking={gestures.sharedValues.swipeSeeking}
                    swipeSeekStart={gestures.sharedValues.swipeSeekStart}
                    screenReaderEnabled={ui.screenReaderEnabled}
                    onSeekStart={handleSlidingStart}
                    onSeek={handleSliderChange}
                    onSeekComplete={handleSliderChangeComplete}
                    bookmarks={isNetworkStream ? undefined : bookmarkTimes}
                    chapters={chapters}
                    buffering={shouldShowBuffer || streamWaiting}
                    isLandscape={isLandscape}
                    insets={effectiveInsets}
                    cutouts={cutoutRects}
                    onOpenBookmarks={isNetworkStream ? undefined : handleToggleBookmarkPanel}
                    onOpenChapters={chapters.length > 0 ? handleToggleChapterPanel : undefined}
                    onOpenPlaylist={isNetworkStream && !externalVideos ? undefined : handleTogglePlaylist}
                    onPrevious={hasPrevious ? handlePrevious : undefined}
                    onNext={hasNext ? handleNext : undefined}
                    onJumpBackward={handleJumpBackward}
                    onJumpForward={handleJumpForward}
                    onLockScreen={IS_TV ? undefined : ui.lock}
                    nightModeActive={nightMode}
                    onToggleNightMode={toggleNightMode}
                    muted={settingsHook.settings.muted}
                    onToggleMute={settingsHook.toggleMute}
                    orientationLocked={orientationLocked}
                    onToggleOrientationLock={IS_TV ? undefined : handleToggleOrientationLock}
                    onToggleResizeMode={handleToggleResizeMode}
                    resizeMode={settingsHook.settings.resizeMode}
                    onEnterPip={IS_TV ? undefined : handleEnterPip}
                    showSeekButtons={showSeekButtons}
                    seekDuration={seekDuration}
                    playRef={playButtonRef}
                    seekBarRef={seekBarRef}
                    isLive={player.state.isLive}
                    noSeekBar={player.state.isLive && !player.state.seekable}
                    onGoLive={handleGoLive}
                />
            )}

            <DrawMark n="Haptic" />
            {/* Haptics marks for testers, over the video at all times while haptics play; dev builds only */}
            {__DEV__ && !pipPresentationActive && !ui.state.locked && !IS_TV && playMode === 'with-haptics' && hapticsEnabled && (
                <HapticMarkButtons onMark={handleHapticMark} right={12 + effectiveInsets.right} />
            )}

            <DrawMark n="Lock" />
            {/* Locked: a tap on the video shows this chip; only the chip unlocks */}
            {!pipPresentationActive && (
                <LockButton
                    visible={ui.state.locked && ui.state.lockIconVisible}
                    onUnlock={ui.unlock}
                    top={effectiveInsets.top + 12}
                    left={16 + (isLandscape
                        ? cutoutInset('left', insets.left, cutoutRects, width, effectiveInsets.top + 12, effectiveInsets.top + 60)
                        : effectiveInsets.left)}
                />
            )}

            <DrawMark n="Skip" />
            {!pipPresentationActive && skipIndex >= 0 && skipIndex !== skipClosed && !ui.state.locked && !upNextShown && (controlsShown || skipEarly) && (
                <SkipChapterButton
                    kind={skips[skipIndex].kind}
                    onSkip={() => { player.commitSeek(skips[skipIndex].end); }}
                    onClose={() => setSkipClosed(skipIndex)}
                    bottom={effectiveInsets.bottom + (controlsShown ? 96 : 0)}
                    right={effectiveInsets.right}
                />
            )}

            <DrawMark n="UpNext" />
            {/* Under the panels, which close themselves when the next video opens */}
            {!pipPresentationActive && upNextShown && (
                <UpNextCard
                    name={nextItem.name}
                    path={nextItem.path}
                    image={'image' in nextItem ? nextItem.image : undefined}
                    endsAt={upNextEndsAt}
                    inCredits={!player.state.playerStopped}
                    onPlay={ui.state.locked ? undefined : handleNext}
                    onDismiss={ui.state.locked ? undefined : () => setUpNext(null)}
                    bottom={effectiveInsets.bottom + (controlsShown ? 96 : 0)}
                    right={effectiveInsets.right}
                />
            )}

            <DrawMark n="Quick" />
            {/* Quick settings panel */}
            {!pipPresentationActive && (
                <QuickSettingsPanel
                    visible={ui.state.quickSettingsOpen}
                    onClose={handleQSClose}
                    playbackRate={basePlaybackRate}
                    onPlaybackRateChange={handlePlaybackRateChange}
                    live={player.state.isLive}
                    muted={settingsHook.settings.muted}
                    onToggleMute={settingsHook.toggleMute}
                    repeat={settingsHook.settings.repeat}
                    onToggleRepeat={settingsHook.toggleRepeat}
                    sleepTimer={settingsHook.settings.sleepTimer}
                    sleepTimerEndsAt={settingsHook.settings.sleepTimerEndsAt}
                    onSetSleepTimer={settingsHook.setSleepTimer}
                    onOpenPlaylist={isNetworkStream && !externalVideos ? undefined : handleQSOpenPlaylist}
                    onOpenAudio={handleQSOpenAudio}
                    onOpenSubtitle={handleQSOpenSubtitle}
                    onOpenBookmarkPanel={isNetworkStream ? undefined : handleQSOpenBookmarkPanel}
                    onOpenChapterPanel={chapters.length > 0 ? handleQSOpenChapterPanel : undefined}
                    onAddBookmark={isNetworkStream ? undefined : bookmarksHook.addBookmark}
                    resizeMode={settingsHook.settings.resizeMode}
                    onSetResizeMode={settingsHook.setResizeMode}
                    enableHaptics={!IS_TV && playMode === 'with-haptics'}
                    shakeEnabled={shakeEnabled}
                    onToggleShake={IS_TV ? undefined : handleToggleShake}
                    shakeAction={shakeAction}
                    onSelectShakeAction={action => updateSettings({ shakeAction: action })}
                    seekDuration={seekDuration}
                    videoEnhancement={settingsHook.settings.videoEnhancement}
                    onToggleVideoEnhancement={IS_TV ? undefined : settingsHook.toggleVideoEnhancement}
                    videoEnhancementStrength={settingsHook.settings.videoEnhancementStrength}
                    nightModeActive={nightMode}
                    onToggleNightMode={toggleNightMode}
                    backgroundPlayEnabled={settingsHook.settings.backgroundPlayEnabled}
                    onToggleBackgroundPlay={handleToggleBackgroundPlay}
                    hapticsEnabled={!IS_TV && playMode === 'with-haptics' ? hapticsEnabled : undefined}
                    onToggleHaptics={!IS_TV && playMode === 'with-haptics' ? handleToggleHaptics : undefined}
                    onSetVideoEnhancementStrength={settingsHook.setVideoEnhancementStrength}
                    audioValue={playingAudio && (joinMeta(playingAudio.language && playingAudio.language !== 'und' && languageName(playingAudio.language), audioFormat(playingAudio.codec, playingAudio.channels)) || playingAudio.name)}
                    subtitleValue={tracksHook.subtitleTracksForSelector.find(t => t.index === tracksHook.selectedSubtitleTrackIndex)?.title ?? 'Off'}
                />
            )}

            <DrawMark n="Playlist" />
            {/* Playlist panel */}
            {!pipPresentationActive && (!isNetworkStream || !!externalVideos) && (
                <PlaylistPanel
                    visible={ui.state.playlistOpen}
                    onClose={handlePlaylistClose}
                    onBack={openedFromPlayback ? handleBackToPlayback : undefined}
                    currentVideoPath={videoPath}
                    onPlayVideo={handlePlayVideo}
                    albumName={albumName ?? undefined}
                    bucketId={routeBucketId}
                    videoSort={videoSort}
                    videos={externalVideos}
                />
            )}

            <DrawMark n="Portal" />
            {/* Track selectors */}
            <View style={styles.modalPortalWrapper} pointerEvents="box-none">
                <DrawMark n="TrackA" />
                {!pipPresentationActive && (
                    <TrackSelector
                        visible={ui.state.audioSelectorOpen}
                        onClose={handleAudioSelectorClose}
                        onBack={openedFromPlayback ? handleBackToPlayback : undefined}
                        tracks={tracksHook.audioTracksForSelector}
                        selectedTrackIndex={tracksHook.selectedAudioTrackId}
                        onSelectTrack={handleSelectAudioTrack}
                        type="audio"
                        equalizerEnabled={settingsHook.settings.equalizerEnabled}
                        equalizerPreset={settingsHook.settings.equalizerPreset}
                        onToggleEqualizer={settingsHook.toggleEqualizer}
                        onSelectPreset={settingsHook.setEqualizerPreset}
                        equalizerBands={settingsHook.settings.customEqualizerBands}
                        onSetEqualizerBand={settingsHook.setSingleBand}
                        onResetEqualizer={handleResetEqualizer}
                        volumeLeveler={settingsHook.settings.volumeLeveler}
                        onToggleVolumeLeveler={settingsHook.toggleVolumeLeveler}
                        onOpenSyncPanel={handleOpenSyncPanel}
                    />
                )}
                <DrawMark n="TrackB" />
                {!pipPresentationActive && (
                    <TrackSelector
                        visible={ui.state.subtitleSelectorOpen}
                        onClose={handleSubtitleSelectorClose}
                        onBack={openedFromPlayback ? handleBackToPlayback : undefined}
                        tracks={tracksHook.subtitleTracksForSelector}
                        selectedTrackIndex={tracksHook.selectedSubtitleTrackIndex}
                        onSelectTrack={tracksHook.selectSubtitleTrack}
                        type="subtitle"
                        onLoadExternalCues={tracksHook.loadExternalCues}
                        externalSubtitles={tracksHook.externalSubtitles}
                        addonSubtitles={addonSubtitles}
                        currentExternalName={tracksHook.currentExternalName || undefined}
                        videoName={videoName}
                        imdbId={imdbId}
                        onOpenSyncPanel={handleOpenSyncPanel}
                    />
                )}
            </View>

            <DrawMark n="Subs" />
            {/* Subtitle overlay */}
            {!pipPresentationActive && (
                <PlayerSubtitleOverlay isLandscape={isLandscape} />
            )}

            <DrawMark n="Bookmarks" />
            {/* Bookmark panel */}
            {!pipPresentationActive && !isNetworkStream && (
                <BookmarkPanel
                    visible={ui.state.bookmarkPanelOpen}
                    bookmarks={bookmarksHook.bookmarks}
                    currentTime={player.currentTimeShared}
                    onClose={handleBookmarkPanelClose}
                    onBack={openedFromPlayback ? handleBackToPlayback : undefined}
                    onSelectBookmark={bookmarksHook.jumpToBookmark}
                    onDeleteBookmark={bookmarksHook.deleteBookmark}
                    onAddBookmark={bookmarksHook.addBookmark}
                    formatTime={clockTime}
                />
            )}

            <DrawMark n="Chapters" />
            {/* Chapter panel */}
            {!pipPresentationActive && chapters.length > 0 && (
                <ChapterPanel
                    visible={ui.state.chapterPanelOpen}
                    chapters={chapters}
                    currentTime={player.currentTimeShared}
                    thumbnailPath={isNetworkStream ? undefined : videoPath}
                    onClose={handleChapterPanelClose}
                    onBack={openedFromPlayback ? handleBackToPlayback : undefined}
                    onSeek={bookmarksHook.jumpToBookmark}
                    formatTime={clockTime}
                    duration={player.state.duration}
                />
            )}

            <DrawMark n="Recap" />
            {/* AI Recap: mounted throughout, so it fades out */}
            {!pipPresentationActive && !isNetworkStream && (
                <View style={styles.overlayWrapper} pointerEvents="box-none">
                    <RecapModal
                        visible={recapVisible}
                        onClose={closeRecap}
                        onResume={closeRecap}
                        onStartOver={handleRecapStartOver}
                        recapText={recapText}
                        title={cleanTitle || albumName || displayTitle.title}
                        line={[displayTitle.detail, `up to ${clockTime(promptPosition)}`].filter(Boolean).join(' · ')}
                        at={clockTime(promptPosition)}
                        progress={player.state.duration > 0 ? promptPosition / player.state.duration : undefined}
                        isLoading={isGeneratingRecap}
                        loadingMessage={recapLoadingMessage}
                    />
                </View>
            )}

            <DrawMark n="Resumed" />
            {/* Resumed: it plays at once; Start over and Recap for a few seconds (board page 2). Under an open panel it hides. */}
            {!pipPresentationActive && !noResume && !recapAsked && resumeModalVisible && started && !upNextShown && !recapVisible && !anyPanelOpen(ui.state) && resumeModalData && (
                <ResumedCard
                    at={resumeModalData.formattedTime}
                    line={[displayTitle.detail, displayTitle.title].filter(Boolean).join(' · ')}
                    onStartOver={handleResumeRestart}
                    onRecap={resumeModalData.showRecap ? handleResumeRecap : undefined}
                    ms={RESUMED_CARD_MS}
                    held={displayPaused}
                    bottom={effectiveInsets.bottom + (controlsShown ? 96 : 0)}
                    onClose={() => resume.setResumeModalVisible(false)}
                />
            )}

            <DrawMark n="Switching" />
            {!pipPresentationActive && !!switching && hop && (
                <SwitchingScreen
                    picture={addon?.background}
                    title={addon?.title ?? displayTitle.title}
                    heading={switching.title}
                    detail={switching.detail}
                    secondsLeft={autoNext ? left ?? SWITCH_DELAY_S : undefined}
                    total={SWITCH_DELAY_S}
                    onPlayNext={() => hopTo(hop)}
                    onAllSources={switchSource}
                />
            )}
            <DrawMark n="Buffering" />
            {/* Not over the "trying another source" screen: that one is already switching. */}
            {!pipPresentationActive && bufferAsk === 'ask' && !hop && (
                <BufferingCard
                    smoother={smoother?.addon ? { ...tryInsteadText(smoother.addon), onSwitch: switchFaster } : undefined}
                    onAllSources={switchFaster}
                    onKeepWatching={() => setBufferAsk('done')}
                    ms={BUFFER_PROMPT_MS}
                    bottom={effectiveInsets.bottom + (controlsShown ? 96 : 0)}
                    right={effectiveInsets.right}
                />
            )}

            <DrawMark n="Error" />
            {!pipPresentationActive && !!player.state.errorText && !hop && !giveUp && !refreshing && (
                <PlayerErrorCard
                    code={player.state.errorText}
                    server={/^smb:\/\/([^/]+)/.exec(videoPath)?.[1]}
                    sourceApp={external?.sourceApp}
                    onRetry={handleRetry}
                    onNext={hasNext ? handleNext : undefined}
                    onChooseSource={addon ? switchSource : undefined}
                    format={addon?.format}
                    tryInstead={instead ? { ...tryInsteadText(instead), onPlay: () => { const next = insteadParams(route.params); if (next) { hopTo(next); } } } : undefined}
                    picture={addon?.background}
                    started={started}
                    position={stoppedAt}
                    onClose={handleGoBack}
                />
            )}

            <DrawMark n="Snackbar" />
            {/* Above everything, clear of the seek bar and tools row when they show */}
            {!pipPresentationActive && <SnackbarHost bottomOffset={controlsShown ? 96 : 0} />}
            <DrawMark n="end" />
        </View>
        </PanelBackContext.Provider>
    );
}

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: 'black',
    },
    video: { ...StyleSheet.absoluteFill, zIndex: 0 },
    nightMode: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1 },
    modalPortalWrapper: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        // Above PlayerControls (10): zIndex only orders siblings, so the wrapper itself needs it.
        zIndex: 50,
        elevation: 10,
    },
    // Recap and Continue watching sit over the panels too, as the Modals they replace did.
    overlayWrapper: {
        ...StyleSheet.absoluteFill,
        zIndex: 200,
        elevation: 20,
    },
});




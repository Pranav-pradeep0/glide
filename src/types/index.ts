// src/types/index.ts
import type { NavigatorScreenParams } from '@react-navigation/native';
import type { PlayerResizeMode } from '../components/VideoPlayer/GlidePlayer';
import type { AddonPlayContext, MetaPreview, Row } from '../services/addons/types';


/**
 * What another app sent with a video beyond its link (the MX Player / VLC extras): request
 * headers, subtitle files, the videos that follow it, and whether the link may be shown.
 */
export interface ExternalOpen {
    headers?: Record<string, string>;
    subtitles?: { uri: string; name: string; enable: boolean }[];
    playlist?: { uri: string; name: string }[];
    /** secure_uri: never show the link, or names taken from it. */
    secureUri?: boolean;
    /** The sending app's name, for "{App} stopped". */
    sourceApp?: string;
}

export interface VideoFile {
    id?: string;
    name: string;
    path: string;
    uri?: string; // Original content:// URI needed for CameraRoll.deletePhotos
    size: number;
    modifiedDate: number;
    duration: number; // in seconds
    width?: number;
    height?: number;
    isDirectory: boolean;
    album?: string;
    bucketId?: string;
}

export interface VideoFolder {
    id: string;
    title: string;
    count: number;
    newestTimestamp: number;
    firstVideoUri: string;
    firstVideoPath: string;
}

export interface SubtitleCue {
    index: number;
    startTime: number; // in seconds
    endTime: number;
    text: string;
    soundEffect?: string;
}


export interface SubtitleResult {
    id: string;
    name: string;
    language: string;
    release: string;
    downloadUrl: string;
    author: string;
    rating: number;
    // SDH-related fields
    hearingImpaired?: boolean;
    sdhScore?: number;
    comment?: string;
}

export interface SubtitleSettings {
    fontSize: number;
    textColor: string;
    backgroundColor: string;
    verticalPosition: number;
    delay: number;
}

/** How few moments are felt and how far they stand out (native HapticDirector.Preset). */
export type HapticPreset = 'subtle' | 'cinematic' | 'intense';

export interface HapticSettings {
    enabled: boolean;
    /**
     * Slider position 0..1 on a dB scale, like volume (native HapticDirector.strength). The
     * preset is the nearest stop on it (hapticPresetAt).
     */
    strength: number;
}

export type ThemeMode = 'system' | 'light' | 'dark';

export interface AppSettings {
    darkMode: ThemeMode;
    hapticSettings: HapticSettings;
    subtitleFontSize: number;
    subtitleColor: string;
    subtitleFontWeight: number; // 400-900
    subtitleOutlineWidth: number; // 0-6
    subtitleBackgroundColor: string;
    subtitleBackgroundOpacity: number;
    subtitleEdgeStyle: 'none' | 'outline' | 'dropShadow';
    subtitleFontFamily?: string;
    subtitlePositionPortrait: number;
    subtitlePositionLandscape: number;

    hasCompletedOnboarding: boolean;
    brightnessMode: 'global' | 'video';
    pipBrightnessMode: 'system' | 'player'; // New setting for PiP brightness behavior
    globalBrightness: number;

    // Playback settings
    showSeekButtons: boolean; // Show ±seek buttons in player controls
    seekDuration: number; // Seek duration in seconds (5, 10, 15, 30, 60)

    autoPlayNext: boolean; // Auto-play next video in folder
    /** Volume leveller for every video; one turned the other way in the player keeps its own. */
    volumeLevelerDefault: boolean;
    defaultAudioLanguage: string | null; // Preferred audio language (matches substring in track name)
    shakeThreshold: number; // Shake intensity threshold in g units
    shakeEnabled: boolean; // Shake-to-control enabled
    shakeAction: ShakeAction; // Action triggered by shake gesture
    onlineLyricsEnabled: boolean; // Fetch lyrics online via LRCLIB
    crashReportsEnabled: boolean; // After a crash, offer to email a report (ACRA)
    discoverLayout: 'rows' | 'wheel'; // TV Discover: rows of posters, or the wheel
    lighterAnimations: boolean; // Calmer motion everywhere, as the system's "remove animations"
    discoverLayoutAsked: boolean; // TV: the "How should Discover look?" card has been answered
}

export type ShakeAction = 'play_pause' | 'next' | 'previous' | 'seek_forward' | 'seek_backward';

export interface PlayerState {
    isPlaying: boolean;
    currentTime: number;
    duration: number;
    isLoading: boolean;
    playbackRate: number;
    volume: number;
    isFullscreen: boolean;
    showControls: boolean;
    isControlsLocked: boolean;
}

type PlayMode = 'with-haptics' | 'normal';

/** A folder's order: name (episode order for a series), newest first, or largest first. */
export type VideoSort = 'name' | 'date' | 'size';

export type RootStackParamList = {
    Onboarding: undefined;
    MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
    PlayerDetail: {
        videoPath: string;
        videoName: string;
        contentUri?: string; // Original content:// URI for CameraRoll operations
        albumName?: string;
        bucketId?: string;
        // The order picked on the folder screen, passed on to the player
        videoSort?: VideoSort;
        // Seconds: the opening app's resume point, passed on to the player
        startPosition?: number;
        external?: ExternalOpen;
        // The file's size and picture, for the page's File line (folder · 1080p · 1.2 GB)
        file?: { size: number; width?: number; height?: number };
    };
    VideoPlayer: {
        videoPath: string;
        videoName: string;
        contentUri?: string; // Original content:// URI for CameraRoll operations
        cleanTitle?: string;
        albumName?: string;
        bucketId?: string;
        imdbId?: string;
        playMode?: PlayMode;
        // If true, exit app on back press instead of navigating back
        isExternalOpen?: boolean;
        // Seconds: the opening app's resume point (Stremio's)
        startPosition?: number;
        // Start over: play from the beginning, not where it stopped
        startOver?: boolean;
        // Recap (the video page): open the recap at once
        recap?: boolean;
        external?: ExternalOpen;
        // Started from a folder's "Play all": plays through even with auto-play next off
        playAll?: boolean;
        // The folder screen's order, so Next / Previous / the playlist follow it
        videoSort?: VideoSort;
        // Opened by Previous: the screen slides in from the left
        previous?: boolean;
        // Played from an addon source: long timeouts, placeholder clips refused (docs/addons.md 8.1)
        addon?: AddonPlayContext;
        // Resuming an addon title: the route finds last time's source first (ResumeFinder), then plays it.
        find?: { type: string; id: string; videoId: string; preview: MetaPreview };
    };
    AlbumVideos: {
        albumTitle: string;
        bucketId?: string;
    };
    /** With a folder, only its videos are searched. */
    Search: { bucketId?: string; albumTitle: string } | undefined;
    /** Network shares, phones only: TV has it in the rail (MainTabParamList). */
    NetworkShares: undefined;
    /** A folder on a network share: `smb://host/share/path`. */
    NetworkFolder: { uri: string; title: string };
    /** Telegram, phones only: TV has it in the rail (MainTabParamList). */
    TelegramHome: undefined;
    TelegramChat: { chatId: number; title: string };
    NowPlaying: undefined;
    AlbumDetail: {
        albumId: string;
        albumTitle: string;
        artist: string;
        artworkUri?: string | null;
        firstSongUri?: string;
    };
    ArtistDetail: {
        artistId: string;
        artistName: string;
    };
    HapticsLab: undefined;
    SubtitleEditor: undefined;
    /** Settings › Addons. `link` (shared to Glide) or `add` opens the Add sheet. */
    Addons: { link?: string; add?: boolean } | undefined;
    AddonDetail: { id: string };
    /** See all: one Discover row as a grid (docs/addons.md S4b). */
    Catalog: { row: Row };
    /** Search the addons' rows and the videos on the device (S4c). */
    DiscoverSearch: undefined;
    /**
     * An addon title (S5). `preview`: the row's item, shown until (or instead of) the details.
     * `sheet`: the source sheet is open for that video (`at` makes each opening a new one); `auto`
     * plays last time's source when found; `notice` says why it opened again.
     */
    Title: {
        type: string;
        id: string;
        preview?: MetaPreview;
        sheet?: { videoId: string; auto?: boolean; notice?: 'notReady' | 'failed'; at: number; page?: boolean };
    };
};

export interface AudioTrack {
    id: string;
    title: string;
    artist: string;
    artistId?: string;
    album: string;
    albumId: string;
    duration: number; // in seconds
    path: string;
    uri: string; // content:// URI
    size: number;
    trackNumber: number;
    year?: number;
    dateAdded?: number;
    artworkUri?: string | null;
    primaryColor?: string | null;
}

export interface AudioAlbum {
    id: string;
    album: string;
    artist: string;
    numberOfSongs: number;
    year?: number;
    artworkUri?: string | null;
    firstSongUri?: string;
    primaryColor?: string | null;
}

export interface AudioArtist {
    id: string;
    artist: string;
    numberOfAlbums: number;
    numberOfTracks: number;
}

export interface AudioFolder {
    path: string;
    name: string;
    numberOfSongs: number;
}

export interface LyricLine {
    time: number; // seconds
    text: string;
}

export type AudioRepeatMode = 'off' | 'all' | 'one';

export interface VideoBookmark {
    id: string;
    label?: string;
    timestamp: number;
    createdAt: number;
}

export interface VideoHistoryEntry {
    videoPath: string;
    videoName: string;
    videoId: string; // Canonical identifier based on name (+ optional size) for deduplication
    contentUri?: string; // Original content:// URI for CameraRoll.deletePhotos
    hideFromRecents?: boolean; // If true, entry is hidden from Recents list but state is still saved
    lastWatchedTime: number; // timestamp when last watched
    lastPausedPosition: number; // seconds
    duration: number;
    viewCount: number;
    bookmarks: VideoBookmark[];
    /**
     * Where you stopped, in ms, for Recents' thumbnail. Set only on leaving the player: the
     * periodic position save would ask for a new frame every few seconds of watching.
     * Unset (finished, or never left at a position) means the usual smart-scan frame.
     */
    stopFrameMs?: number;
    fileSize?: number;
    selectedAudioTrackId?: number;
    /** The chosen audio track's own id in the file, and its language: the id above is the player's order. */
    selectedAudioFormatId?: string;
    selectedAudioLanguage?: string;
    selectedSubtitleTrackId?: number; // Index of the subtitle track
    audioDelay?: number;
    subtitleDelay?: number;
    /** Frame-rate retiming from auto sync; unset means 1. */
    subtitleRatio?: number;
    brightness?: number;
    /** Volume leveller for this video, set only where it differs from Settings' default. */
    volumeLeveler?: boolean;
    /** Colour enhancement's strength for this video; unset means off. */
    videoEnhancement?: number;
    /** Display mode for this video; unset means Fit. */
    resizeMode?: PlayerResizeMode;
    /** Playback speed for this video; unset means 1x. */
    playbackRate?: number;
    /** An app link's request headers, sent again on replay. */
    headers?: Record<string, string>;
    /** secure_uri: never show the link. */
    secureUri?: boolean;
    /** An addon play (`addon://` key): what to fetch sources for again; never the source's link (docs/addons.md 8.4). */
    addon?: AddonPlayContext;
    /** "Save for later" on an addon title page: kept in Discover's Continue watching. */
    saved?: boolean;
}

export type MainTabParamList = {
    Folders: undefined;
    Recents: undefined;
    /** Only while an addon offers a row (docs/addons.md decision 11). */
    Discover: undefined;
    /** TV only. */
    Network: undefined;
    /** TV only. */
    Telegram: undefined;
    Music: undefined;
    /** openFolders: open the "Folders on Home" sheet. */
    Settings: { openFolders?: boolean } | undefined;
};

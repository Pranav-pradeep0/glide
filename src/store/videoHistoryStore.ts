import { create } from 'zustand';
import { createMMKV } from 'react-native-mmkv';
import { keepCorrupt } from '../storage/keepCorrupt';
import { VideoHistoryEntry, VideoBookmark, VideoFile } from '../types';

const mmkv = createMMKV({ id: 'video_history_v1' });
const HISTORY_KEY = '@video_history_v1';

/**
 * Generate a canonical video ID from name and optional file size.
 * This allows matching the same video opened from different sources
 * (e.g., content:// URI vs file:// path).
 */
function generateVideoId(videoName: string, fileSize?: number): string {
    const normalizedName = videoName.toLowerCase().trim();
    if (fileSize && fileSize > 0) {
        return `${normalizedName}::${fileSize}`;
    }
    return normalizedName;
}

interface VideoHistoryState {
    history: Map<string, VideoHistoryEntry>;

    // Actions
    /** videoName: a content:// URI's last segment is an id, not the name the entry was saved by. */
    getVideoHistory: (videoPath: string, videoName?: string) => VideoHistoryEntry | null;
    getAllHistory: () => VideoHistoryEntry[];
    /** `link`: an app link's headers and secure flag, sent again when Recents reopens it; an addon play's title and video. */
    incrementViewCount: (videoPath: string, videoName: string, contentUri?: string, fileSize?: number, link?: Pick<VideoHistoryEntry, 'headers' | 'secureUri' | 'addon' | 'played'>) => void;
    updatePlaybackPosition: (videoPath: string, videoName: string, position: number, duration: number, audioTrack?: { id: number; formatId?: string; language?: string }, subtitleTrackIndex?: number, audioDelay?: number, subtitleDelay?: number, subtitleRatio?: number, brightness?: number, fileSize?: number, volumeLeveler?: boolean, videoEnhancement?: number, view?: Pick<VideoHistoryEntry, 'resizeMode' | 'playbackRate'>) => void;
    /** Play from start / mark (un)watched: the position only, leaving when it was watched alone. */
    setWatchedPosition: (videoPath: string, videoName: string, position: number, duration: number) => void;
    setStopFrame: (videoPath: string, videoName: string, stopFrameMs: number | undefined) => void;
    addBookmark: (videoPath: string, videoName: string, timestamp: number, label?: string) => void;
    removeBookmark: (videoPath: string, bookmarkId: string, videoName?: string) => void;
    clearVideoHistory: (videoPath: string, videoName?: string) => void;
    /** "Save for later" on an addon title: an entry at 0 with `saved`; unsaving one never played removes it. */
    setSaved: (videoPath: string, videoName: string, addon: VideoHistoryEntry['addon'], saved: boolean) => void;
    clearAllHistory: () => void;
    /** Point entries at where their file moved; see findMovedVideo. */
    relinkMoved: (moves: [string, VideoFile][]) => void;

    // Persistence
    persistToStorage: () => void;
    persistNow: () => void;
}

/**
 * Every entry is rewritten on every save, so the whole file is the cost of one position
 * update. Nothing ever removed an entry, so a year of watching turned a 2 ms write into a
 * visible one. Oldest first, and anything with a bookmark stays however old it is: a
 * bookmark is something the user made, a resume position is not. Titles saved for later
 * are the user's list, not history: always kept and not counted.
 */
const MAX_HISTORY_ENTRIES = 500;
/** Sources remembered as played per title or episode. */
const MAX_PLAYED = 30;

export function prune(history: Map<string, VideoHistoryEntry>): VideoHistoryEntry[] {
    const all = Array.from(history.values());
    const saved = all.filter((e) => e.saved);
    const watched = all.filter((e) => !e.saved);
    if (watched.length <= MAX_HISTORY_ENTRIES) {return all;}

    const kept = watched.filter((e) => (e.bookmarks?.length ?? 0) > 0);
    const rest = watched
        .filter((e) => !e.bookmarks?.length)
        .sort((a, b) => b.lastWatchedTime - a.lastWatchedTime)
        .slice(0, Math.max(0, MAX_HISTORY_ENTRIES - kept.length));
    return [...saved, ...kept, ...rest];
}

const isLocalPath = (p: string) => p.startsWith('/') || p.startsWith('file://');

/**
 * What Recents can open again, keyed by its path: files, shares, Telegram, addon titles (`addon://`,
 * sources fetched again), and app links (an addon's link redirects to a fresh one each time). Not the sending app's own server on this device
 * (Stremio's 127.0.0.1, gone once it closes), and not content://, whose grant ends with the task.
 */
export function isReplayable(path: string): boolean {
    if (isLocalPath(path) || path.startsWith('smb://') || path.startsWith('tg://') || path.startsWith('addon://')) {return true;}
    const host = /^https?:\/\/([^/:?#]+)/i.exec(path)?.[1]?.toLowerCase();
    return !!host && host !== 'localhost' && !host.startsWith('127.');
}

/** Opening a Recents entry: an app link goes with the headers and secure flag it came with. */
export function replayParams(entry: VideoHistoryEntry) {
    const { headers, secureUri } = entry;
    return { videoName: entry.videoName, external: headers || secureUri ? { headers, secureUri } : undefined };
}

/**
 * History is keyed by path, so a file moved to another folder leaves an entry pointing at
 * nothing, and Recents opened it into "file not found". Same MediaStore id first (a move
 * through MediaStore keeps it), then the only video in the library with the same file
 * name. Two files sharing a name are not guessed between.
 */
function findMovedVideo(entry: VideoHistoryEntry, library: VideoFile[]): VideoFile | null {
    const byUri = entry.contentUri ? library.find(v => v.uri === entry.contentUri) : undefined;
    if (byUri) {return byUri;}
    const name = entry.videoPath.split('/').pop()?.toLowerCase();
    // Same name and length: a different film that happens to share a name isn't a move.
    const same = library.filter(v => v.name.toLowerCase() === name && Math.abs(entry.duration - v.duration) < 2);
    return same.length === 1 ? same[0] : null;
}

/** `/storage/XXXX-XXXX` for a file on an SD card or USB drive, else null. */
const removableRoot = (path: string) => path.match(/^\/storage\/[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}(?=\/)/)?.[0] ?? null;

/**
 * Local entries whose file is gone: where each moved to, and which are nowhere. Only
 * entries the library does not list are checked on disk, so a normal visit costs a set
 * lookup per entry. Missing ones are reported, not deleted: an SD card comes back.
 */
export async function findMissingHistory(
    entries: VideoHistoryEntry[],
    library: VideoFile[],
    exists: (path: string) => Promise<boolean>,
): Promise<{ moves: [string, VideoFile][]; missing: Set<string> }> {
    const listed = new Set(library.map(v => v.path));
    const moves: [string, VideoFile][] = [];
    const missing = new Set<string>();
    for (const entry of entries) {
        const path = entry.videoPath.replace('file://', '');
        if (!isLocalPath(entry.videoPath) || listed.has(path) || await exists(path)) {continue;}
        // A card that's out takes every file on it away; matching then would move history for good.
        const root = removableRoot(path);
        const moved = root && !(await exists(root)) ? null : findMovedVideo(entry, library);
        if (moved) {
            moves.push([entry.videoPath, moved]);
        } else {
            missing.add(entry.videoPath);
        }
    }
    return { moves, missing };
}

// Batch persistence to reduce writes
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function debouncedPersist() {
    if (persistTimer) {clearTimeout(persistTimer);}

    persistTimer = setTimeout(() => {
        useVideoHistoryStore.getState().persistToStorage();
        persistTimer = null;
    }, 500);
}

// Synchronous Initialization
// Load history immediately when the file is imported (App start)
// effectively eliminating the "loading" state
let initialHistory = new Map<string, VideoHistoryEntry>();
try {
    const cached = mmkv.getString(HISTORY_KEY);
    if (cached) {
        const data = JSON.parse(cached) as VideoHistoryEntry[];
        initialHistory = new Map(data.map((entry) => [entry.videoPath, entry]));
    }
} catch (error) {
    console.error('[VideoHistoryStore] Sync init error:', error);
    keepCorrupt(mmkv, HISTORY_KEY);
}

/**
 * Find an entry matching by exact path first, then by contentUri.
 * Only falls back to videoId when the path is not a local file path.
 */
function findHistoryEntry(
    history: Map<string, VideoHistoryEntry>,
    videoPath: string,
    videoId?: string
): { key: string; entry: VideoHistoryEntry } | null {
    // 1. Direct key match by videoPath
    if (history.has(videoPath)) {
        return { key: videoPath, entry: history.get(videoPath)! };
    }

    // 2. Scan by videoPath or contentUri. "Open with" resolves to file:///storage/... and the
    // library lists /storage/..., so the same file was getting a second entry in Recents.
    const bare = videoPath.replace('file://', '');
    for (const [key, entry] of history.entries()) {
        if (entry.videoPath.replace('file://', '') === bare || (entry.contentUri && entry.contentUri === videoPath)) {
            return { key, entry };
        }
    }

    // 3. Fallback: match by videoId only for paths that change between opens (content://).
    // Not shares or links: two shares' S01E01.mkv, or every secure_uri stream titled "Video".
    if (!isReplayable(videoPath) && videoId) {
        for (const [key, entry] of history.entries()) {
            if (entry.videoId === videoId) {
                return { key, entry };
            }
        }
    }

    return null;
}

export const useVideoHistoryStore = create<VideoHistoryState>((set, get) => ({
    history: initialHistory,

    getVideoHistory: (videoPath: string, videoName?: string) => {
        const videoId = generateVideoId(videoName || videoPath.split('/').pop() || videoPath);
        return findHistoryEntry(get().history, videoPath, videoId)?.entry ?? null;
    },

    getAllHistory: () => {
        const historyMap = get().history;
        return Array.from(historyMap.values())
            // Hide content:// entries, and titles only saved for later (Discover lists those).
            .filter(entry => !entry.hideFromRecents && !(entry.saved && entry.viewCount === 0))
            .sort((a, b) => b.lastWatchedTime - a.lastWatchedTime);
    },

    incrementViewCount: (videoPath, videoName, contentUri, fileSize, link) => {
        // Not in Recents: updatePlaybackPosition still saves a content:// file's state for resume.
        if (!isReplayable(videoPath)) {
            return;
        }

        const videoId = generateVideoId(videoName, fileSize);

        set((state) => {
            const newHistory = new Map(state.history);

            const match = findHistoryEntry(newHistory, videoPath, videoId);
            const existingKey = match?.key;
            const existing = match?.entry;

            if (existing && existingKey) {
                newHistory.set(existingKey, {
                    ...existing,
                    viewCount: existing.viewCount + 1,
                    lastWatchedTime: Date.now(),
                    contentUri: contentUri || existing.contentUri,
                    ...link,
                    played: link?.played ? [...new Set([...link.played, ...(existing.played ?? [])])].slice(0, MAX_PLAYED) : existing.played,
                    // Keep the best path: prefer file:// over content:// or http(s)://
                    videoPath: videoPath.startsWith('file://') || videoPath.startsWith('/')
                        ? videoPath
                        : existing.videoPath,
                });
            } else {
                newHistory.set(videoPath, {
                    videoPath,
                    videoName,
                    videoId,
                    contentUri,
                    ...link,
                    lastWatchedTime: Date.now(),
                    lastPausedPosition: 0,
                    duration: 0,
                    viewCount: 1,
                    bookmarks: [],
                });
            }

            return { history: newHistory };
        });
        debouncedPersist();
    },

    updatePlaybackPosition: (videoPath, videoName, position, duration, audioTrack, subtitleTrackIndex, audioDelay, subtitleDelay, subtitleRatio, brightness, fileSize, volumeLeveler, videoEnhancement, view) => {
        const videoId = generateVideoId(videoName, fileSize);
        // Set every time, so going back to the default clears the saved one.
        const look = { resizeMode: view?.resizeMode, playbackRate: view?.playbackRate };
        const audio = {
            selectedAudioTrackId: audioTrack?.id,
            selectedAudioFormatId: audioTrack?.formatId,
            selectedAudioLanguage: audioTrack?.language,
        };

        set((state) => {
            const newHistory = new Map(state.history);

            const match = findHistoryEntry(newHistory, videoPath, videoId);
            const existingKey = match?.key;
            const existing = match?.entry;

            if (existing && existingKey) {
                newHistory.set(existingKey, {
                    ...existing,
                    lastPausedPosition: position,
                    duration: duration,
                    lastWatchedTime: Date.now(),
                    ...audio,
                    selectedSubtitleTrackId: subtitleTrackIndex,
                    audioDelay: audioDelay,
                    subtitleDelay: subtitleDelay,
                    subtitleRatio: subtitleRatio,
                    brightness: brightness,
                    volumeLeveler: volumeLeveler,
                    videoEnhancement: videoEnhancement,
                    ...look,
                    // Keep the best path: prefer file:// over content:// or http(s)://
                    videoPath: videoPath.startsWith('file://') || videoPath.startsWith('/')
                        ? videoPath
                        : existing.videoPath,
                });
            } else {
                // content:// is kept by name for resume, but hidden from Recents: it can't be reopened.
                const replayable = isReplayable(videoPath);
                newHistory.set(replayable ? videoPath : videoId, {
                    videoPath,
                    videoName,
                    videoId,
                    hideFromRecents: !replayable,
                    lastWatchedTime: Date.now(),
                    lastPausedPosition: position,
                    duration: duration,
                    viewCount: 0,
                    bookmarks: [],
                    ...audio,
                    selectedSubtitleTrackId: subtitleTrackIndex,
                    audioDelay: audioDelay,
                    subtitleDelay: subtitleDelay,
                    subtitleRatio: subtitleRatio,
                    brightness: brightness,
                    volumeLeveler: volumeLeveler,
                    videoEnhancement: videoEnhancement,
                    ...look,
                });
            }

            return { history: newHistory };
        });
        debouncedPersist();
    },

    // Leaves lastWatchedTime alone: marking an old episode watched shouldn't move it to the
    // top of Recents.
    setWatchedPosition: (videoPath, videoName, position, duration) => {
        set((state) => {
            const newHistory = new Map(state.history);
            const match = findHistoryEntry(newHistory, videoPath, generateVideoId(videoName));
            // The stop frame is where you left off, which neither the start nor the end is.
            const updates = { lastPausedPosition: position, duration, stopFrameMs: undefined };
            if (match) {
                newHistory.set(match.key, { ...match.entry, ...updates });
            } else {
                newHistory.set(videoPath, {
                    videoPath, videoName, videoId: generateVideoId(videoName),
                    lastWatchedTime: Date.now(), viewCount: 0, bookmarks: [], ...updates,
                });
            }
            return { history: newHistory };
        });
        debouncedPersist();
    },

    setStopFrame: (videoPath, videoName, stopFrameMs) => {
        set((state) => {
            const match = findHistoryEntry(state.history, videoPath, generateVideoId(videoName));
            if (!match || match.entry.stopFrameMs === stopFrameMs) {return state;}
            const newHistory = new Map(state.history);
            newHistory.set(match.key, { ...match.entry, stopFrameMs });
            return { history: newHistory };
        });
        debouncedPersist();
    },

    addBookmark: (videoPath: string, videoName: string, timestamp: number, label?: string) => {
        const videoId = generateVideoId(videoName);

        set((state) => {
            const newHistory = new Map(state.history);

            const match = findHistoryEntry(newHistory, videoPath, videoId);
            const existingKey = match?.key;
            const existing = match?.entry;

            const newBookmark: VideoBookmark = {
                id: `${videoId}-${timestamp}-${Date.now()}`,
                timestamp,
                createdAt: Date.now(),
                label,
            };

            if (existing && existingKey) {
                // Check for duplicate bookmark (within 2 seconds)
                const isDuplicate = existing.bookmarks.some(
                    b => Math.abs(b.timestamp - timestamp) < 2
                );

                if (isDuplicate) {
                    console.warn('[VideoHistoryStore] Duplicate bookmark detected, skipping');
                    return state;
                }

                newHistory.set(existingKey, {
                    ...existing,
                    bookmarks: [...existing.bookmarks, newBookmark].sort((a, b) => a.timestamp - b.timestamp),
                });
            } else {
                const replayable = isReplayable(videoPath);
                newHistory.set(replayable ? videoPath : videoId, {
                    videoPath,
                    videoName,
                    videoId,
                    hideFromRecents: !replayable,
                    lastWatchedTime: Date.now(),
                    lastPausedPosition: 0,
                    duration: 0,
                    viewCount: 0,
                    bookmarks: [newBookmark],
                });
            }

            return { history: newHistory };
        });

        // Immediate persist for bookmarks
        get().persistNow();
    },

    removeBookmark: (videoPath: string, bookmarkId: string, videoName?: string) => {
        set((state) => {
            const newHistory = new Map(state.history);

            const videoId = generateVideoId(videoName || videoPath.split('/').pop() || videoPath);
            const match = findHistoryEntry(newHistory, videoPath, videoId);
            const existingKey = match?.key;
            const existing = match?.entry;

            if (existing && existingKey) {
                newHistory.set(existingKey, {
                    ...existing,
                    bookmarks: existing.bookmarks.filter((b) => b.id !== bookmarkId),
                });
            }

            return { history: newHistory };
        });

        // Immediate persist for bookmark deletion
        get().persistNow();
    },

    clearVideoHistory: (videoPath: string, videoName?: string) => {
        set((state) => {
            const newHistory = new Map(state.history);

            const videoId = generateVideoId(videoName || videoPath.split('/').pop() || videoPath);
            const match = findHistoryEntry(newHistory, videoPath, videoId);
            const entry = match && newHistory.get(match.key);
            // Saved for later is the user's list: a played title leaves history but stays saved.
            if (match && entry?.saved && (entry.viewCount > 0 || entry.lastPausedPosition > 0)) {
                newHistory.set(match.key, { ...entry, lastPausedPosition: 0, viewCount: 0 });
            } else if (match) {
                newHistory.delete(match.key);
            }

            return { history: newHistory };
        });
        debouncedPersist();
    },

    setSaved: (videoPath, videoName, addon, saved) => {
        set((state) => {
            const newHistory = new Map(state.history);
            const existing = newHistory.get(videoPath);
            if (existing) {
                const unused = existing.viewCount === 0 && !existing.lastPausedPosition;
                if (!saved && unused) {
                    newHistory.delete(videoPath);
                } else {
                    newHistory.set(videoPath, { ...existing, saved });
                }
            } else if (saved) {
                newHistory.set(videoPath, {
                    videoPath, videoName, videoId: generateVideoId(videoName), addon, saved,
                    lastWatchedTime: Date.now(), lastPausedPosition: 0, duration: 0, viewCount: 0, bookmarks: [],
                });
            }
            return { history: newHistory };
        });
        get().persistNow();
    },

    clearAllHistory: () => {
        // Saved for later is the user's list, not history: those stay, as if never played.
        const saved = [...get().history.values()].filter(e => e.saved);
        set({
            history: new Map(saved.map(({ videoPath, videoName, videoId, addon, lastWatchedTime }) => [videoPath, {
                videoPath, videoName, videoId, addon, saved: true, lastWatchedTime,
                lastPausedPosition: 0, duration: 0, viewCount: 0, bookmarks: [],
            }])),
        });
        if (saved.length) { get().persistNow(); } else { mmkv.remove(HISTORY_KEY); }
    },

    relinkMoved: (moves) => {
        if (moves.length === 0) {return;}
        set((state) => {
            const newHistory = new Map(state.history);
            for (const [oldPath, video] of moves) {
                const entry = newHistory.get(oldPath);
                if (!entry) {continue;}
                newHistory.delete(oldPath);
                // Already played from its new place: that entry is the newer truth.
                if (newHistory.has(video.path)) {continue;}
                newHistory.set(video.path, { ...entry, videoPath: video.path, contentUri: video.uri ?? entry.contentUri });
            }
            return { history: newHistory };
        });
        get().persistNow();
    },

    persistToStorage: () => {
        try {
            const state = get();
            mmkv.set(HISTORY_KEY, JSON.stringify(prune(state.history)));
        } catch (error) {
            console.error('[VideoHistoryStore] Persist error:', error);
        }
    },

    persistNow: () => {
        // Clear pending debounce timers
        if (persistTimer) {clearTimeout(persistTimer);}
        persistTimer = null;

        // Force synchronous save
        get().persistToStorage();
    },
}));

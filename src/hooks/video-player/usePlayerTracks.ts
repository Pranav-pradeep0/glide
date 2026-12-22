/**
 * usePlayerTracks Hook
 *
 * Manages audio and subtitle track selection, subtitle cue parsing,
 * and external subtitle handling.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SubtitleExtractor, SubtitleTrack } from '@/utils/SubtitleExtractor';
import { ExternalOpen, SubtitleCue } from '@/types';
import {
    CarriedTrack,
    NativeAudioTrack,
    ExternalSubtitle,
    UsePlayerTracksReturn,
    matchCarriedTrack,
    resolveSavedAudio,
} from './types';
import { findMatchingAudioTrack } from '@/utils/languages';
import { SubtitleCueStore } from '@/services/SubtitleCueStore';
import { EXTERNAL_SUBTITLE_INDEX, loadExternalSubtitle, saveExternalSubtitle } from '@/services/ExternalSubtitleStore';
import { SubtitleSelectionService } from '@/services/SubtitleSelectionService';
import { SubtitlePickerService } from '@/services/SubtitlePickerService';
import { searchSDHSubtitles, downloadSubtitle } from '@/utils/subdlApi';
import { isAbortError } from '@/utils/network';
import { FilenameParser } from '@/utils/FilenameParser';
import { pickReference, SubtitleAutoSync } from '@/services/SubtitleAutoSync';
import { mergeStreamCues, StreamCue } from '@/utils/mergeStreamCues';
import { useSubtitleCueStore } from '@/store/subtitleCueStore';

/** A cue that can carry a sound tag ([explosion], (footsteps), ♪); native reads the tags (HapticMeaning). */
const hasSoundTag = (text: string) => /[[(♪♫]/.test(text);
const tagCount = (cues: SubtitleCue[]) => cues.reduce((n, c) => n + (hasSoundTag(c.text) ? 1 : 0), 0);

// The SDH subtitle found for each video (null: none), so playing it again has the tags at once.
// ponytail: in memory, last 10 videos; persist it if a cold start should skip the search too.
const sdhFound = new Map<string, SubtitleCue[] | null>();

const NO_CUES: SubtitleCue[] = [];
/** A stream's subtitle track that has sent no cue this long is shown as nothing to wait for. */
const STREAM_CUES_WAIT_MS = 6000;

/** Embedded tracks, then subtitle files beside the video, then online. Null when none is SDH. */
async function findSDHCues(videoPath: string, videoName: string, imdbId: string | undefined, signal: AbortSignal) {
    const stopIfAborted = () => {
        if (signal.aborted) { throw Object.assign(new Error('SDH search stopped'), { name: 'AbortError' }); }
    };
    const tracks = await SubtitleCueStore.getTracks(videoPath);
    stopIfAborted();
    if (tracks.length > 0) {
        const found = await SubtitleSelectionService.findBestSDHByContent(tracks, async (index) => {
            stopIfAborted();
            return SubtitleCueStore.getCues(videoPath, index);
        }, 'en');
        if (found) { return found.cues; }
    }
    for (const path of await SubtitlePickerService.findMatchingSubtitles(videoPath)) {
        stopIfAborted();
        const picked = await SubtitlePickerService.loadFromPath(path);
        if (picked && SubtitleSelectionService.validateSDHContent(picked.cues).isSDH) { return picked.cues; }
    }
    stopIfAborted();
    const { subtitles } = await searchSDHSubtitles(videoName, 'en', imdbId, signal);
    const best = subtitles.find(s => s.hearingImpaired || (s.sdhScore ?? 0) > 5);
    if (!best) { return null; }
    const { season, episode } = FilenameParser.parse(videoName);
    return downloadSubtitle(best.downloadUrl, signal, season, episode);
}

// ============================================================================
// TYPES
// ============================================================================

interface UsePlayerTracksOptions {
    videoPath: string;
    currentTimeRef: React.MutableRefObject<number>;

    /** Look for an SDH subtitle in the background and hand its tags to haptics. */
    findHapticCues?: boolean;
    videoName?: string;
    imdbId?: string;
    initialAudioTrackId?: number;
    /** History's audio track, as the file names it; resolved against the list when it loads. */
    initialAudioFormatId?: string;
    initialAudioLanguage?: string;
    initialSubtitleTrackIndex?: number;

    subtitleDelay?: number; // in milliseconds
    defaultAudioLanguage?: string | null;

    /** The previous episode's choices (Next / Previous / autoplay); they beat this video's history. */
    carriedAudioTrack?: CarriedTrack;
    /** null: subtitles were off. The caller drops history's subtitle when this is set. */
    carriedSubtitleTrack?: CarriedTrack | null;
    /** Subtitle files the app that opened the video sent with it (Stremio's addons). */
    openerSubtitles?: ExternalOpen['subtitles'];
    /** A network stream: its built-in text subtitles come from the player as it loads the file (addStreamCues). */
    isStream?: boolean;
}

// ============================================================================
// HOOK
// ============================================================================

/**
 * Hook for managing audio and subtitle tracks.
 *
 * Features:
 * - Audio track loading from player onLoad
 * - Embedded subtitle track extraction via FFmpeg
 * - External subtitle file loading
 * - API subtitle support
 * - Current cue tracking for display
 * - SDH cues for haptic feedback
 */
export function usePlayerTracks(options: UsePlayerTracksOptions): UsePlayerTracksReturn {
    const { videoPath, currentTimeRef, findHapticCues, videoName, imdbId, initialAudioTrackId, initialAudioFormatId, initialAudioLanguage, initialSubtitleTrackIndex, subtitleDelay = 0, defaultAudioLanguage, carriedAudioTrack, carriedSubtitleTrack, openerSubtitles, isStream } = options;

    // ========================================================================
    // STATE
    // ========================================================================

    // Audio
    const [audioTracks, setAudioTracks] = useState<NativeAudioTrack[]>([]);
    // A carried choice waits for the track list; history is its fallback there.
    const [selectedAudioTrackId, setSelectedAudioTrackId] = useState<number | undefined>(
        carriedAudioTrack ? undefined : initialAudioTrackId,
    );

    // Sync initial audio track when it becomes available (hydration)
    useEffect(() => {
        if (carriedAudioTrack) {return;}
        if (initialAudioTrackId !== undefined && selectedAudioTrackId === undefined) {
            setSelectedAudioTrackId(initialAudioTrackId);
        }
    }, [initialAudioTrackId, carriedAudioTrack]);

    // Subtitles
    const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrack[]>([]);
    const [subtitleTracksReady, setSubtitleTracksReady] = useState(false);
    /** An embedded text track is being read out of the file; its cues are on the way. */
    const [subtitleCuesLoading, setSubtitleCuesLoading] = useState(false);
    const [selectedSubtitleTrackIndex, setSelectedSubtitleTrackIndex] = useState<number | null>(initialSubtitleTrackIndex ?? null);

    // Sync initial subtitle track when it becomes available (hydration)
    useEffect(() => {
        if (initialSubtitleTrackIndex !== undefined && selectedSubtitleTrackIndex === null) {
            setSelectedSubtitleTrackIndex(initialSubtitleTrackIndex);
        }
    }, [initialSubtitleTrackIndex]);


    const [subtitleCues, setSubtitleCues] = useState(NO_CUES);

    /**
     * Which subtitle track the native player should decode, as an **ordinal among subtitle
     * streams** — not ffmpeg's `index`, which counts video and audio streams too and so
     * would address the wrong track (or none).
     *
     * Only ever set for bitmap subtitles. Text subtitles come from the ffmpeg extraction
     * path, which haptics and negative subtitle delay both depend on.
     */
    const nativeTextTrackOrdinal = useMemo(() => {
        if (selectedSubtitleTrackIndex === null || selectedSubtitleTrackIndex === EXTERNAL_SUBTITLE_INDEX) {
            return -1;
        }
        const ordinal = subtitleTracks.findIndex(t => t.index === selectedSubtitleTrackIndex);
        if (ordinal < 0) {
            return -1;
        }
        if (subtitleTracks[ordinal]?.isBitmap || subtitleCues.length === 0) {
            return ordinal;
        }
        return -1;
    }, [selectedSubtitleTrackIndex, subtitleTracks, subtitleCues]);

    // External subtitles
    const [externalSubtitles, setExternalSubtitles] = useState<ExternalSubtitle[]>([]);
    const [currentExternalName, setCurrentExternalName] = useState<string | null>(null);

    // Subtitle files next to the video ("Film.srt", "Film.en.srt", local or on a share) go in
    // the Files list; none is turned on. The player mounts fresh per video, so this only adds.
    useEffect(() => {
        let mounted = true;
        (async () => {
            for (const path of await SubtitlePickerService.findMatchingSubtitles(videoPath)) {
                const picked = await SubtitlePickerService.loadFromPath(path);
                if (!mounted) {return;}
                if (!picked) {continue;}
                const isSDH = SubtitleSelectionService.validateSDHContent(picked.cues).isSDH;
                setExternalSubtitles(prev => (prev.some(s => s.name === picked.name)
                    ? prev : [...prev, { ...picked, isSDH, source: 'beside' }]));
            }
        })();
        return () => { mounted = false; };
    }, [videoPath]);

    // Haptic cues: sound alone drives haptics; a subtitle's sound tags only shape them.
    // Found automatically (background search, an embedded track), the one with more tags wins.
    const [hapticCues, setHapticCues] = useState<SubtitleCue[]>(() => sdhFound.get(videoPath) ?? []);
    const offerHapticCues = useCallback((cues: SubtitleCue[]) => {
        setHapticCues(prev => (tagCount(cues) > tagCount(prev) ? cues : prev));
    }, []);

    useEffect(() => {
        if (!findHapticCues || !videoName || sdhFound.has(videoPath)) {return;}
        const abort = new AbortController();
        findSDHCues(videoPath, videoName, imdbId, abort.signal).then(cues => {
            sdhFound.set(videoPath, cues);
            if (sdhFound.size > 10) {sdhFound.delete(sdhFound.keys().next().value!);}
            if (cues && !abort.signal.aborted) {offerHapticCues(cues);}
        }).catch(error => {
            if (!isAbortError(error)) {console.warn('[usePlayerTracks] SDH search failed:', error);}
        });
        return () => abort.abort();
    }, [findHapticCues, videoPath, videoName, imdbId, offerHapticCues]);

    // Refs
    const extractedSubtitlePathRef = useRef<string | null>(null);

    // ========================================================================
    // AUDIO TRACK HANDLING
    // ========================================================================

    /**
     * Set audio tracks from player onLoad event.
     * Called by parent component when native player reports available tracks.
     */
    const historyAudioResolvedRef = useRef(false);
    const setAudioTracksFromNative = useCallback((tracks: NativeAudioTrack[]) => {
        setAudioTracks(tracks);
        const fromHistory = initialAudioTrackId === undefined ? undefined : resolveSavedAudio(tracks, {
            id: initialAudioTrackId, formatId: initialAudioFormatId, language: initialAudioLanguage,
        });
        // History's id was taken as is until the list came; point it at the same track now, once.
        if (!carriedAudioTrack && fromHistory !== undefined && !historyAudioResolvedRef.current) {
            historyAudioResolvedRef.current = true;
            setSelectedAudioTrackId(fromHistory);
            return;
        }
        // Select first track by default if not already selected AND no initial selection was provided
        // (If initialAudioTrackId was provided, selectedAudioTrackId is already set to it)
        if (selectedAudioTrackId === undefined && tracks.length > 0) {
            if (carriedAudioTrack) {
                const carried = tracks[matchCarriedTrack(tracks.map(t => ({ ...t, title: t.name })), carriedAudioTrack)];
                const chosen = carried?.id ?? fromHistory;
                if (chosen !== undefined) {
                    setSelectedAudioTrackId(chosen);
                    return;
                }
            }

            // Check for preferred language using smart matching
            if (defaultAudioLanguage) {
                const matchedTrackId = findMatchingAudioTrack(tracks, defaultAudioLanguage);
                if (matchedTrackId !== undefined) {
                    if (__DEV__) {console.log('[usePlayerTracks] Auto-selecting audio track:', matchedTrackId, 'for preference:', defaultAudioLanguage);}
                    setSelectedAudioTrackId(matchedTrackId);
                    return;
                }
            }

            // Prefer the track selected by the native player (e.g. matching device language)
            const activeTrack = tracks.find(t => t.isSelected);
            if (activeTrack !== undefined) {
                if (__DEV__) {console.log('[usePlayerTracks] Using player-selected audio track:', activeTrack.id, activeTrack.name);}
                setSelectedAudioTrackId(activeTrack.id);
                return;
            }

            // Fallback to first track
            setSelectedAudioTrackId(tracks[0].id);
        }
    }, [selectedAudioTrackId, defaultAudioLanguage, carriedAudioTrack, initialAudioTrackId, initialAudioFormatId, initialAudioLanguage]);

    const savedAudioTrack = useMemo(() => {
        if (selectedAudioTrackId === undefined) {return undefined;}
        const track = audioTracks.find(t => t.id === selectedAudioTrackId);
        return { id: selectedAudioTrackId, formatId: track?.formatId, language: track?.language };
    }, [audioTracks, selectedAudioTrackId]);

    const selectAudioTrack = useCallback((trackId: number | null) => {
        setSelectedAudioTrackId(trackId === null ? undefined : trackId);
        if (__DEV__) {
            if (__DEV__) {console.log('[usePlayerTracks] Audio track selected:', trackId);}
        }
    }, []);

    // ========================================================================
    // EMBEDDED SUBTITLE HANDLING
    // ========================================================================

    // Load embedded subtitle tracks on mount
    useEffect(() => {
        let mounted = true;
        setSubtitleTracksReady(false);

        const loadSubtitleTracks = async () => {
            try {
                const tracks = await SubtitleCueStore.getTracks(videoPath);
                if (mounted && tracks.length > 0) {
                    setSubtitleTracks(tracks);
                    if (__DEV__) {
                        if (__DEV__) {console.log('[usePlayerTracks] Extracted subtitle tracks:', tracks.length);}
                    }
                }
            } catch (error) {
                if (__DEV__) {
                    console.error('[usePlayerTracks] Failed to load subtitle tracks:', error);
                }
            } finally {
                if (mounted) {setSubtitleTracksReady(true);}
            }
        };

        loadSubtitleTracks();

        return () => {
            mounted = false;
        };
    }, [videoPath]);

    // The previous episode's subtitle, found again in this file once its tracks are read.
    // Once only, so it never overrides a pick made here. No match leaves subtitles off.
    const carriedSubtitleApplied = useRef(!carriedSubtitleTrack);
    useEffect(() => {
        // Waits for a non-empty list: ffmpeg can come back empty and the player list later.
        if (carriedSubtitleApplied.current || !subtitleTracksReady || subtitleTracks.length === 0) {return;}
        carriedSubtitleApplied.current = true;
        const match = subtitleTracks[matchCarriedTrack(subtitleTracks, carriedSubtitleTrack!)];
        if (match) {setSelectedSubtitleTrackIndex(match.index);}
    }, [subtitleTracksReady, subtitleTracks, carriedSubtitleTrack]);

    const setSubtitleTracksFromPlayer = useCallback((tracks: SubtitleTrack[]) => {
        if (tracks && tracks.length > 0) {
            setSubtitleTracks(tracks);
            setSubtitleTracksReady(true);
        }
    }, []);

    // A stream's built-in text subtitles: native reads every text track as the file loads and sends
    // the cues in batches. Kept per track (the player's ordinal), so switching track is instant.
    const streamCuesRef = useRef(new Map<number, SubtitleCue[]>());
    const streamOrdinalRef = useRef(-1);
    useEffect(() => { streamCuesRef.current.clear(); }, [videoPath]);

    // The built-in text track auto sync can use as a timing reference (read on demand, no re-render).
    const subtitleTracksRef = useRef(subtitleTracks);
    subtitleTracksRef.current = subtitleTracks;
    const referenceLogged = useRef(-1);
    const getReferenceCues = useCallback((): SubtitleCue[] | null => {
        const pick = pickReference(subtitleTracksRef.current, streamCuesRef.current);
        if ((pick?.ordinal ?? -1) !== referenceLogged.current) {
            referenceLogged.current = pick?.ordinal ?? -1;
            SubtitleAutoSync.log(pick ? `reference pick: track=${pick.ordinal} cues=${pick.cues.length}` : 'reference pick: none');
        }
        return pick?.cues ?? null;
    }, []);

    const addStreamCues = useCallback((batch: Array<StreamCue & { track: number }>) => {
        const byTrack = new Map<number, StreamCue[]>();
        for (const c of batch) {
            const list = byTrack.get(c.track);
            if (list) { list.push(c); } else { byTrack.set(c.track, [c]); }
        }
        byTrack.forEach((cues, track) => {
            const prev = streamCuesRef.current.get(track) ?? NO_CUES;
            const next = mergeStreamCues(prev, cues);
            if (next.length === prev.length) {return;} // only repeats after a seek
            streamCuesRef.current.set(track, next);
            if (track !== streamOrdinalRef.current) {return;}
            setSubtitleCues(next);
            setSubtitleCuesLoading(false);
            // The line native drew while there was no list would otherwise stay until the next cue.
            if (prev.length === 0) { useSubtitleCueStore.getState().clearCue(); }
        });
    }, []);

    // Extract and parse selected subtitle track
    useEffect(() => {
        let mounted = true;
        let waiting: ReturnType<typeof setTimeout> | undefined;
        streamOrdinalRef.current = -1;

        const extractSubtitle = async () => {
            // No subtitle selected
            if (selectedSubtitleTrackIndex === null) {
                setSubtitleCues(NO_CUES);
                return;
            }

            // External subtitle
            if (selectedSubtitleTrackIndex === EXTERNAL_SUBTITLE_INDEX) {
                // Cues already set by loadExternalCues
                return;
            }

            // Bitmap subtitles (PGS, VobSub) are decoded and rendered natively by Media3's
            // SubtitleView over the video surface. ffmpeg cannot give us text for them, so
            // the extraction path below is skipped entirely.
            const selectedTrack = subtitleTracks.find(t => t.index === selectedSubtitleTrackIndex);
            if (selectedTrack && selectedTrack.isBitmap) {
                if (__DEV__) {console.log(`[usePlayerTracks] Bitmap subtitle (${selectedTrack.codec}) — rendering natively`);}
                setSubtitleCues(NO_CUES);
                return;
            }

            if (isStream) {
                // Waits for the track list; this runs again when it arrives.
                const ordinal = selectedTrack ? subtitleTracks.indexOf(selectedTrack) : -1;
                if (ordinal < 0) {return;}
                streamOrdinalRef.current = ordinal;
                const have = streamCuesRef.current.get(ordinal) ?? NO_CUES;
                setSubtitleCues(have);
                if (have.length === 0) {
                    // Loading while the first cues are on their way; a track with no early dialogue stops waiting.
                    setSubtitleCuesLoading(true);
                    waiting = setTimeout(() => setSubtitleCuesLoading(false), STREAM_CUES_WAIT_MS);
                }
                return;
            }

            setSubtitleCuesLoading(true);
            try {
                const cues = await SubtitleCueStore.getCues(videoPath, selectedSubtitleTrackIndex);
                if (!mounted) {return;}

                if (cues && cues.length > 0) {
                    setSubtitleCues(cues);
                    offerHapticCues(cues);
                    if (__DEV__) {
                        if (__DEV__) {console.log(`[usePlayerTracks] Subtitle loaded: ${cues.length} cues`);}
                    }
                } else if (mounted) {
                    setSubtitleCues(NO_CUES);
                }
            } catch (error) {
                if (__DEV__) {
                    console.error('[usePlayerTracks] Failed to load cues from store:', error);
                }
                if (mounted) {
                    setSubtitleCues(NO_CUES);
                }
            } finally {
                if (mounted) {setSubtitleCuesLoading(false);}
            }
        };

        extractSubtitle();

        return () => {
            mounted = false;
            clearTimeout(waiting);
            setSubtitleCuesLoading(false);
        };
    }, [selectedSubtitleTrackIndex, videoPath, subtitleTracks, offerHapticCues, isStream]);

    // Nothing is evicted on unmount. SubtitleCueStore is an LRU of five videos, and that
    // is the memory bound; evicting here threw away the very entry it exists to keep, so
    // going back into a video you just left re-extracted its subtitles from scratch.

    const selectSubtitleTrack = useCallback((trackIndex: number | null) => {
        setSelectedSubtitleTrackIndex(trackIndex);
        // Clear external name if selecting embedded track
        if (trackIndex !== EXTERNAL_SUBTITLE_INDEX) {
            setCurrentExternalName(null);
        }
        if (__DEV__) {
            if (__DEV__) {console.log('[usePlayerTracks] Subtitle track selected:', trackIndex);}
        }
    }, []);

    // ========================================================================
    // EXTERNAL SUBTITLE HANDLING
    // ========================================================================

    /**
     * Load external subtitle cues (from file picker or API download).
     */
    const loadExternalCues = useCallback((cues: SubtitleCue[], name: string, isSDH: boolean, source: ExternalSubtitle['source'] = 'file') => {
        if (!cues || cues.length === 0) {return;}

        // Set as current display subtitle; one you pick with sound tags also shapes haptics.
        setSubtitleCues(cues);
        if (tagCount(cues) > 0) {setHapticCues(cues);}
        setSelectedSubtitleTrackIndex(EXTERNAL_SUBTITLE_INDEX);
        setCurrentExternalName(name);

        // Add to external subtitles list if not already there
        setExternalSubtitles(prev => {
            const exists = prev.some(s => s.name === name);
            if (exists) {return prev;}
            return [...prev, { name, cues, isSDH, source }];
        });

        saveExternalSubtitle({ videoPath, name, isSDH, cues, source });

        if (__DEV__) {
            if (__DEV__) {console.log('[usePlayerTracks] Loaded external subtitle:', name, cues.length, 'cues', isSDH ? '(SDH)' : '');}
        }
    }, [videoPath]);

    // History records "external" but not the cues: bring back the saved file, or fall back to Off.
    useEffect(() => {
        if (initialSubtitleTrackIndex !== EXTERNAL_SUBTITLE_INDEX) {return;}
        let mounted = true;
        loadExternalSubtitle(videoPath).then(saved => {
            if (!mounted) {return;}
            if (!saved) {
                setSelectedSubtitleTrackIndex(null);
                return;
            }
            loadExternalCues(saved.cues, saved.name, saved.isSDH, saved.source);
        });
        return () => { mounted = false; };
    }, [videoPath, initialSubtitleTrackIndex, loadExternalCues]);

    // Subtitles the opening app sent: all in the Files list, the first it marked enabled turned on.
    useEffect(() => {
        if (!openerSubtitles?.length) {return;}
        let mounted = true;
        const firstEnabled = openerSubtitles.findIndex(s => s.enable);
        openerSubtitles.forEach(async (sub, i) => {
            const picked = await SubtitlePickerService.loadFromUri(sub.uri, sub.name);
            if (!mounted || !picked) {return;}
            const isSDH = SubtitleSelectionService.validateSDHContent(picked.cues).isSDH;
            // Listed first, so loadExternalCues finds it there and keeps its source.
            setExternalSubtitles(prev => (prev.some(s => s.name === picked.name)
                ? prev : [...prev, { ...picked, isSDH, source: 'opener' }]));
            if (i === firstEnabled) {loadExternalCues(picked.cues, picked.name, isSDH);}
        });
        return () => { mounted = false; };
    }, [openerSubtitles, loadExternalCues]);

    // ========================================================================
    // SELECTORS FOR COMPONENT PROPS
    // ========================================================================

    const audioTracksForSelector = useMemo(() =>
        audioTracks.map((track) => ({
            index: track.id,
            type: 'audio' as const,
            codec: track.codec,
            language: track.language,
            title: track.label,
            name: track.name,
            channels: track.channels,
            isDefault: !!track.isDefault,
        })),
        [audioTracks]
    );

    const subtitleTracksForSelector = useMemo(() =>
        subtitleTracks.map((track) => ({
            index: track.index,
            type: 'subtitle' as const,
            codec: track.codec,
            language: track.language || 'und',
            title: track.title || `Subtitle ${track.index}`,
            isDefault: track.isDefault || false,
        })),
        [subtitleTracks]
    );

    // ========================================================================
    // RETURN
    // ========================================================================

    return useMemo(() => ({
        // Audio
        audioTracks,
        selectedAudioTrackId,
        savedAudioTrack,
        selectAudioTrack,

        // Subtitles
        subtitleTracks,
        subtitleTracksReady,
        subtitleCuesLoading,
        selectedSubtitleTrackIndex,
        subtitleCues,
        nativeTextTrackOrdinal,
        selectSubtitleTrack,

        // External
        externalSubtitles,
        currentExternalName,
        loadExternalCues,
        getReferenceCues,

        // Haptic
        hapticCues,

        // Selectors
        audioTracksForSelector,
        subtitleTracksForSelector,

        // For parent to set audio tracks from native player
        setAudioTracksFromNative,
        setSubtitleTracksFromPlayer,
        addStreamCues,
    }), [
        audioTracks, selectedAudioTrackId, selectAudioTrack,
        subtitleTracks, subtitleTracksReady, subtitleCuesLoading, selectedSubtitleTrackIndex, subtitleCues, selectSubtitleTrack,
        externalSubtitles, currentExternalName, loadExternalCues, getReferenceCues,
        hapticCues,
        audioTracksForSelector, subtitleTracksForSelector,
        setAudioTracksFromNative,
        setSubtitleTracksFromPlayer,
        addStreamCues,
    ]);
}

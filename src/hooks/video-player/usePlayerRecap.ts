import { useState, useRef, useEffect, useCallback } from 'react';
import { SubtitleCue } from '@/types';
import { SubtitleTrack } from '@/utils/SubtitleExtractor';
import { RecapService } from '@/services/RecapService';
import { RECAP_AVAILABLE } from '@/utils/constants';

interface UsePlayerRecapOptions {
    videoPath: string;
    videoName: string;
    cleanTitle?: string;
    albumName?: string | null;
    imdbId?: string;
    isNetworkStream: boolean;
    resumePosition: number;
    subtitleTracks: SubtitleTrack[];
    subtitleTracksReady: boolean;
    subtitleCues: SubtitleCue[];
    /** Subtitle offset (ms) and retiming ratio, so "up to here" means the cues seen so far. */
    subtitleDelayMs: number;
    subtitleRatio: number;
    onPause: () => void;
    onDismissResumeModal: () => void;
    /** A recap that could not be made closes and the video carries on. */
    onPlay: () => void;
    showToast: (msg: string) => void;
}

export function usePlayerRecap({
    videoPath,
    videoName,
    cleanTitle,
    albumName,
    imdbId,
    isNetworkStream,
    resumePosition,
    subtitleTracks,
    subtitleTracksReady,
    subtitleCues,
    subtitleDelayMs,
    subtitleRatio,
    onPause,
    onDismissResumeModal,
    onPlay,
    showToast,
}: UsePlayerRecapOptions) {
    const cuePosition = RecapService.toCueTime(resumePosition, subtitleDelayMs, subtitleRatio);
    const [recapVisible, setRecapVisible] = useState(false);
    const [recapText, setRecapText] = useState<string | null>(null);
    const [isGeneratingRecap, setIsGeneratingRecap] = useState(false);
    const [recapLoadingMessage, setRecapLoadingMessage] = useState<string | undefined>(undefined);
    const [isRecapEligible, setIsRecapEligible] = useState(false);
    const [recapChecked, setRecapChecked] = useState(!RECAP_AVAILABLE);

    // A recap covers everything up to resumePosition; a later long-pause prompt moves it.
    useEffect(() => setRecapText(null), [resumePosition]);

    const isMounted = useRef(true);
    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    const subtitleCuesRef = useRef(subtitleCues);
    subtitleCuesRef.current = subtitleCues;

    useEffect(() => {
        let isActive = true;

        const evaluateRecapEligibility = async () => {
            if (!RECAP_AVAILABLE) {
                if (isActive) {
                    setIsRecapEligible(false);
                    setRecapChecked(true);
                }
                return;
            }

            if (
                isNetworkStream ||
                !resumePosition ||
                resumePosition <= 120 ||
                (!imdbId && !albumName)
            ) {
                if (isActive) {
                    setIsRecapEligible(false);
                    setRecapChecked(true);
                }
                return;
            }

            // An empty track list before discovery finishes means "not yet", not "none".
            if (!subtitleTracksReady) {
                if (isActive) {
                    setRecapChecked(false);
                }
                return;
            }

            const result = await RecapService.getRecapEligibility(
                videoPath,
                subtitleTracks,
                subtitleCuesRef.current,
                cuePosition
            );

            if (isActive) {
                setIsRecapEligible(result.eligible);
                setRecapChecked(true);
            }
        };

        evaluateRecapEligibility();

        return () => {
            isActive = false;
        };
    }, [
        videoPath,
        resumePosition,
        cuePosition,
        isNetworkStream,
        subtitleTracksReady,
        imdbId,
        albumName,
        subtitleTracks,
        subtitleCues,
    ]);

    const recapRunRef = useRef(0);
    const cancelRecap = useCallback(() => { recapRunRef.current++; }, []);

    /** Recap from the video page: the panel, loading, as soon as the video shows; the trigger fills it. */
    const openRecapEarly = useCallback(() => {
        onPause();
        onDismissResumeModal();
        setRecapVisible(true);
        setIsGeneratingRecap(true);
    }, [onPause, onDismissResumeModal]);

    const handleRecapTrigger = useCallback(async () => {
        if (isNetworkStream) { return; }

        if (!RECAP_AVAILABLE) {
            showToast('Recap is not available in this build');
            return;
        }

        if (recapText) {
            onPause();
            onDismissResumeModal();
            setRecapVisible(true);
            return;
        }

        // Opened early (Recap from the video page) and then not possible: close it again.
        const shut = () => { setRecapVisible(false); setIsGeneratingRecap(false); };
        if (!resumePosition) { shut(); return; }

        if (!isRecapEligible) {
            shut();
            showToast('Recap unavailable for this title');
            return;
        }

        onPause();
        onDismissResumeModal();
        setRecapVisible(true);
        setIsGeneratingRecap(true);
        // Closing Recap bumps the run, so a late result can't unpause or toast.
        const run = ++recapRunRef.current;
        const stale = () => !isMounted.current || recapRunRef.current !== run;

        const setFeedback = (msg: string) => {
            if (isMounted.current) {
                setRecapLoadingMessage(msg);
            }
        };

        try {
            setFeedback('Analyzing subtitles...');
            const dialogue = await RecapService.getDialogueForRecap(
                videoPath,
                subtitleTracks,
                subtitleCuesRef.current,
                cuePosition,
                cleanTitle || videoName
            );

            if (stale()) { return; }

            if (!dialogue) {
                setRecapText(null);
                setRecapVisible(false);
                setIsGeneratingRecap(false);
                setRecapLoadingMessage(undefined);
                showToast('Not enough dialogue for a recap');
                onPlay();
                return;
            }

            setFeedback('Generating your recap...');
            const summary = await RecapService.generateRecap(dialogue, cleanTitle || videoName);

            if (stale()) { return; }

            if (summary) {
                setRecapText(summary);
                setRecapLoadingMessage(undefined);
            } else {
                setRecapText(null);
                setRecapVisible(false);
                setRecapLoadingMessage(undefined);
                showToast('Recap generation failed');
                onPlay();
            }
        } catch (error) {
            console.error('[usePlayerRecap] Recap error:', error);
            if (!stale()) {
                setRecapText(null);
                setRecapVisible(false);
                setRecapLoadingMessage(undefined);
                showToast('Recap generation error');
                onPlay();
            }
        } finally {
            if (isMounted.current) {
                setIsGeneratingRecap(false);
            }
        }
    }, [
        isNetworkStream,
        recapText,
        resumePosition,
        cuePosition,
        isRecapEligible,
        onPause,
        onDismissResumeModal,
        onPlay,
        showToast,
        videoPath,
        subtitleTracks,
        cleanTitle,
        videoName,
    ]);

    return {
        recapVisible,
        setRecapVisible,
        recapText,
        isGeneratingRecap,
        setIsGeneratingRecap,
        recapLoadingMessage,
        setRecapLoadingMessage,
        isRecapEligible,
        recapChecked,
        handleRecapTrigger,
        cancelRecap,
        openRecapEarly,
    };
}

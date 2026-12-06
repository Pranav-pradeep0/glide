import { useState, useMemo, useEffect, useRef, useCallback, type RefObject } from 'react';
import { formatTime } from './types';
import { RECAP_AVAILABLE } from '@/utils/constants';

const RECAP_INACTIVITY_THRESHOLD = 5 * 60 * 1000; // 5 minutes
/** How long the Resumed card stays while the video plays. */
export const RESUMED_CARD_MS = 8000;

interface UseResumePlaybackOptions {
    /** No saved position to offer: a stream with no history, or another app's, which sends its own. */
    noResume: boolean;
    resumePosition: number;
    imdbId?: string;
    albumName?: string | null;
    isRecapEligible: boolean;
    recapVisible: boolean;
    isPaused: boolean;
    /** The video is showing: the card's time runs from here. */
    started: boolean;
    /** No prompt now: in PiP, or opened from it, where nothing can answer it. */
    promptBlocked: boolean;
    currentTimeRef: RefObject<number>;
    /** The long-pause prompt offers to resume from here, not from where the video was opened. */
    onPromptPosition: (seconds: number) => void;
    onPlay: () => void;
    onSeekToStart: () => void;
    onRecap: () => void;
    onRestartPersist: () => void;
}

export function useResumePlayback({
    noResume,
    resumePosition,
    imdbId,
    albumName,
    isRecapEligible,
    recapVisible,
    isPaused,
    started,
    promptBlocked,
    currentTimeRef,
    onPromptPosition,
    onPlay,
    onSeekToStart,
    onRecap,
    onRestartPersist,
}: UseResumePlaybackOptions) {
    const shouldResume = useMemo(() => {
        return !noResume && !!(resumePosition && resumePosition > 15);
    }, [resumePosition, noResume]);

    // A resumed video plays at once (board page 2); the card offers Start over and Recap. Blocked
    // (PiP, a fallback source): no card, it simply plays on.
    const [resumeModalVisible, setResumeModalVisible] = useState(shouldResume && !promptBlocked);

    const resumeModalData = useMemo(() => {
        if (!resumePosition) { return null; }
        return {
            formattedTime: formatTime(resumePosition),
            showRecap: RECAP_AVAILABLE && !noResume && resumePosition > 120 && (!!imdbId || !!albumName) && isRecapEligible,
        };
    }, [resumePosition, imdbId, albumName, noResume, isRecapEligible]);

    // A long break, paused 5+ minutes: the same card comes back, at where the pause began. Time in
    // Recap is not a break.
    useEffect(() => {
        if (!isPaused || resumeModalVisible || recapVisible || noResume || promptBlocked) { return; }
        const id = setTimeout(() => {
            onPromptPosition(currentTimeRef.current);
            setResumeModalVisible(true);
        }, RECAP_INACTIVITY_THRESHOLD);
        return () => clearTimeout(id);
    }, [isPaused, resumeModalVisible, recapVisible, noResume, promptBlocked, onPromptPosition, currentTimeRef]);

    // It goes after [RESUMED_CARD_MS] of playing; paused, it waits.
    useEffect(() => {
        if (!resumeModalVisible || isPaused || !started) { return; }
        const id = setTimeout(() => setResumeModalVisible(false), RESUMED_CARD_MS);
        return () => clearTimeout(id);
    }, [resumeModalVisible, isPaused, started]);

    // The screen passes fresh closures each render; a ref keeps this handler stable.
    const actionsRef = useRef({ onPlay, onRestartPersist, onSeekToStart, onRecap });
    actionsRef.current = { onPlay, onRestartPersist, onSeekToStart, onRecap };
    const handleResumeModalAction = useCallback((action: 'restart' | 'recap') => {
        const actions = actionsRef.current;
        if (action === 'restart') {
            actions.onRestartPersist();
            setResumeModalVisible(false);
            actions.onSeekToStart();
            actions.onPlay();
        } else {
            actions.onRecap();
        }
    }, []);

    return {
        resumeModalVisible,
        setResumeModalVisible,
        resumeModalData,
        handleResumeModalAction,
    };
}

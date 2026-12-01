import { useState, useMemo, useEffect, useRef, useCallback, type RefObject } from 'react';
import { formatTime } from './types';
import { RECAP_AVAILABLE } from '@/utils/constants';

const RECAP_INACTIVITY_THRESHOLD = 5 * 60 * 1000; // 5 minutes

interface UseResumePlaybackOptions {
    /** No saved position to offer: a stream with no history, or another app's, which sends its own. */
    noResume: boolean;
    resumePosition: number;
    savedDuration?: number;
    imdbId?: string;
    albumName?: string | null;
    isRecapEligible: boolean;
    recapChecked: boolean;
    recapVisible: boolean;
    isPaused: boolean;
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
    savedDuration,
    imdbId,
    albumName,
    isRecapEligible,
    recapChecked,
    recapVisible,
    isPaused,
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

    // Blocked means resume: the media already opens at the saved position.
    const [resumeModalVisible, setResumeModalVisible] = useState(shouldResume && !promptBlocked);

    const resumeModalData = useMemo(() => {
        if (!resumePosition) { return null; }

        const remaining = savedDuration ? Math.max(0, savedDuration - resumePosition) : 0;
        const finishBy = savedDuration
            ? new Date(Date.now() + remaining * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : undefined;

        return {
            formattedTime: formatTime(resumePosition),
            remainingTime: savedDuration ? remaining : undefined,
            finishByTime: finishBy,
            showRecap: RECAP_AVAILABLE && !noResume && resumePosition > 120 && (!!imdbId || !!albumName)
                && (isRecapEligible || !recapChecked),
            recapChecking: !recapChecked,
        };
    }, [resumePosition, savedDuration, imdbId, albumName, noResume, isRecapEligible, recapChecked]);

    // A long break, paused 5+ minutes: offer Continue watching (and Recap) the moment it becomes
    // one, so Play or a return to Glide never shows the video moving before the prompt. In the
    // background the timer waits and fires on return, before anything plays. Time spent in the
    // prompt or in Recap is not a break, or Resume after a slow read would ask again.
    useEffect(() => {
        if (!isPaused || resumeModalVisible || recapVisible || noResume || promptBlocked) { return; }
        const id = setTimeout(() => {
            onPromptPosition(currentTimeRef.current);
            setResumeModalVisible(true);
        }, RECAP_INACTIVITY_THRESHOLD);
        return () => clearTimeout(id);
    }, [isPaused, resumeModalVisible, recapVisible, noResume, promptBlocked, onPromptPosition, currentTimeRef]);

    // Closing the prompt any way (X, outside, Back) carries on playing, like Resume.
    const closeResumeModal = useCallback(() => {
        setResumeModalVisible(false);
        onPlay();
    }, [onPlay]);

    // The screen passes fresh closures each render; a ref keeps this handler (and the modal's memo) stable.
    const actionsRef = useRef({ onPlay, onRestartPersist, onSeekToStart, onRecap });
    actionsRef.current = { onPlay, onRestartPersist, onSeekToStart, onRecap };
    const handleResumeModalAction = useCallback((action: 'resume' | 'restart' | 'recap') => {
        const actions = actionsRef.current;
        if (action === 'resume') {
            setResumeModalVisible(false);
            actions.onPlay();
        } else if (action === 'restart') {
            actions.onRestartPersist();
            setResumeModalVisible(false);
            actions.onSeekToStart();
            actions.onPlay();
        } else if (action === 'recap') {
            actions.onRecap();
        }
    }, []);

    return {
        resumeModalVisible,
        setResumeModalVisible,
        closeResumeModal,
        resumeModalData,
        handleResumeModalAction,
    };
}

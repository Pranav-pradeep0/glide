/**
 * Runs SubtitleAutoSync and applies its answer all-or-nothing.
 *
 * - Automatic: once per external subtitle, and only while the sync is untouched (0, ratio 1). An
 *   external .srt is where sync is usually wrong; a delay the user set is never overruled.
 * - Manual: the sync panel's Auto button, any subtitle, always applies a confident answer.
 * - Streams are not read again: they listen to the audio the player plays (SubtitleAutoSync.listen)
 *   and try after a couple of minutes of playing (streamRunDue). Only a success is announced.
 *
 * An answer is dropped if the subtitle changed while it was being worked out, so a result is
 * never applied to cues it was not computed for.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { SubtitleCue } from '@/types';
import { AutoSyncResult, streamRunDue, SubtitleAutoSync } from '@/services/SubtitleAutoSync';

interface Options {
    videoPath: string;
    cues: SubtitleCue[];
    isExternal: boolean;
    /** A network stream: analysed from the audio being played, not from the file. */
    isStream: boolean;
    /** Audio is playing now (not paused). Streams only listen, and count time, while it is. */
    playing: boolean;
    currentTimeRef: React.MutableRefObject<number>;
    delayMs: number;
    /** Frame-rate retiming, applied with the delay: a cue at c is shown at c * ratio + delay. */
    ratio: number;
    setDelay: (ms: number) => void;
    setRatio: (ratio: number) => void;
    showToast: (message: string) => void;
    /** The heard audio track's container id (NativeAudioTrack.formatId); auto sync listens to that track. */
    selectedAudioFormatId?: string;
    audioTracksLoaded?: boolean;
}

/** `next` holds every cue of `prev` (same objects) and maybe more. */
const isGrowthOf = (prev: SubtitleCue[], next: SubtitleCue[]) => {
    if (next.length < prev.length) {return false;}
    const all = new Set(next);
    return prev.every(c => all.has(c));
};

/** One line for a result, shared by the toast and the sync panel. */
export function describeAutoSync(result: AutoSyncResult): string {
    switch (result.kind) {
        case 'synced': {
            const s = (Math.abs(result.delayMs) / 1000).toFixed(2);
            const moved = `${s} s ${result.delayMs > 0 ? 'later' : 'earlier'}`;
            if (result.ratio !== 1) {
                const retimed = 'Subtitles retimed for a different frame rate';
                return Math.abs(result.delayMs) < 100 ? retimed : `${retimed}, moved ${moved}`;
            }
            if (Math.abs(result.delayMs) < 100) {return 'Subtitles already in sync';}
            return `Subtitles moved ${moved}`;
        }
        // ponytail: placeholder wording until the owner picks; same as 'unsure'.
        case 'too-little':
        case 'unsure': return 'Couldn’t auto sync: the dialogue isn’t clear enough here. Try Pick a line.';
        case 'too-few-cues': return 'Couldn’t auto sync: this subtitle has too little dialogue.';
        case 'no-audio': return 'Couldn’t auto sync: this video’s audio can’t be read.';
        case 'failed': return 'Auto sync failed. Try again, or use Pick a line.';
    }
}

/** How often a stream checks whether it has played long enough; nothing else runs between. */
const STREAM_TICK_S = 15;

export function useSubtitleAutoSync({
    videoPath, cues, isExternal, isStream, playing, currentTimeRef, delayMs, ratio, setDelay, setRatio, showToast,
    selectedAudioFormatId, audioTracksLoaded,
}: Options) {
    const [running, setRunning] = useState(false);
    const runningRef = useRef(false);
    const cuesRef = useRef(cues);
    cuesRef.current = cues;
    // Untouched: no delay and no retiming. Anything else is the user's (or an earlier run's).
    const untouched = delayMs === 0 && ratio === 1;
    const untouchedRef = useRef(untouched);
    untouchedRef.current = untouched;
    const audioTrackRef = useRef(selectedAudioFormatId);
    audioTrackRef.current = selectedAudioFormatId;

    const run = useCallback(async (manual: boolean): Promise<AutoSyncResult | null> => {
        if (runningRef.current || cues.length === 0) {return null;}
        runningRef.current = true;
        setRunning(true);
        const analysed = cues;
        try {
            const result = await SubtitleAutoSync.compute(videoPath, analysed, currentTimeRef.current, audioTrackRef.current, isStream);
            if (cuesRef.current !== analysed) {return null;}   // subtitle changed meanwhile
            // An automatic answer yields to anything the user set while it ran.
            if (!manual && !untouchedRef.current) {return null;}
            // Delay and ratio together; a plain answer sets any earlier retiming back to 1.
            if (result.kind === 'synced') {
                setDelay(result.delayMs);
                setRatio(result.ratio);
            }
            // A manual run reports in the sync panel; an automatic one has only the toast, and
            // says it was automatic, since nobody asked for it.
            // On a stream a miss is silent: it was only a try, and the next one is minutes away.
            if (!manual && (!isStream || result.kind === 'synced')) {
                const message = describeAutoSync(result);
                showToast(result.kind === 'synced' ? `Auto sync: ${message}` : message);
            }
            return result;
        } finally {
            runningRef.current = false;
            setRunning(false);
        }
    }, [isStream, cues, videoPath, currentTimeRef, setDelay, setRatio, showToast]);

    // A frame-rate ratio belongs to the subtitle it was worked out for: another one starts at 1,
    // else a correctly timed track drifts ~2.5 min an hour and is never "untouched" to auto sync.
    // The first cues keep the ratio saved for this video.
    const ratioRef = useRef(ratio);
    ratioRef.current = ratio;
    const shownCues = useRef<SubtitleCue[] | null>(null);
    useEffect(() => {
        if (cues.length === 0) {return;}
        // A stream's built-in subtitle grows as it loads (same cues, more of them): still the same subtitle.
        if (shownCues.current && shownCues.current !== cues && ratioRef.current !== 1 && !isGrowthOf(shownCues.current, cues)) {setRatio(1);}
        shownCues.current = cues;
    }, [cues, setRatio]);

    const attempted = useRef<SubtitleCue[] | null>(null);
    useEffect(() => {
        if (isStream || !isExternal || cues.length === 0 || !untouched) {return;}
        if (audioTracksLoaded === false) {return;}
        // A run for the previous subtitle is still going; this effect runs again when it ends.
        if (running) {return;}
        if (attempted.current === cues) {return;}
        attempted.current = cues;
        run(false);
    }, [isStream, isExternal, cues, untouched, audioTracksLoaded, running, run]);

    // Streams: listen whenever a subtitle is shown and the video plays (in picture-in-picture and
    // with the screen off too), so a manual Auto has audio to use. A slow timer counts playing
    // time (a ref, no re-render) only while an automatic try is still wanted: an external
    // subtitle, untouched, unanswered.
    const [settled, setSettled] = useState(false);
    const playedS = useRef(0);
    const tries = useRef({ count: 0, last: undefined as AutoSyncResult['kind'] | undefined });
    useEffect(() => {
        playedS.current = 0;
    }, [videoPath]);
    useEffect(() => {
        setSettled(false);
        tries.current = { count: 0, last: undefined };
    }, [cues]);
    const runRef = useRef(run);
    runRef.current = run;
    const listening = isStream && cues.length > 0 && playing;
    useEffect(() => {
        if (!listening) {return;}
        SubtitleAutoSync.listen(true);
        return () => SubtitleAutoSync.listen(false);
    }, [listening]);
    const waiting = listening && isExternal && untouched && !settled;
    useEffect(() => {
        if (!waiting) {return;}
        const id = setInterval(() => {
            playedS.current += STREAM_TICK_S;
            const t = tries.current;
            if (runningRef.current || !streamRunDue(playedS.current, t.count, t.last)) {return;}
            t.count++;
            runRef.current(false).then(result => {
                t.last = result?.kind;
                if (result?.kind === 'synced') {setSettled(true);}
            });
        }, STREAM_TICK_S * 1000);
        return () => clearInterval(id);
    }, [waiting]);

    return { runAutoSync: () => run(true), autoSyncRunning: running };
}

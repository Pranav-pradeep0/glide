/**
 * Runs SubtitleAutoSync and applies its answer all-or-nothing.
 *
 * - Automatic: once per external subtitle, and only while the sync is untouched (0, ratio 1). An
 *   external .srt is where sync is usually wrong; a delay the user set is never overruled.
 * - Manual: the sync panel's Auto button, any subtitle, always applies a confident answer.
 * - Streams are not read again. An external subtitle is synced to the stream's built-in dialogue subtitle
 *   when there is one (reference), else to the audio the player plays (SubtitleAutoSync.listen);
 *   tries follow streamRunDue / referenceRunDue. Only a success is announced. After a success that had
 *   no frame-rate evidence (under 10 min), one 'refine' run looks again once there is enough.
 *
 * An answer is dropped if the subtitle changed while it was being worked out, so a result is
 * never applied to cues it was not computed for.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { SubtitleCue } from '@/types';
import {
    AutoSyncResult, RATIO_SPAN_S, referenceRunDue, streamRunDue, SubtitleAutoSync,
} from '@/services/SubtitleAutoSync';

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
    /** A stream's built-in dialogue subtitle (in step with its video), or null; read on demand. */
    getReferenceCues?: () => SubtitleCue[] | null;
}

/** `next` holds every cue of `prev` (same objects) and maybe more. */
const isGrowthOf = (prev: SubtitleCue[], next: SubtitleCue[]) => {
    if (next.length < prev.length) {return false;}
    const all = new Set(next);
    return prev.every(c => all.has(c));
};
/** The same subtitle: unchanged, or a stream's built-in one that has loaded more cues. */
const sameSubtitle = (a: SubtitleCue[], b: SubtitleCue[]) => a === b || isGrowthOf(a, b);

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
        case 'too-little': return 'Couldn’t auto sync yet: keep watching a minute or two and try again.';
        case 'unsure': return 'Couldn’t auto sync: the dialogue isn’t clear enough here. Try Pick a line.';
        case 'too-few-cues': return 'Couldn’t auto sync: this subtitle has too little dialogue.';
        case 'no-audio': return 'Couldn’t auto sync: this video’s audio can’t be read.';
        case 'failed': return 'Auto sync failed. Try again, or use Pick a line.';
    }
}

/** How often a stream checks whether it has played long enough; nothing else runs between. */
const STREAM_TICK_S = 15;
/** A refine run is given up after this many playing seconds or this many tries. */
const REFINE_UNTIL_S = 3600;
const REFINE_TRIES = 3;
/** A refine answer replaces the first one only if the delay moved more than this. */
const REFINE_MOVED_MS = 300;

type Source = 'reference' | 'heard';
type Mode = 'auto' | 'manual' | 'refine';

export function useSubtitleAutoSync({
    videoPath, cues, isExternal, isStream, playing, currentTimeRef, delayMs, ratio, setDelay, setRatio, showToast,
    selectedAudioFormatId, audioTracksLoaded, getReferenceCues,
}: Options) {
    const [running, setRunning] = useState(false);
    const runningRef = useRef(false);
    const cuesRef = useRef(cues);
    cuesRef.current = cues;
    // Untouched: no delay and no retiming. Anything else is the user's (or an earlier run's).
    const untouched = delayMs === 0 && ratio === 1;
    const untouchedRef = useRef(untouched);
    untouchedRef.current = untouched;
    const delayRef = useRef(delayMs);
    delayRef.current = delayMs;
    const audioTrackRef = useRef(selectedAudioFormatId);
    audioTrackRef.current = selectedAudioFormatId;
    const referenceRef = useRef(getReferenceCues);
    referenceRef.current = getReferenceCues;
    const playedS = useRef(0);
    // After an automatic stream success that had no frame-rate evidence: look again once there is.
    const refineRef = useRef<{ delayMs: number; source: Source; atS: number; spanS: number; tries: number } | null>(null);

    const run = useCallback(async (mode: Mode, source?: Source, tryNo = 0): Promise<AutoSyncResult | null> => {
        if (runningRef.current) {return null;}
        // A stream's built-in subtitle has no lines until the video reaches them; a press then
        // gets the same answer as too little heard, not silence.
        if (cues.length === 0) {return isStream && mode === 'manual' ? { kind: 'too-little' } : null;}
        runningRef.current = true;
        setRunning(true);
        const analysed = cues;
        const manual = mode === 'manual';
        const refine = refineRef.current;
        let method: Source | 'file' = 'file';
        let outcome = 'dropped';
        let result: AutoSyncResult | null = null;
        try {
            const reference = isStream && isExternal && source !== 'heard' ? referenceRef.current?.() ?? null : null;
            if (isStream && source === 'reference' && !reference) {outcome = 'no reference'; return null;}
            if (reference) {
                method = 'reference';
                result = await SubtitleAutoSync.computeFromReference(reference, analysed, currentTimeRef.current);
                // A manual run falls back to listening when the reference gave nothing to apply.
                if (manual && result.kind !== 'synced' && source !== 'reference') {
                    SubtitleAutoSync.log(`try method=reference mode=manual played=${Math.round(playedS.current)}s result=${result.kind}; listening instead`);
                    result = null;
                }
            }
            if (!result) {
                method = isStream ? 'heard' : 'file';
                result = await SubtitleAutoSync.compute(videoPath, analysed, currentTimeRef.current, audioTrackRef.current, isStream);
            }
            if (!sameSubtitle(analysed, cuesRef.current)) {outcome = 'no (subtitle changed)'; return null;}   // subtitle changed meanwhile
            // An automatic answer yields to anything the user set while it ran.
            if (mode === 'auto' && !untouchedRef.current) {outcome = 'no (touched by user)'; return null;}
            if (mode === 'refine') {
                if (!refine || delayRef.current !== refine.delayMs || ratioRef.current !== 1) {outcome = 'no (touched by user)'; refineRef.current = null; return null;}
                if (result.kind !== 'synced') {outcome = 'no (not confident)'; return result;}
                if (result.ratio === 1 && Math.abs(result.delayMs - refine.delayMs) <= REFINE_MOVED_MS) {outcome = 'no (same answer)'; return result;}
            }
            // Delay and ratio together; a plain answer sets any earlier retiming back to 1.
            if (result.kind === 'synced') {
                setDelay(result.delayMs);
                setRatio(result.ratio);
                outcome = `yes delay=${result.delayMs}ms ratio=${result.ratio.toFixed(4)}`;
                if (mode === 'auto' && isStream && result.ratio === 1 && (result.spanS ?? Infinity) < RATIO_SPAN_S && method !== 'file') {
                    refineRef.current = { delayMs: result.delayMs, source: method, atS: playedS.current, spanS: result.spanS ?? 0, tries: 0 };
                }
                // A refine that moved the delay: later looks compare against the new answer, not the first.
                if (mode === 'refine' && refineRef.current) {
                    if (result.ratio !== 1 || (result.spanS ?? 0) >= RATIO_SPAN_S) {refineRef.current = null;}
                    else {refineRef.current.delayMs = result.delayMs;}
                }
            } else {
                outcome = 'no (not confident)';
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
            if (isStream) {
                SubtitleAutoSync.log(`try method=${method} mode=${mode} played=${Math.round(playedS.current)}s n=${tryNo} result=${result?.kind ?? 'none'}${result?.kind === 'synced' ? ` span=${Math.round(result.spanS ?? 0)}s` : ''} applied=${outcome}`);
            }
            runningRef.current = false;
            setRunning(false);
        }
    }, [isStream, isExternal, cues, videoPath, currentTimeRef, setDelay, setRatio, showToast]);

    // A frame-rate ratio belongs to the subtitle it was worked out for: another one starts at 1,
    // else a correctly timed track drifts ~2.5 min an hour and is never "untouched" to auto sync.
    // The first cues keep the ratio saved for this video.
    const ratioRef = useRef(ratio);
    ratioRef.current = ratio;
    const shownCues = useRef<SubtitleCue[] | null>(null);
    useEffect(() => {
        if (cues.length === 0) {return;}
        // A stream's built-in subtitle grows as it loads (same cues, more of them): still the same subtitle.
        if (shownCues.current && ratioRef.current !== 1 && !sameSubtitle(shownCues.current, cues)) {setRatio(1);}
        shownCues.current = cues;
    }, [cues, setRatio]);

    const attempted = useRef<SubtitleCue[] | null>(null);
    useEffect(() => {
        if (isStream || !isExternal || cues.length === 0 || !untouched) {return;}
        if (audioTracksLoaded === false) {return;}
        // A run for the previous subtitle is still going; this effect runs again when it ends.
        if (running) {return;}
        if (attempted.current && sameSubtitle(attempted.current, cues)) {return;}
        attempted.current = cues;
        run('auto');
    }, [isStream, isExternal, cues, untouched, audioTracksLoaded, running, run]);

    // Streams: listen whenever the video plays, subtitle or not (in picture-in-picture and with the
    // screen off too), so a subtitle turned on mid-film can sync at once and a manual Auto has audio.
    // A slow timer counts playing time (refs, no re-render) and decides on each tick whether a try
    // is due: reference first while it is loading, then listening, then at most one refine.
    const settled = useRef(false);
    const tries = useRef({ count: 0, last: undefined as AutoSyncResult['kind'] | undefined, atS: 0, refAtS: 0, refDone: false });
    const triedCues = useRef<SubtitleCue[] | null>(null);
    useEffect(() => {
        playedS.current = 0;
        refineRef.current = null;
    }, [videoPath]);
    useEffect(() => {
        // Another subtitle starts over; the same one growing does not.
        if (triedCues.current?.length && sameSubtitle(triedCues.current, cues)) {triedCues.current = cues; return;}
        triedCues.current = cues;
        settled.current = false;
        refineRef.current = null;
        tries.current = { count: 0, last: undefined, atS: 0, refAtS: 0, refDone: false };
    }, [cues]);
    const runRef = useRef(run);
    runRef.current = run;
    const wantRef = useRef(false);
    wantRef.current = isExternal && cues.length > 0 && (untouched ? !settled.current : refineRef.current !== null);
    const listening = isStream && playing;
    useEffect(() => {
        if (!listening) {return;}
        SubtitleAutoSync.listen(true);
        const id = setInterval(() => {
            playedS.current += STREAM_TICK_S;
            const now = playedS.current;
            const t = tries.current;
            const refine = refineRef.current;
            if (refine && (delayRef.current !== refine.delayMs || ratioRef.current !== 1)) {
                refineRef.current = null;
                SubtitleAutoSync.log(`refine skipped: touched by user played=${Math.round(now)}s`);
            }
            if (!wantRef.current || runningRef.current) {return;}
            if (refineRef.current) {
                const r = refineRef.current;
                if (now > REFINE_UNTIL_S || r.tries >= REFINE_TRIES) {refineRef.current = null; return;}
                if (now - r.atS < Math.max(STREAM_TICK_S * 4, RATIO_SPAN_S - r.spanS)) {return;}
                r.tries++;
                r.atS = now;
                runRef.current('refine', r.source, r.tries).then(result => {
                    // Enough film seen (or no answer): this was the last look.
                    if (result?.kind === 'synced' && (result.spanS ?? 0) >= RATIO_SPAN_S) {refineRef.current = null;}
                    else if (refineRef.current && result?.kind === 'synced') {refineRef.current.spanS = result.spanS ?? refineRef.current.spanS;}
                });
                return;
            }
            if (!untouchedRef.current) {return;}
            const reference = !t.refDone && referenceRunDue(now, t.refAtS) ? referenceRef.current?.() : null;
            if (reference) {
                t.refAtS = now;
                runRef.current('auto', 'reference', t.count + 1).then(result => {
                    if (result?.kind === 'synced') {settled.current = true;}
                    else if (result && result.kind !== 'too-little') {t.refDone = true;}
                });
                return;
            }
            if (!streamRunDue(now, t.count, t.last, t.atS)) {return;}
            t.count++;
            t.atS = now;
            runRef.current('auto', 'heard', t.count).then(result => {
                t.last = result?.kind;
                if (result?.kind === 'synced') {settled.current = true;}
            });
        }, STREAM_TICK_S * 1000);
        return () => {
            clearInterval(id);
            SubtitleAutoSync.listen(false);
        };
    }, [listening]);

    return { runAutoSync: () => run('manual'), autoSyncRunning: running };
}

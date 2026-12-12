// src/services/SubtitleAutoSync.ts
//
// Automatic subtitle sync: align when people speak with when cues are shown. The maths is
// native (SubtitleAligner.kt): it reads ~10 MB of PCM, which the JS thread must not do.
// This file picks what to analyse and turns the answer into something safe to apply.

import { NativeModules } from 'react-native';
import { SubtitleCue } from '../types';
import type { SubtitleTrack } from '../utils/SubtitleExtractor';

/**
 * Audio is analysed as [CLIPS] clips of [CLIP_S] seconds, one in each equal part of the film:
 * the true delay lines up in every clip and chance does not, so 8 minutes spread out beat one
 * 5-minute window (scripts/subsync-bench.py). The clips decode in parallel.
 */
export const CLIP_S = 60;
const CLIPS = 8;

/** A clip needs this many speech cues inside it to say anything. */
const MIN_CLIP_CUES = 5;

/** Longer cues are usually lyrics or captions held on screen, not a line being spoken. */
const MAX_SPEECH_CUE_S = 12;

export type AutoSyncResult =
    /** A cue at subtitle time c is shown at c * ratio + delayMs / 1000. Ratio is 1 for a plain delay. */
    | { kind: 'synced'; delayMs: number; ratio: number; /** Seconds of the film the answer rests on (streams); under 600 the ratio was locked to 1. */ spanS?: number }
    | { kind: 'unsure' }
    /** Streams only: not enough of the film has been heard yet. */
    | { kind: 'too-little' }
    | { kind: 'too-few-cues' }
    | { kind: 'no-audio' }
    | { kind: 'failed' };

/** Native's answer, only ever one safe to apply; null when unsure. */
interface NativeAlignment {
    delayMs: number;
    ratio: number;
    peakZ: number;
    runnerUp: number;
    spanS?: number;
}

/**
 * Ideographs and kana, where one character is already a word ("嗯", "あ"). Explicit ranges, not
 * \p{...}: Jest runs on Node, so a property escape Hermes reads differently would pass the tests.
 */
const IDEOGRAPHIC = /[぀-ヿ㐀-䶿一-鿿豈-﫿]/;

/**
 * A cue someone speaks. Sound descriptions ("[door slams]", "(music)", Japanese "（笑）",
 * Chinese "【音乐】") and lyrics ("♪ ... ♪", "♬") are on screen while nobody talks, and would
 * pull the alignment toward noise.
 */
export function isSpeechCue(cue: SubtitleCue): boolean {
    if (cue.endTime - cue.startTime > MAX_SPEECH_CUE_S || cue.endTime <= cue.startTime) {return false;}
    if (/[♪♫♬♩]/.test(cue.text)) {return false;}
    const spoken = cue.text
        .replace(/<[^>]*>|\{[^}]*\}/g, '')      // HTML and ASS override tags
        // Sound descriptions, ASCII and full-width brackets alike
        .replace(/\[[^\]]*\]|\([^)]*\)|［[^］]*］|（[^）]*）|【[^】]*】|〔[^〕]*〕/g, '')
        // Spaces, digits and punctuation of any script: Latin, CJK, Arabic, Devanagari
        .replace(/[\s\d.,!?'"…:;\-–—¡¿«»“”‘’„。、，！？：；「」『』・〜～‥،؛؟।॥]/g, '');
    return spoken.length >= (IDEOGRAPHIC.test(spoken) ? 1 : 2);
}

/**
 * Where to listen: the start of the [CLIP_S] stretch with the most speech cues in each of
 * [CLIPS] equal parts of the dialogue, skipping parts with fewer than [MIN_CLIP_CUES]. Empty
 * unless at least two clips qualify.
 */
export function chooseClips(speechCues: SubtitleCue[]): number[] {
    const cues = [...speechCues].sort((a, b) => a.startTime - b.startTime);
    const span = cues.reduce((m, c) => Math.max(m, c.endTime), 0);
    const clips: number[] = [];
    for (let part = 0; part < CLIPS; part++) {
        // Never overlapping the last clip: the same audio twice would count as twice the evidence.
        const from = Math.max((span * part) / CLIPS, clips.length ? clips[clips.length - 1] + CLIP_S : 0);
        const to = Math.max(from, (span * (part + 1)) / CLIPS - CLIP_S);
        let best = -1;
        let bestCount = 0;
        for (let t = from; t <= to; t += 5) {
            const count = cues.filter(c => c.startTime >= t && c.endTime <= t + CLIP_S).length;
            if (count > bestCount) { best = t; bestCount = count; }
        }
        if (bestCount >= MIN_CLIP_CUES) {clips.push(best);}
    }
    return clips.length >= 2 ? clips : [];
}

/** What to do with the native answer: native only answers when it is safe to apply, ratio and all. */
export function interpret(alignment: NativeAlignment | null): AutoSyncResult {
    if (!alignment) {return { kind: 'unsure' };}
    return { kind: 'synced', delayMs: Math.round(alignment.delayMs / 10) * 10, ratio: alignment.ratio || 1, spanS: alignment.spanS };
}

/** Listening on streams: the first try needs this much heard, then one more per [STREAM_RETRY_S] while unsure. */
export const STREAM_FIRST_TRY_S = 90;
export const STREAM_RETRY_S = 60;
/** No more listening tries after this much playing. */
export const STREAM_GIVE_UP_S = 1200;
/** Against a built-in subtitle: checked every [REFERENCE_CHECK_S] of playing, up to [REFERENCE_UNTIL_S]. */
export const REFERENCE_CHECK_S = 30;
export const REFERENCE_UNTIL_S = 180;
/** Heard or referenced span at which a frame-rate ratio can be told from a plain delay (native HEARD_RATIO_SPAN_S). */
export const RATIO_SPAN_S = 600;

/**
 * A stream is analysed from the audio the player has already played (nothing is downloaded
 * again): first once [STREAM_FIRST_TRY_S] seconds have played, then again [STREAM_RETRY_S] later
 * after each unsure or too-little answer, until success or [STREAM_GIVE_UP_S]. Pure, for the
 * hook's timer. [lastAtS] is the playing time of the last try.
 */
export function streamRunDue(playedS: number, attempts: number, last?: AutoSyncResult['kind'], lastAtS = 0): boolean {
    if (playedS > STREAM_GIVE_UP_S) {return false;}
    if (attempts === 0) {return playedS >= STREAM_FIRST_TRY_S;}
    if (last !== 'unsure' && last !== 'too-little') {return false;}
    return playedS - lastAtS >= STREAM_RETRY_S;
}

/** A check of the built-in subtitle is due: every [REFERENCE_CHECK_S] of playing, for the first [REFERENCE_UNTIL_S]. */
export function referenceRunDue(playedS: number, lastAtS: number): boolean {
    return playedS <= REFERENCE_UNTIL_S && playedS - lastAtS >= REFERENCE_CHECK_S;
}

/** A built-in track with fewer speech cues than this per minute of what is loaded is signs, songs or forced lines. */
const REFERENCE_MIN_PER_MIN = 3;
const REFERENCE_MIN_CUES = 20;

/**
 * The built-in text track to sync against: not bitmap, not forced or signs-only, dense enough to
 * be dialogue, and the one with the most cues. [cuesByTrack] is keyed by the track's ordinal in [tracks].
 */
export function pickReference(
    tracks: SubtitleTrack[], cuesByTrack: Map<number, SubtitleCue[]>,
): { ordinal: number; cues: SubtitleCue[] } | null {
    let best: { ordinal: number; cues: SubtitleCue[] } | null = null;
    let bestCount = 0;
    cuesByTrack.forEach((cues, ordinal) => {
        const t = tracks[ordinal];
        if (!t || t.isBitmap || t.isForced || /forced|signs?\b|songs?\b/i.test(t.title ?? '')) {return;}
        const speech = cues.filter(isSpeechCue);
        if (speech.length < REFERENCE_MIN_CUES) {return;}
        const spanMin = (speech.reduce((m, c) => Math.max(m, c.endTime), 0) - speech.reduce((m, c) => Math.min(m, c.startTime), Infinity)) / 60;
        if (speech.length / Math.max(spanMin, 1) < REFERENCE_MIN_PER_MIN) {return;}
        if (speech.length > bestCount) { best = { ordinal, cues }; bestCount = speech.length; }
    });
    return best;
}

export class SubtitleAutoSync {
    /** One greppable line in the device log ("auto-sync ..."), for the hook's decisions. */
    static log(message: string): void {
        NativeModules.SubtitleSyncModule?.log?.(message);
    }

    /** Listen to the playing audio (streams); off stops the metering but keeps what was heard. */
    static listen(armed: boolean): void {
        NativeModules.SubtitleSyncModule?.setHeardArmed?.(armed);
    }

    /**
     * Sync [cues] to a built-in subtitle of the same stream ([reference]), which is in step with its video.
     * Same answer shape and safety as [compute]; 'too-little' until enough of the reference is loaded.
     */
    static async computeFromReference(reference: SubtitleCue[], cues: SubtitleCue[], positionS: number): Promise<AutoSyncResult> {
        const speech = cues.filter(isSpeechCue);
        const ref = reference.filter(isSpeechCue);
        if (speech.length === 0) {return { kind: 'too-few-cues' };}
        if (ref.length === 0) {return { kind: 'too-little' };}
        try {
            return interpret(await NativeModules.SubtitleSyncModule.alignToCues(
                ref.map(c => c.startTime), ref.map(c => c.endTime), speech.map(c => c.startTime), speech.map(c => c.endTime), positionS,
            ));
        } catch (error: any) {
            if (error?.code === 'E_TOO_LITTLE') {return { kind: 'too-little' };}
            console.warn('[SubtitleAutoSync] Reference alignment failed:', error);
            return { kind: 'failed' };
        }
    }

    /**
     * Work out the subtitle delay and frame-rate ratio for [cues] against [videoPath]'s audio.
     * Never applies anything itself: the caller decides, so a stale or unsure answer can be
     * dropped whole. A stream ([heard]) uses what the player has played; a file is read.
     */
    static async compute(
        videoPath: string,
        cues: SubtitleCue[],
        positionS: number,
        audioFormatId?: string,
        heard = false,
    ): Promise<AutoSyncResult> {
        const speech = cues.filter(isSpeechCue);
        const starts = speech.map(c => c.startTime);
        const ends = speech.map(c => c.endTime);

        if (heard) {
            if (speech.length === 0) {return { kind: 'too-few-cues' };}
            try {
                return interpret(await NativeModules.SubtitleSyncModule.alignHeard(starts, ends, positionS));
            } catch (error: any) {
                // Nothing heard yet reads the same as too little: both mean "listen longer".
                if (error?.code === 'E_TOO_LITTLE' || error?.code === 'E_NO_AUDIO') {return { kind: 'too-little' };}
                console.warn('[SubtitleAutoSync] Heard alignment failed:', error);
                return { kind: 'failed' };
            }
        }

        const clips = chooseClips(speech);
        if (clips.length === 0) {return { kind: 'too-few-cues' };}

        if (NativeModules.SubtitleSyncModule?.alignVideo) {
            try {
                // The numbers behind the answer are logged natively (SubtitleSyncModule, "auto-sync").
                const alignment: NativeAlignment | null = await NativeModules.SubtitleSyncModule.alignVideo(
                    videoPath,
                    clips,
                    CLIP_S,
                    starts,
                    ends,
                    audioFormatId ?? null,
                    positionS,
                );
                return interpret(alignment);
            } catch (error: any) {
                console.warn('[SubtitleAutoSync] Alignment failed:', error);
                return { kind: error?.code === 'E_NO_AUDIO' ? 'no-audio' : 'failed' };
            }
        }

        return { kind: 'failed' };
    }
}

import { SubtitleCue } from '@/types';

/** A cue as native sends it from a stream: seconds, one track. */
export interface StreamCue { start: number; end: number; text: string }

/**
 * `existing` (sorted by start) plus a batch from native, as a new sorted array. Cues already there
 * keep their objects; a repeat (same start and text, which a seek makes native read again) is
 * dropped. `index` is the creation order, so it stays unique when a seek back fills a gap.
 */
export function mergeStreamCues(existing: SubtitleCue[], incoming: StreamCue[]): SubtitleCue[] {
    const out = existing.slice();
    for (const c of incoming) {
        if (!(c.end > c.start) || !c.text) { continue; }
        // First cue starting after c; repeats of c can only sit just before it.
        let lo = 0;
        let hi = out.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (out[mid].startTime <= c.start) { lo = mid + 1; } else { hi = mid; }
        }
        let repeat = false;
        for (let i = lo - 1; i >= 0 && out[i].startTime === c.start; i--) {
            if (out[i].text === c.text) { repeat = true; break; }
        }
        if (!repeat) {
            out.splice(lo, 0, { index: out.length + 1, startTime: c.start, endTime: c.end, text: c.text });
        }
    }
    return out;
}

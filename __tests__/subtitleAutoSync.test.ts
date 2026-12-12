import { describe, expect, it, jest } from '@jest/globals';

// Only the renderer half of SubtitleHtmlParser needs reanimated; cue lookup does not.
jest.mock('react-native-reanimated', () => ({ __esModule: true, default: { Text: 'Text' } }));

import { chooseClips, CLIP_S, interpret, isSpeechCue, pickReference, referenceRunDue, streamRunDue } from '../src/services/SubtitleAutoSync';
import { SubtitleSyncService } from '../src/services/SubtitleSyncService';
import { SubtitleParser } from '../src/utils/SubtitleParser';
import { describeAutoSync } from '../src/hooks/video-player/useSubtitleAutoSync';
import { SubtitleCue } from '../src/types';

const cue = (startTime: number, endTime: number, text = 'Where are you going?', index = 0): SubtitleCue =>
    ({ index, startTime, endTime, text });

/** A speech cue every [every] seconds from [from] to [to]. */
const dialogue = (from: number, to: number, every = 4) =>
    Array.from({ length: Math.floor((to - from) / every) }, (_, i) => cue(from + i * every, from + i * every + 2));

describe('isSpeechCue', () => {
    it('keeps spoken lines in any script', () => {
        expect(isSpeechCue(cue(0, 2, 'I told you.'))).toBe(true);
        expect(isSpeechCue(cue(0, 2, 'तुम कहाँ जा रहे हो?'))).toBe(true);
        expect(isSpeechCue(cue(0, 2, '<i>Hello</i>'))).toBe(true);
        expect(isSpeechCue(cue(0, 2, '[door slams] Get out!'))).toBe(true);
    });

    it('drops sound descriptions, lyrics and held captions, which are on screen while nobody talks', () => {
        expect(isSpeechCue(cue(0, 2, '[door slams]'))).toBe(false);
        expect(isSpeechCue(cue(0, 2, '(PHONE RINGING)'))).toBe(false);
        expect(isSpeechCue(cue(0, 3, '♪ Hallelujah ♪'))).toBe(false);
        expect(isSpeechCue(cue(0, 2, '...'))).toBe(false);
        expect(isSpeechCue(cue(0, 30, 'LONDON, 1943'))).toBe(false);
        expect(isSpeechCue(cue(5, 5, 'Zero length'))).toBe(false);
    });

    it('reads sound tags, lyrics and punctuation of other scripts', () => {
        expect(isSpeechCue(cue(0, 2, '（笑）'))).toBe(false);
        expect(isSpeechCue(cue(0, 2, '【音乐】'))).toBe(false);
        expect(isSpeechCue(cue(0, 2, '［ドアが閉まる］'))).toBe(false);
        expect(isSpeechCue(cue(0, 3, '♬～'))).toBe(false);
        expect(isSpeechCue(cue(0, 2, '。。。'))).toBe(false);
        expect(isSpeechCue(cue(0, 2, '؟!'))).toBe(false);
        expect(isSpeechCue(cue(0, 2, '（太郎）行こう'))).toBe(true);
        expect(isSpeechCue(cue(0, 1, '嗯'))).toBe(true);   // one ideograph is a word
        expect(isSpeechCue(cue(0, 2, 'إلى أين أنت ذاهب؟'))).toBe(true);
    });
});

describe('Pick a line in any script', () => {
    const find = (cues: SubtitleCue[], query: string) =>
        SubtitleSyncService.findMatchingCues(cues, query, 60).map(m => m.cue.text);

    it('matches lines written without spaces, by characters', () => {
        const cues = [cue(50, 52, '你要去哪里？'), cue(55, 57, '我不知道。'), cue(58, 60, 'どこへ行くの？')];
        expect(find(cues, '你去哪里')[0]).toBe('你要去哪里？');   // a word missed, still found
        expect(find(cues, 'どこへ行く')[0]).toBe('どこへ行くの？');
    });

    it('matches whole words in Hindi and Arabic, where \\b sees no letters', () => {
        const cues = [cue(50, 52, 'तुम कहाँ जा रहे हो?'), cue(55, 57, 'إلى أين أنت ذاهب؟')];
        expect(find(cues, 'कहाँ जा रहे')[0]).toBe('तुम कहाँ जा रहे हो?');
        expect(find(cues, 'أين أنت')[0]).toBe('إلى أين أنت ذاهب؟');
    });

    it('splits words across a line break, and never matches a punctuation-only cue', () => {
        const cues = [cue(50, 52, '...'), cue(55, 57, 'Where are you\ngoing tonight?')];
        expect(find(cues, 'going tonight where')).toEqual(['Where are you\ngoing tonight?']);
    });
});

describe('chooseClips', () => {
    it('spreads 8 clips over the film, each on the densest dialogue of its part', () => {
        // An hour of sparse dialogue with one dense scene in each eighth, at 200 s into it.
        const dense = Array.from({ length: 8 }, (_, k) => dialogue(k * 450 + 200, k * 450 + 260, 3));
        const clips = chooseClips([...dialogue(0, 3600, 40), ...dense.flat()]);
        expect(clips).toHaveLength(8);
        clips.forEach((start, k) => {
            expect(start).toBeGreaterThanOrEqual(k * 450 + 140);
            expect(start + CLIP_S).toBeLessThanOrEqual(k * 450 + 262);
        });
    });

    it('skips parts with too little dialogue, and needs two clips at least', () => {
        const cues = [...dialogue(0, 600, 3), ...dialogue(3000, 3600, 3)];
        expect(chooseClips(cues).length).toBeGreaterThanOrEqual(2);
        expect(chooseClips(dialogue(0, 600, 3).slice(0, 12))).toEqual([]);   // one clip's worth
        expect(chooseClips(dialogue(0, 3600, 60))).toEqual([]);              // one line a minute
        expect(chooseClips([])).toEqual([]);
    });
});

describe('interpret', () => {
    const base = { delayMs: 1834, ratio: 1, peakZ: 12, runnerUp: 0.3 };

    it('applies the delay, rounded to the 10 ms the panel works in', () => {
        expect(interpret(base)).toEqual({ kind: 'synced', delayMs: 1830, ratio: 1 });
    });

    it('applies a frame-rate ratio with its delay', () => {
        expect(interpret({ ...base, ratio: 25 / 23.976 })).toEqual({ kind: 'synced', delayMs: 1830, ratio: 25 / 23.976 });
    });

    it('applies nothing when native is unsure', () => {
        expect(interpret(null)).toEqual({ kind: 'unsure' });
    });
});

describe('describeAutoSync', () => {
    it('says a subtitle was retimed for a different frame rate, with the shift when notable', () => {
        expect(describeAutoSync({ kind: 'synced', delayMs: 50, ratio: 1.0427 })).toBe('Subtitles retimed for a different frame rate');
        expect(describeAutoSync({ kind: 'synced', delayMs: -1200, ratio: 1.0427 }))
            .toBe('Subtitles retimed for a different frame rate, moved 1.20 s earlier');
        expect(describeAutoSync({ kind: 'synced', delayMs: 1200, ratio: 1 })).toBe('Subtitles moved 1.20 s later');
        expect(describeAutoSync({ kind: 'synced', delayMs: 0, ratio: 1 })).toBe('Subtitles already in sync');
    });
});

describe('cue time and video time with a ratio', () => {
    const ratio = 25 / 23.976;
    const delayMs = 1500;

    it('shows a cue at subtitle time c at video time c * ratio + delay', () => {
        const cues = [cue(3600, 3602, 'Late in the film')];
        const shownAt = 3600 * ratio + delayMs / 1000;
        expect(SubtitleParser.findActiveCue(cues, SubtitleSyncService.cueTimeAt(shownAt + 0.1, delayMs, ratio))?.text)
            .toBe('Late in the film');
        // Without the ratio it would be minutes off by now.
        expect(SubtitleParser.findActiveCue(cues, SubtitleSyncService.cueTimeAt(shownAt + 0.1, delayMs))).toBeNull();
        expect(SubtitleSyncService.cueTimeAt(10, 0)).toBe(10);
    });

    it('Pick a line keeps the ratio: the offset puts that cue at the current time', () => {
        const picked = cue(3600, 3602);
        const offset = SubtitleSyncService.calculateOffset(picked, 3800, ratio);
        expect(picked.startTime * ratio + offset / 1000).toBeCloseTo(3800, 2);
        expect(SubtitleSyncService.calculateOffset(cue(10, 12), 12)).toBe(2000);
    });
});

describe('streamRunDue', () => {
    it('tries at 90 s, then every 60 s while unsure, stops on success or after 20 minutes', () => {
        expect(streamRunDue(89, 0)).toBe(false);
        expect(streamRunDue(90, 0)).toBe(true);
        expect(streamRunDue(120, 1, 'unsure', 90)).toBe(false);
        expect(streamRunDue(150, 1, 'unsure', 90)).toBe(true);
        expect(streamRunDue(300, 4, 'too-little', 240)).toBe(true);
        expect(streamRunDue(900, 1, 'synced', 90)).toBe(false);
        expect(streamRunDue(900, 1, 'failed', 90)).toBe(false);
        expect(streamRunDue(1260, 5, 'unsure', 1200)).toBe(false);
    });
});

describe('referenceRunDue', () => {
    it('checks every 30 s of playing for the first 3 minutes', () => {
        expect(referenceRunDue(15, 0)).toBe(false);
        expect(referenceRunDue(30, 0)).toBe(true);
        expect(referenceRunDue(45, 30)).toBe(false);
        expect(referenceRunDue(180, 150)).toBe(true);
        expect(referenceRunDue(195, 180)).toBe(false);
    });
});

describe('pickReference', () => {
    const tracks = [
        { index: 0, codec: 'srt', language: 'eng', isForced: true },
        { index: 1, codec: 'srt', language: 'eng' },
        { index: 2, codec: 'srt', language: 'fra' },
        { index: 3, codec: 'srt', language: 'spa', title: 'Signs & Songs' },
        { index: 4, codec: 'pgs', isBitmap: true },
    ];
    it('takes the track with the most dialogue, not forced, signs-only or sparse ones', () => {
        const byTrack = new Map<number, SubtitleCue[]>([
            [0, dialogue(0, 4000, 4)],
            [1, dialogue(0, 2000, 4)],
            [2, dialogue(0, 1000, 4)],
            [3, dialogue(0, 4000, 4)],
            [4, dialogue(0, 4000, 4)],
        ]);
        expect(pickReference(tracks, byTrack)?.ordinal).toBe(1);
        byTrack.delete(1);
        expect(pickReference(tracks, byTrack)?.ordinal).toBe(2);
        expect(pickReference(tracks, new Map([[2, dialogue(0, 6000, 60)]]))).toBeNull();
    });
});

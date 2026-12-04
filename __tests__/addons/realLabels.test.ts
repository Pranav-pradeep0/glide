// Real labels from Torrentio and TorrentsDB (11 films and episodes, fetched 2026-12-03). Their
// own markers are the answer key: the resolution or copy type on the name's second line, the
// 💾 size and the language flags.
import { describe, expect, it } from '@jest/globals';
import { parseStreams } from '../../src/services/addons/parse';
import { describe as describeSource } from '../../src/services/addons/streams';
import fixture from './fixtures/streams.real-labels.json';

// parseStreams keeps the first 500 of one answer; the sample is bigger, so parse it in parts.
const parts = [0, 400, 800].map(i => ({ streams: fixture.streams.slice(i, i + 400) }));
const rows = parts.flatMap(p => parseStreams(p)).map(s => {
    const src = describeSource('a', 'A', s);
    const label = (s.name ?? '').split('\n')[1]?.trim().split(/\s/)[0].toLowerCase() ?? '';
    return { s, src, label, text: `${s.name}\n${s.description}\n${s.filename ?? ''}` };
});
const FLAG: Record<string, string> = {
    '🇬🇧': 'en', '🇺🇸': 'en', '🇪🇸': 'es', '🇲🇽': 'es', '🇫🇷': 'fr', '🇩🇪': 'de', '🇮🇹': 'it', '🇵🇹': 'pt', '🇧🇷': 'pt',
    '🇷🇺': 'ru', '🇺🇦': 'uk', '🇮🇳': 'hi', '🇯🇵': 'ja', '🇰🇷': 'ko', '🇨🇳': 'zh', '🇹🇷': 'tr', '🇵🇱': 'pl', '🇸🇪': 'sv', '🇳🇱': 'nl',
};

describe('real addon labels', () => {
    it('has a real sample', () => {
        expect(rows.length).toBe(fixture.streams.length);
    });

    it("reads the addon's resolution", () => {
        const want: Record<string, string> = { '4k': '4K', '2160p': '4K', '1080p': '1080p', '720p': '720p', '480p': 'SD', '576p': 'SD' };
        const wrong = rows.filter(r => want[r.label] && r.src.quality !== want[r.label]).map(r => r.s.name);
        expect(wrong).toEqual([]);
    });

    it('flags every copy the addon calls cam, telesync, telecine, screener or R5', () => {
        const missed = rows.filter(r => ['cam', 'telesync', 'telecine', 'scr', 'r5'].includes(r.label) && !r.src.tags.includes('CAM'));
        expect(missed.map(r => r.s.description?.split('\n')[0])).toEqual([]);
    });

    it('never flags a disc, web or TV copy as cam', () => {
        const clean = ['bdrip', 'brrip', 'bluray', 'web-dl', 'webrip', 'hdtv', 'dvdrip', 'hdrip'];
        const wrong = rows.filter(r => clean.includes(r.label) && r.src.tags.includes('CAM'));
        expect(wrong.map(r => r.s.description?.split('\n')[0])).toEqual([]);
    });

    it('reads the 💾 size', () => {
        const units: Record<string, number> = { KB: 1e3, MB: 1e6, GB: 1e9 };
        for (const r of rows) {
            const m = /💾\s*([\d.]+)\s*([KMG]B)/iu.exec(r.text);
            if (m) { expect(r.src.bytes).toBeCloseTo(parseFloat(m[1]) * units[m[2].toUpperCase()], -3); }
        }
    });

    it("finds every flagged audio language, unless the label says it's subtitles", () => {
        const missed = rows.flatMap(r => Object.entries(FLAG)
            .filter(([flag, code]) => r.text.includes(flag) && !r.src.languages.includes(code))
            .filter(() => !/sub|napisy|legendado/i.test(r.text))
            .map(([flag]) => `${flag} ${r.s.description?.split('\n')[0]}`));
        expect(missed).toEqual([]);
    });

    it('reads nothing as "not ready" without a debrid marker', () => {
        expect(rows.filter(r => r.src.ready === false).map(r => r.s.description?.split('\n')[0])).toEqual([]);
    });

    // Everything else read from these labels, locked: a change shows up here as a diff to review.
    it('matches the reviewed reading', () => {
        expect(rows.map(r => [r.src.quality, r.src.tags.join(','), r.src.languages.join(',') + (r.src.multi ? '+M' : ''), r.src.releaseGroup ?? ''].join(' | ')))
            .toMatchSnapshot();
    });
});

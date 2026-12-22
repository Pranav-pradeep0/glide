import { describe, expect, it } from '@jest/globals';
import { parseStreams } from '../../src/services/addons/parse';
import { buildSources, describe as describeSource } from '../../src/services/addons/streams';
import { aboveScreen, deviceProblem, rankSources } from '../../src/services/addons/rank';
import { bestSource, linksToCheck, nextSources, playerParams, sourcesView, withAllBackups } from '../../src/services/addons/play';

const one = (s: object) => describeSource('a', 'A', parseStreams({ streams: [{ url: 'https://x/1', ...s }] })[0]);
let n = 0;
const src = (addonId: string, name: string, title = '', hints: object = {}) =>
    ({ addonId, addonName: addonId, streams: parseStreams({ streams: [{ name, title, url: `https://x/${n++}`, behaviorHints: hints }] }) });
const order = (results: ReturnType<typeof src>[], ctx = {}) =>
    rankSources(buildSources(results).play, ctx).ranked.map(s => s.stream.name);

describe('label parsing (§4.3)', () => {
    it.each([
        ['Film.2160p.BluRay.REMUX.HEVC.mkv', 'Remux'],
        ['Film.1080p.BluRay.x264', 'Blu-ray'],
        ['Film.1080p.BDRip', 'Blu-ray'],
        ['Film.1080p.WEB-DL.DDP5.1', 'WEB-DL'],
        ['Film.720p.WEBRip', 'WEBRip'],
        ['Show.S01E01.720p.HDTV', 'HDTV'],
        ['Film.2024.HDCAM.x264', 'CAM'],
        ['Film.2024.TELESYNC', 'CAM'],
        ['Film.2024.HDTS', 'CAM'],
        ['Film.2160p.IMAX.WEB-DL', 'IMAX'],
        ['Film.1080p.10bit.x265', '10-bit'],
        ['Film.1080p.3D.HSBS', '3D'],
        ['Film.2160p.HDR10+.WEB', 'HDR10+'],
    ])('%s → %s', (title, tag) => {
        expect(one({ name: 'A', title }).tags).toContain(tag);
    });

    it('does not read a .ts file or DTS audio as a camera copy', () => {
        expect(one({ name: 'A', title: 'Film 1080p DTS-HD', behaviorHints: { filename: 'film.ts' } }).tags).not.toContain('CAM');
    });

    it('reads audio language, multi, the ready marker, release group and size', () => {
        const s = one({
            name: '[RD+] Torrentio\n1080p',
            title: 'Film.2023.1080p.WEB-DL.H.264-FLUX\n👤 12 💾 4.2 GB ⚙️ X\nMulti Audio 🇬🇧 / 🇮🇹',
            behaviorHints: { filename: 'Film.2023.1080p.WEB-DL.DDP5.1.H.264-FLUX.mkv' },
        });
        expect(s.languages).toEqual(['en', 'it']);
        expect(s.multi).toBe(true);
        expect(s.ready).toBe(true);
        expect(s.releaseGroup).toBe('FLUX');
        expect(s.bytes).toBe(4.2e9);
        expect(one({ name: '[RD download] Torrentio\n4k' }).ready).toBe(false);
        expect(one({ name: 'Comet', title: 'Uncached' }).ready).toBe(false);
        expect(one({ name: 'Plain 1080p' }).ready).toBeUndefined();
    });
});

describe('ranking (§4.1–4.2)', () => {
    it('groups by quality level, best first', () => {
        expect(order([src('a', '720p'), src('a', '4k'), src('a', '1080p')])).toEqual(['4k', '1080p', '720p']);
    });

    it('never auto-picks not-ready, 3D, over-limit or hidden sources, and says why', () => {
        const { ranked, excluded } = rankSources(buildSources([
            src('a', '[RD download] 1080p'), src('a', '1080p 3D'), src('a', '1080p big', '💾 30 GB'), src('a', '1080p DV'), src('a', '1080p ok'),
        ]).play, { maxBytes: 20e9, hideTags: ['DV'] });
        expect(ranked.map(s => s.stream.name)).toEqual(['1080p ok']);
        expect(excluded.map(e => e.reason)).toEqual(['Not ready yet', '3D', 'Over size limit', 'Hidden by your filters']);
    });

    it('keeps CAM only when nothing else is left', () => {
        expect(order([src('a', '1080p CAM'), src('a', '720p WEB-DL')])).toEqual(['720p WEB-DL']);
        expect(order([src('a', '1080p CAM')])).toEqual(['1080p CAM']);
    });

    it('asks the device', () => {
        const { ranked, excluded } = rankSources(buildSources([src('a', '4k AV1'), src('a', '1080p')]).play,
            { deviceProblem: s => (s.quality === '4K' && s.tags.includes('AV1') ? 'Too heavy for this device' : undefined) });
        expect(ranked.map(s => s.stream.name)).toEqual(['1080p']);
        expect(excluded[0].reason).toBe('Too heavy for this device');
    });

    it('puts a dead link, or one the connection cannot carry, below every level', () => {
        const f = [src('a', '4k', '', { bingeGroup: 'g1' }), src('a', '1080p')];
        expect(order(f, { checked: new Map([[f[0].streams[0].url, { ok: false }]]) })).toEqual(['1080p', '4k']);
        // 2 h on 25 Mbps (all of it, 2026-12-08): 30 GB needs ~33 Mbps (too much), 15 GB ~17, 4 GB ~4.4.
        expect(order([src('a', '4k', '💾 30 GB'), src('a', '1080p', '💾 4 GB')], { runtimeMin: 120 })).toEqual(['1080p', '4k']);
        expect(order([src('a', '4k', '💾 8 GB'), src('a', '1080p', '💾 4 GB')], { runtimeMin: 120 })).toEqual(['4k', '1080p']);
        // Unknown size is a guess: after one known to fit, before one known not to.
        expect(order([src('a', '4k'), src('a', '1080p', '💾 4 GB'), src('a', '4k big', '💾 60 GB')], { runtimeMin: 120 }))
            .toEqual(['1080p', '4k', '4k big']);
    });

    it('Data saver: the smallest file first at each quality, nothing hidden', () => {
        const r = [src('a', '1080p big', '💾 3 GB'), src('a', '720p', '💾 1.2 GB'), src('a', '1080p small', '💾 1.5 GB')];
        expect(order(r, { runtimeMin: 120, saveData: true })).toEqual(['1080p small', '1080p big', '720p']);
        expect(order(r, { runtimeMin: 120 })).toEqual(['1080p big', '1080p small', '720p']);
    });

    it('a film copy well short of the film (a 95-minute TV edit of 136) goes after every whole one', () => {
        const r = buildSources([src('a', '1080p cut'), src('a', '1080p whole'), src('a', '720p')]).play;
        const [cut, whole, sd] = r.map(s => s.stream.url!);
        const checked = new Map([[cut, { ok: true, minutes: 95.8 }], [whole, { ok: true, minutes: 125 }], [sd, { ok: true, minutes: 136 }]]);
        expect(rankSources(r, { filmMin: 136, checked }).ranked.map(s => s.stream.url)).toEqual([whole, sd, cut]);
        // Length unknown (an episode, or no runtime on the page): no check.
        expect(rankSources(r, { checked }).ranked.map(s => s.stream.url)).toEqual([cut, whole, sd]);
    });
    it('puts a dead link last and ranks by the size it really has', () => {
        const r = buildSources([src('a', '4k', '💾 8 GB'), src('a', '1080p', '💾 4 GB'), src('a', '720p')]).play;
        const [uhd, hd, sd] = r.map(s => s.stream.url!);
        const checked = new Map([[uhd, { ok: false }], [sd, { ok: true, bytes: 1e9 }]]);
        expect(rankSources(r, { runtimeMin: 120, checked }).ranked.map(s => s.stream.url)).toEqual([hd, sd, uhd]);
        // The 720p's real size makes it a known fit: it now beats a 1080p of unknown size.
        const unknown = buildSources([src('a', '1080p'), src('a', '720p')]).play;
        expect(rankSources(unknown, { runtimeMin: 120, checked: new Map([[unknown[1].stream.url!, { ok: true, bytes: 1e9 }]]) }).ranked
            .map(s => s.quality)).toEqual(['720p', '1080p']);
    });

    it('puts what is sharper than the screen after the rest, without hiding it', () => {
        const { ranked, excluded } = rankSources(buildSources([src('a', '4k'), src('a', '1080p')]).play, { screen: 1080 });
        expect(ranked.map(s => s.quality)).toEqual(['1080p', '4K']);
        expect(excluded).toEqual([]);
        expect(order([src('a', '4k'), src('a', '1080p')], { screen: 2160 })).toEqual(['4k', '1080p']);
    });

    it('prefers a copy already on the debrid server within a level', () => {
        expect(order([src('a', '1080p plain'), src('a', '[RD+] 1080p cached')])).toEqual(['[RD+] 1080p cached', '1080p plain']);
    });

    it('puts what worked here first, and a dead link last, within a level', () => {
        const r = [src('a', '1080p one', '', { bingeGroup: 'g1' }), src('a', '1080p two', '', { bingeGroup: 'g2' }), src('a', '1080p three', '', { bingeGroup: 'g3' })];
        const dead = (i: number) => new Map([[r[i].streams[0].url, { ok: false }]]);
        expect(order(r, { worked: [{ addonId: 'a', bingeGroup: 'g2' }], checked: dead(0) }))
            .toEqual(['1080p two', '1080p three', '1080p one']);
        // Dead now: the bonus is gone.
        expect(order(r, { worked: [{ addonId: 'a', bingeGroup: 'g2' }], checked: dead(1) }))
            .toEqual(['1080p one', '1080p three', '1080p two']);
    });

    it('prefers the language, treating no label and Multi as a match', () => {
        expect(order([src('a', '1080p 🇮🇹'), src('a', '1080p plain'), src('a', '1080p Multi')], { language: 'en' }))
            .toEqual(['1080p plain', '1080p Multi', '1080p 🇮🇹']);
    });

    it("prefers the better source type, then the addon's own order, never the bigger file", () => {
        expect(order([src('a', '1080p WEBRip'), src('a', '1080p Remux'), src('a', '1080p WEB-DL')])).toEqual(['1080p Remux', '1080p WEB-DL', '1080p WEBRip']);
        // 120 min at 1 MB/s: 4 GB (~0.56 MB/s) and 1 GB fit, in the addon's order; 20 GB (~2.8 MB/s) doesn't.
        expect(order([src('a', '1080p big', '💾 20 GB'), src('a', '1080p small', '💾 4 GB'), src('a', '1080p tiny', '💾 1 GB')], { runtimeMin: 120, speedBps: 1e6 }))
            .toEqual(['1080p small', '1080p tiny', '1080p big']);
        // The connection beats the source type: a Remux it can't carry goes below a WEB-DL it can.
        expect(order([src('a', '1080p Remux', '💾 40 GB'), src('a', '1080p WEB-DL', '💾 8 GB')], { runtimeMin: 120 }))
            .toEqual(['1080p WEB-DL', '1080p Remux']);
        // No runtime known: no size check; the addon's order stands.
        expect(order([src('a', '1080p small', '💾 4 GB'), src('a', '1080p big', '💾 20 GB')])).toEqual(['1080p small', '1080p big']);
    });

    it('fits HDR to the display', () => {
        const r = [src('a', '4k HDR'), src('a', '4k SDR')];
        expect(order(r, { hdr: true })).toEqual(['4k HDR', '4k SDR']);
        expect(order(r)).toEqual(['4k SDR', '4k HDR']);
        // A screen without HDR: the plain copy goes first even when the HDR one worked before.
        const worked = [{ addonId: 'a', releaseGroup: 'GRP', quality: '4K' }];
        const g = [src('a', '4k.HDR.x265-GRP'), src('a', '4k.x264-OTHER')];
        expect(order(g, { hdr: true, worked })[0]).toBe('4k.HDR.x265-GRP');
        expect(order(g, { hdr: false, worked })[0]).toBe('4k.x264-OTHER');
    });

    it("falls back to each addon's own order, then the user's addon order", () => {
        expect(order([src('a', '1080p a1'), src('a', '1080p a2'), src('b', '1080p b1')])).toEqual(['1080p a1', '1080p b1', '1080p a2']);
    });
});

describe('device check (§4.1)', () => {
    // A 1080p TV box: H.264 and HEVC to 1080p, no AV1, no Dolby Vision, SDR screen.
    const tv = { avc: 1080, hevc: 1080, vp9: 1080, av1: 0, dv: false, hdr: false };
    const check = (title: string) => deviceProblem(tv, one({ name: 'A', title }));
    it.each([
        ['Film.2160p.WEB-DL.HEVC', '4K HEVC not supported'],
        ['Film.2160p.WEB-DL', '4K not supported'],
        ['Film.2160p.WEB-DL.AV1', '4K AV1 not supported'],
        ['Film.1080p.WEB-DL.AV1', undefined],
        ['Film.1080p.BluRay.x265', undefined],
        ['Film.1080p.WEB-DL.DV.HEVC', 'Dolby Vision not supported'],
        ['Film.1080p.WEB-DL.DV.HDR.HEVC', undefined],
        ['Film.WEB-DL', undefined],
    ])('%s → %s', (title, want) => { expect(check(title)).toBe(want); });

    it('10-bit: only where a hardware decoder lists the profile; an APK too old to say rules nothing out', () => {
        const box = { ...tv, hevc10: 0, avc10: 0 };
        const at = (caps: object, title: string) => deviceProblem(caps as never, one({ name: 'A', title }));
        expect(at(box, 'Film.1080p.BluRay.10bit.x265')).toBe('10-bit not supported by this device');
        expect(at(box, 'Film.1080p.Hi10P.10-bit.H264')).toBe('10-bit not supported by this device');
        expect(at(box, 'Film.1080p.WEB-DL.HDR')).toBe('10-bit not supported by this device');
        expect(at(box, 'Film.1080p.BluRay.x265')).toBeUndefined();
        expect(at({ ...tv, hevc10: 1080, avc10: 0 }, 'Film.1080p.10bit.x265')).toBeUndefined();
        expect(at(tv, 'Film.1080p.10bit.x265')).toBeUndefined();
    });

    it('Dolby Vision 5 needs a profile 5 decoder and screen; AV1 10-bit needs its own decoder', () => {
        const at = (caps: object, title: string) => deviceProblem({ ...tv, av1: 2160, ...caps } as never, one({ name: 'A', title }));
        expect(at({ dv: true, dv5: false }, 'Film.1080p.WEB-DL.DV.HEVC')).toBe('Dolby Vision not supported');
        expect(at({ dv: false, dv5: true }, 'Film.1080p.WEB-DL.DV.HEVC')).toBeUndefined();
        expect(at({ av1Main10: 0 }, 'Film.1080p.10bit.AV1')).toBe('10-bit not supported by this device');
        expect(at({ av1Main10: 2160 }, 'Film.1080p.10bit.AV1')).toBeUndefined();
        expect(at({}, 'Film.1080p.10bit.AV1')).toBeUndefined();
    });

    it('Dolby Vision over HDR10 needs a screen with either; an APK too old to say rules nothing out', () => {
        const at = (dv8?: boolean) => deviceProblem({ ...tv, dv8 } as never, one({ name: 'A', title: 'Film.1080p.WEB-DL.DV.HDR.HEVC' }));
        expect([at(false), at(true), at()]).toEqual(['Dolby Vision not supported', undefined, undefined]);
    });

    it('sharper than the screen: ranked after the rest (1080p always allowed), never dimmed', () => {
        expect(aboveScreen(one({ name: 'A', title: 'Film.2160p.WEB-DL' }), 720)).toBe(true);
        expect(aboveScreen(one({ name: 'A', title: 'Film.1440p.WEB-DL' }), 1080)).toBe(true);
        expect(aboveScreen(one({ name: 'A', title: 'Film.1080p.WEB-DL' }), 720)).toBe(false);
        expect(aboveScreen(one({ name: 'A', title: 'Film.2160p.WEB-DL' }), 2160)).toBe(false);
        expect(aboveScreen(one({ name: 'A', title: 'Film.2160p.WEB-DL' }))).toBe(false);
        const small = { avc: 2160, hevc: 2160, vp9: 1080, av1: 0, dv: false, hdr: true, screen: 720 };
        expect(deviceProblem(small, one({ name: 'A', title: 'Film.2160p.WEB-DL.HEVC' }))).toBeUndefined();
    });

    it('says nothing on an APK too old to report', () => {
        expect(deviceProblem(null, one({ name: 'A', title: 'Film.2160p.HEVC' }))).toBeUndefined();
    });
});

describe('fallback order and link checks', () => {
    const answer = (addonId: string, ...items: [string, string?][]) => ({
        addonId, addonName: addonId, state: 'done' as const,
        streams: parseStreams({ streams: items.map(([name, title = '']) => ({ name, title, url: `https://${addonId}/${n++}` })) }),
    });

    it('after a failed source, tries its own quality first, then the ranked rest', () => {
        const answers = [answer('a', ['1080p one', '💾 2 GB'], ['720p one', '💾 1 GB'], ['720p two', '💾 1 GB'])];
        const play = buildSources(answers).play;
        const failed = play.find(s => s.stream.name === '720p one')!;
        expect(nextSources(answers, failed, { runtimeMin: 120 })!.map(s => s.stream.name)).toEqual(['720p two', '1080p one']);
    });

    it('a resume that started before the slower addons answered gets their sources as backups', () => {
        const first = [answer('a', ['1080p a', '💾 2 GB'])];
        const [me] = buildSources(first).play;
        const params = playerParams({ type: 'movie', id: 'tt1', name: 'X' } as never, undefined, me, nextSources(first, me));
        expect(params.addon.fallback).toBeUndefined();
        const all = [...first, answer('b', ['1080p b', '💾 2 GB'])];
        expect(withAllBackups(params, all, {}).addon.fallback!.map(f => f.url)).toEqual([buildSources(all).play[1].stream.url]);
        expect(withAllBackups(params, undefined, {})).toBe(params);
    });

    it('a file with no index is never picked or recommended; its row is dimmed in place', () => {
        const answers = [answer('a', ['1080p one', '💾 2 GB'], ['720p one', '💾 1 GB'])];
        const [big, small] = buildSources(answers).play;
        const ctx = { checked: new Map([[big.stream.url!, { ok: true, startMs: 500, noIndex: true }]]) };
        expect(bestSource(answers, ctx)!.stream.name).toBe('720p one');
        expect(nextSources(answers, small, ctx)).toBeUndefined();
        const view = sourcesView(answers, null, undefined, ctx);
        expect(view.list.map(s => s.stream.name)).toEqual(['1080p one', '720p one']); // label order: a result never moves a row
        expect(view.dim.get(big.stream.url!)).toBe(''); // greyed out, no words
        expect(view.recommended.map(s => s.stream.name)).not.toContain('1080p one');
    });

    it("checks a later addon's sources without sizes, so they can rank above the first addon's", () => {
        const first = answer('a', ['720p a1', '💾 1 GB'], ['720p a2', '💾 1 GB'], ['720p a3', '💾 1 GB']);
        const later = answer('b', ['1080p b1']);
        const ctx = { runtimeMin: 120, checked: new Map(buildSources([first]).play.map(s => [s.stream.url!, { ok: true }])) };
        expect(linksToCheck([first, later], ctx).map(l => l.url)).toEqual([buildSources([later]).play[0].stream.url]);
    });
});

describe('Data saver shows where it applies', () => {
    const answer = (...items: [string, string][]) => ({
        addonId: 'a', addonName: 'A', state: 'done' as const,
        streams: parseStreams({ streams: items.map(([name, title]) => ({ name, title, url: `https://ds/${n++}` })) }),
    });
    const answers = [answer(['1080p big', '💾 4 GB'], ['1080p small', '💾 1 GB'], ['720p', '💾 600 MB'], ['SD', '💾 300 MB'])];

    it('Data saver puts the smaller copy first at its quality', () => {
        const checked = new Map(buildSources(answers).play.map(s => [s.stream.url!, { ok: true, startMs: 800 }]));
        expect(sourcesView(answers, null, undefined, { saveData: true, checked }).recommended[0].stream.name).toBe('1080p small');
        expect(sourcesView(answers, null, undefined, { checked }).recommended[0].stream.name).toBe('1080p big');
    });
});

describe('what the file really is beats its label (Dune: Part Two, 2026-12-05)', () => {
    const answer = (...items: [string, string][]) => ({
        addonId: 'a', addonName: 'A', state: 'done' as const,
        streams: parseStreams({ streams: items.map(([name, title]) => ({ name, title, url: `https://f/${n++}` })) }),
    });
    const urls = (a: ReturnType<typeof answer>) => buildSources([a]).play.map(s => s.stream.url!);

    it('a "4K Blu-ray HEVC" label on a 1080p H.264 file shows and ranks as what it is', () => {
        const a = answer(['4K liar', 'Film 2160p BluRay HEVC 💾 2.7 GB'], ['1080p honest', 'Film 1080p WEB-DL x264 💾 3.6 GB']);
        const [liar] = urls(a);
        const checked = new Map([[liar, { ok: true, bytes: 3.94e9, quality: '1080p', codec: 'H.264', audio: ['hi', 'en'] }]]);
        const s = sourcesView([a], null, undefined, { checked }).list.find(x => x.stream.url === liar)!;
        expect([s.quality, s.tags.includes('Blu-ray'), s.tags.includes('HEVC'), s.tags.includes('H.264'), s.size, s.languages])
            .toEqual(['1080p', false, false, true, '3.67 GB', ['hi', 'en']]);
    });

    it('a dub in another language goes after the user\'s language, even at a lower quality', () => {
        const a = answer(['1080p dub', 'Film 1080p Hindi dub audio 💾 1.4 GB'], ['720p english', 'Film 720p English 💾 1 GB']);
        // Both tested and working: the ranking decides (untested, Play takes addon order).
        const checked = new Map(urls(a).map(u => [u, { ok: true, startMs: 500 }]));
        expect(bestSource([a], { language: 'en', checked })!.stream.name).toBe('720p english');
    });

    it("none in the user's language (an Indian film): quality first, an unlabeled copy only wins ties", () => {
        const a = answer(['480p plain', 'Film 480p 💾 0.7 GB'], ['1080p hindi', 'Film 1080p Hindi 💾 4 GB'], ['1080p plain', 'Film 1080p 💾 4 GB']);
        expect(rankSources(buildSources([a]).play, { language: 'en' }).ranked.map(s => s.stream.name)).toEqual(['1080p plain', '1080p hindi', '480p plain']);
    });

    it('a file read as Hindi + Tamil is not "multi" for an English user (Leo, 2026-12-06)', () => {
        const a = answer(['1080p hi+ta', 'Film 1080p 💾 3.4 GB'], ['1080p four', 'Film 1080p 💾 3.4 GB']);
        const [hita, four] = urls(a);
        const checked = new Map([[hita, { ok: true, startMs: 700, audio: ['hi', 'ta'] }], [four, { ok: true, startMs: 4100, audio: ['te', 'ta', 'hi', 'en'] }]]);
        expect(bestSource([a], { language: 'en', checked })!.stream.name).toBe('1080p four');
    });

    it('a link that did not answer in time goes after one that did, at the same quality', () => {
        const a = answer(['1080p slow', 'Film 1080p 💾 9 GB'], ['1080p quick', 'Film 1080p 💾 9 GB']);
        const [slow, quick] = urls(a);
        const checked = new Map([[slow, {}], [quick, { ok: true, startMs: 900 }]]);
        expect(bestSource([a], { checked })!.stream.name).toBe('1080p quick');
    });

    it('a slow or failed copy falls back to the same file on another server first', () => {
        const a = answer(['1080p r2', 'Film 1080p 💾 2 GB'], ['1080p other', 'Film 1080p 💾 4 GB'], ['1080p pixeldrain', 'Film 1080p 💾 2.01 GB']);
        const [r2] = urls(a);
        const failed = buildSources([a]).play.find(s => s.stream.url === r2)!;
        expect(nextSources([a], failed)!.map(s => s.stream.name)).toEqual(['1080p pixeldrain', '1080p other']);
    });
});

describe('an addon whose links have all expired', () => {
    const { allExpired } = require('../../src/services/addons/rank');
    const now = Date.UTC(2026, 11, 9, 12);
    const old = 'https://x/f.mkv?X-Amz-Date=20261209T100000Z&X-Amz-Expires=3600';
    const live = 'https://x/f.mkv?X-Amz-Date=20261209T115000Z&X-Amz-Expires=3600';
    it('is asked again only when every link (or the file it leads to) is past its expiry', () => {
        expect(allExpired([old], undefined, now)).toBe(true);
        expect(allExpired([old, live], undefined, now)).toBe(false);
        expect(allExpired(['https://hub/a'], new Map([['https://hub/a', { media: old }]]), now)).toBe(true);
        expect(allExpired(['https://hub/a'], undefined, now)).toBe(false);
        expect(allExpired([], undefined, now)).toBe(false);
    });
});

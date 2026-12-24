import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('react-native-mmkv', () => ({
    createMMKV: () => ({ set: () => {}, getString: () => undefined, remove: () => {} }),
}));

import {
    sameFile, refreshedParams,
    autoPick, bestSource, checkProgress, continueWatching, linksToCheck, credits, episodeLabel, externalLink, historyKey, isFilm, lastUsedFor, mainAction, mainButton,
    features, nextVideo, parseHistoryKey, playedBefore, playedKey, playLine, playName, playerParams, savedKey, savedTitles, seasonEpisodes, seasons, sourcesView, storedContext,
    titleRoute, type Answer,
} from '../../src/services/addons/play';
import { deviceProblem, UHD_TV_ROWS } from '../../src/services/addons/rank';
import { describe as describeSource, type Source } from '../../src/services/addons/streams';

/** These links were tried and brought video in a second. */
const quick = (...urls: string[]) => ({ checked: new Map(urls.map(u => [u, { ok: true, startMs: 1000 }])) });
import type { AddonPlayContext, Meta, Stream, Video } from '../../src/services/addons/types';
import { isReplayable, useVideoHistoryStore } from '../../src/store/videoHistoryStore';
import type { VideoHistoryEntry } from '../../src/types';

// Playing addon titles (docs/addons.md 8.1, 8.2, 8.4, S5, S6, S6b).

const ep = (season: number, episode: number, extra: Partial<Video> = {}): Video =>
    ({ id: `tt1:${season}:${episode}`, title: `E${episode}`, season, episode, ...extra });

const show: Meta = {
    id: 'tt1', type: 'series', name: 'The Show', posterShape: 'poster', genres: [], links: [], poster: 'https://p/show.jpg',
    // Out of order on purpose, with a special between seasons.
    videos: [ep(2, 1), ep(1, 2), ep(0, 1), ep(1, 1), ep(2, 2)],
};
const film: Meta = { id: 'tt9', type: 'movie', name: 'A Film', posterShape: 'poster', genres: [], links: [], videos: [] };

const stream = (url: string, s: Partial<Stream> = {}): Stream => ({ kind: 'url', url, subtitles: [], ...s });
const done = (addonId: string, streams: Stream[]): Answer => ({ addonId, addonName: addonId.toUpperCase(), state: 'done', streams });
const loading = (addonId: string): Answer => ({ addonId, addonName: addonId.toUpperCase(), state: 'loading' });
const failed = (addonId: string): Answer => ({ addonId, addonName: addonId.toUpperCase(), state: 'error' });

const ctx = (videoId: string, extra: Partial<AddonPlayContext> = {}): AddonPlayContext =>
    ({ addonId: 'a', type: 'series', metaId: 'tt1', videoId, title: 'The Show', ...extra });
const entry = (videoId: string, position: number, duration: number, at: number, extra: Partial<VideoHistoryEntry> = {}): VideoHistoryEntry => ({
    videoPath: historyKey(extra.addon?.type ?? 'series', videoId), videoName: 'x', videoId: 'x', lastWatchedTime: at,
    lastPausedPosition: position, duration, viewCount: 1, bookmarks: [], addon: ctx(videoId), ...extra,
});

describe('history keys (8.4)', () => {
    it('keys by type and video id, never by the source link, and reads the key back', () => {
        const key = historyKey('series', 'tt0108778:1:1');
        expect(key).toBe('addon://series/tt0108778%3A1%3A1');
        expect(parseHistoryKey(key)).toEqual({ type: 'series', videoId: 'tt0108778:1:1' });
        expect(parseHistoryKey('addon://movie/kitsu%3A1')).toEqual({ type: 'movie', videoId: 'kitsu:1' });
        expect(parseHistoryKey('https://x/y')).toBeNull();
        expect(isReplayable(key)).toBe(true);
    });

    it('stores no source details', () => {
        const kept = storedContext(ctx('tt1:1:1', { subtitles: [{ id: 's', url: 'u', lang: 'eng' }], filename: 'f.mkv', videoSize: 9, videoHash: 'h', bingeGroup: 'g' }));
        expect(kept).toEqual(ctx('tt1:1:1', { bingeGroup: 'g' }));
    });

    it('replays a part-watched entry through its title page with the sheet picking last time\'s source', () => {
        const route = titleRoute({ ...entry('tt1:1:2', 600, 2400, 1), addon: ctx('tt1:1:2', { poster: 'p' }) }, 7);
        expect(route).toEqual({
            type: 'series', id: 'tt1',
            preview: { id: 'tt1', type: 'series', name: 'The Show', poster: 'p', posterShape: 'poster', genres: [] },
            sheet: { videoId: 'tt1:1:2', auto: true, at: 7 },
        });
        // Finished or never started: just the title page, whose button offers what's next.
        expect(titleRoute({ ...entry('tt1:1:2', 2400, 2400, 1), addon: ctx('tt1:1:2') }).sheet).toBeUndefined();
        expect(titleRoute({ ...entry('tt1:1:2', 0, 0, 1), addon: ctx('tt1:1:2') }).sheet).toBeUndefined();
    });
});

describe('history store with addon entries', () => {
    const store = () => useVideoHistoryStore.getState();
    beforeEach(() => useVideoHistoryStore.setState({ history: new Map() }));

    it('keeps the addon play by its key with its title, not its headers', () => {
        const key = historyKey('series', 'tt1:1:1');
        store().incrementViewCount(key, 'The Show S01E01', undefined, undefined, { addon: ctx('tt1:1:1') });
        store().updatePlaybackPosition(key, 'The Show S01E01', 300, 1200);
        const e = store().getVideoHistory(key, 'The Show S01E01')!;
        expect(e).toMatchObject({ videoPath: key, lastPausedPosition: 300, addon: ctx('tt1:1:1') });
        expect(e.headers).toBeUndefined();
        expect(store().getAllHistory().map(x => x.videoPath)).toEqual([key]);
    });

    it('clearing the watch history keeps Saved for later, as never played', () => {
        const key = savedKey(film);
        store().setSaved(key, 'A Film', ctx('tt9', { type: 'movie', metaId: 'tt9' }), true);
        store().incrementViewCount(key, 'A Film');
        store().incrementViewCount(historyKey('movie', 'tt8'), 'B');
        store().clearAllHistory();
        expect([...store().history.keys()]).toEqual([key]);
        expect(store().history.get(key)).toMatchObject({ saved: true, viewCount: 0, lastPausedPosition: 0, addon: { metaId: 'tt9' } });
    });

    it('saves for later at 0, out of Recents until played; unsaving an unplayed title removes it', () => {
        const key = savedKey(film);
        store().setSaved(key, 'A Film', ctx('tt9', { type: 'movie', metaId: 'tt9' }), true);
        expect(store().history.get(key)).toMatchObject({ saved: true, lastPausedPosition: 0, viewCount: 0 });
        expect(store().getAllHistory()).toEqual([]);
        store().incrementViewCount(key, 'A Film');
        expect(store().getAllHistory().map(x => x.videoPath)).toEqual([key]);
        // Removed from Recents: out of history, still saved.
        store().clearVideoHistory(key);
        expect(store().getAllHistory()).toEqual([]);
        expect(store().history.get(key)).toMatchObject({ saved: true, viewCount: 0 });
        store().incrementViewCount(key, 'A Film');
        store().setSaved(key, 'A Film', undefined, false);
        expect(store().history.get(key)?.saved).toBe(false);

        const other = historyKey('movie', 'tt8');
        store().setSaved(other, 'B', undefined, true);
        store().setSaved(other, 'B', undefined, false);
        expect(store().history.has(other)).toBe(false);
    });
});

describe('episodes (S5, 8.2)', () => {
    it('lists seasons with Specials last and episodes in order', () => {
        expect(seasons(show)).toEqual([1, 2, 0]);
        expect(seasonEpisodes(show, 1).map(v => v.id)).toEqual(['tt1:1:1', 'tt1:1:2']);
        expect(isFilm(show)).toBe(false);
        expect(isFilm(film)).toBe(true);
        expect(isFilm({ ...show, defaultVideoId: 'tt1:1:1' })).toBe(true);
    });

    it('goes to the next episode across seasons, skipping Specials, and stops at the end', () => {
        expect(nextVideo(show, 'tt1:1:1')?.id).toBe('tt1:1:2');
        expect(nextVideo(show, 'tt1:1:2')?.id).toBe('tt1:2:1');
        expect(nextVideo(show, 'tt1:2:2')).toBeUndefined();
        expect(nextVideo(show, 'tt1:0:1')).toBeUndefined();
    });

    it('names plays so the player and Recents show "S1 E2"', () => {
        expect(playName(show, ep(1, 2))).toBe('The Show S01E02');
        expect(playName(film)).toBe('A Film');
        expect(playName(show, { id: 'x', title: 'Pilot' })).toBe('The Show - Pilot');
        expect(episodeLabel(ep(1, 2))).toBe('S1 E2');
    });

    it('offers Play, Resume S1 E2, or the next episode after a finished one', () => {
        expect(mainAction(film, [])).toEqual({ label: 'Play', videoId: 'tt9' });
        expect(mainAction(film, [entry('tt9', 60, 600, 1, { addon: ctx('tt9', { type: 'movie', metaId: 'tt9' }) })]))
            .toEqual({ label: 'Resume', videoId: 'tt9' });
        expect(mainAction(show, [])).toEqual({ label: 'Play S1 E1', videoId: 'tt1:1:1' });
        expect(mainAction(show, [entry('tt1:1:1', 1200, 1200, 1), entry('tt1:1:2', 300, 1200, 2)]))
            .toEqual({ label: 'Resume S1 E2', videoId: 'tt1:1:2' });
        expect(mainAction(show, [entry('tt1:1:2', 1200, 1200, 3)])).toEqual({ label: 'Play S2 E1', videoId: 'tt1:2:1' });
        // Another title's history doesn't count.
        expect(mainAction(show, [entry('tt1:1:2', 300, 1200, 2, { addon: ctx('tt1:1:2', { metaId: 'tt2' }) })]))
            .toEqual({ label: 'Play S1 E1', videoId: 'tt1:1:1' });
    });

    it('puts where you are under Resume, with the ring\'s progress', () => {
        expect(mainButton(film, [])).toEqual({ label: 'Play', videoId: 'tt9' });
        expect(mainButton(film, [entry('tt9', 372, 912, 1, { addon: ctx('tt9', { type: 'movie', metaId: 'tt9' }) })]))
            .toEqual({ label: 'Resume', sub: '9 min left · from 6:12', progress: 372 / 912, videoId: 'tt9' });
        expect(mainButton(show, [entry('tt1:1:2', 300, 660, 2)]))
            .toEqual({ label: 'Resume', sub: 'S1 E2 · 6 min left', progress: 300 / 660, videoId: 'tt1:1:2' });
        expect(mainButton(show, [entry('tt1:1:2', 1200, 1200, 3)])).toEqual({ label: 'Play S2 E1', videoId: 'tt1:2:1' });
    });

    it('builds the player\'s params from a source', () => {
        const source = describeSource('a', 'A', stream('https://x/v.mkv', {
            name: '1080p', headers: { Referer: 'https://x/' }, bingeGroup: 'g', filename: 'v.mkv', videoSize: 5,
            subtitles: [{ id: 's', url: 'https://x/s.srt', lang: 'eng' }],
        }));
        expect(playerParams(show, ep(1, 2), source)).toEqual({
            videoPath: 'https://x/v.mkv', videoName: 'The Show S01E02', cleanTitle: 'The Show', imdbId: undefined,
            playMode: 'normal', external: { headers: { Referer: 'https://x/' } },
            addon: {
                addonId: 'a', addonName: 'A', tags: [], type: 'series', metaId: 'tt1', videoId: 'tt1:1:2', title: 'The Show', poster: 'https://p/show.jpg',
                season: 1, episode: 2, episodeTitle: 'E2', bingeGroup: 'g', quality: '1080p',
                subtitles: [{ id: 's', url: 'https://x/s.srt', lang: 'eng' }], filename: 'v.mkv', url: 'https://x/v.mkv', videoSize: 5, videoHash: undefined,
                releaseGroup: undefined, bytes: 5, format: '1080p', fallback: undefined, tries: undefined,
            },
        });
    });
});

describe('Last used (5.5) and what plays without asking (S6, 8.2)', () => {
    it('takes last time\'s source from the newest play of the title, any episode', () => {
        const older = entry('tt1:1:1', 10, 100, 1, { addon: ctx('tt1:1:1', { addonId: 'a', bingeGroup: 'old' }) });
        const newer = entry('tt1:1:2', 10, 100, 2, { addon: ctx('tt1:1:2', { addonId: 'b', bingeGroup: 'new', quality: '4K' }) });
        expect(lastUsedFor([older, newer], show)).toEqual({ addonId: 'b', bingeGroup: 'new', quality: '4K' });
        expect(lastUsedFor([], show)).toBeUndefined();
    });

    it('next episode: same bingeGroup first, else same addon and quality, else the list', () => {
        const answers = [
            done('a', [stream('https://a/1', { name: '4K', bingeGroup: 'a|4k' }), stream('https://a/2', { name: '1080p', bingeGroup: 'a|1080' })]),
            done('b', [stream('https://b/1', { name: '1080p', bingeGroup: 'b|1080' })]),
        ];
        expect(autoPick(answers, { addonId: 'a', bingeGroup: 'a|1080', quality: '4K' }, true)?.stream.url).toBe('https://a/2');
        expect(autoPick(answers, { addonId: 'a', bingeGroup: 'gone', quality: '4K' }, true)?.stream.url).toBe('https://a/1');
        expect(autoPick(answers, { addonId: 'b', quality: '720p' }, true)).toBeNull();
        // Not on a plain Play: the user chooses.
        expect(autoPick(answers, { addonId: 'a', bingeGroup: 'a|1080' }, false)).toBeNull();
    });

    it('plays last time\'s source as soon as its addon answers, before slower ones', () => {
        const answers = [done('a', [stream('https://a/1', { bingeGroup: 'g' })]), loading('b')];
        expect(autoPick(answers, { addonId: 'a', bingeGroup: 'g' }, true)?.stream.url).toBe('https://a/1');
    });

    it('plays the only playable source at once, but only once every addon has answered', () => {
        const one = done('a', [stream('https://a/1'), { kind: 'other', subtitles: [], name: 'torrent' }]);
        expect(autoPick([one, loading('b')], undefined, false)).toBeNull();
        expect(autoPick([one, failed('b')], undefined, false)?.stream.url).toBe('https://a/1');
        expect(autoPick([one, done('b', [stream('https://b/1')])], undefined, false)).toBeNull();
        // An "Open in another app" choice means there is a choice to make.
        expect(autoPick([done('a', [stream('https://a/1'), { kind: 'external', externalUrl: 'https://web', subtitles: [] }])], undefined, false)).toBeNull();
        expect(autoPick([], undefined, false)).toBeNull();
    });
});

describe('the sources list\'s states (S6, S6b; ux-overhaul §3, §12.8 part 2)', () => {
    const q = (url: string, name: string, title = '') => stream(url, { name, description: title });

    it('while addons answer: "1 of 2 answered", answered ones listed, answered ones recommended, no "nothing" yet', () => {
        const v = sourcesView([done('a', [q('https://a/1', '1080p'), q('https://a/2', '720p'), q('https://a/3', 'SD')]), loading('b')], null, undefined, quick('https://a/1', 'https://a/2', 'https://a/3'));
        expect(v.loading).toBe(true);
        expect([v.answered, v.asked]).toEqual([1, 2]);
        expect(v.nothing).toBe(false);
        expect(v.recommended.map(s => s.stream.url)).toEqual(['https://a/1', 'https://a/2', 'https://a/3']);
        expect(v.failed).toEqual([]);
        expect(v.list.map(s => s.addonId)).toEqual(['a', 'a', 'a']);
        expect(v.addons.map(a => [a.addonId, a.n, a.state])).toEqual([['a', 3, 'done'], ['b', 0, 'loading']]);
    });

    it('quality tabs with counts once two levels have sources; a tab shows that level in every addon', () => {
        const answers = [done('a', [q('https://a/1', '1080p'), q('https://a/2', '720p')]), done('b', [q('https://b/1', '1080p')])];
        const v = sourcesView(answers, null);
        expect(v.total).toBe(3);
        expect(v.tabs.map(t => [t.label, t.n])).toEqual([['All', 3], ['1080p', 2], ['720p', 1]]);
        const hd = sourcesView(answers, '1080p');
        expect(hd.tab).toBe('1080p');
        expect(hd.list.map(s => s.addonId)).toEqual(['a', 'b']);
        // A tab whose level has no sources falls back to All; one level still gets its tabs.
        expect(sourcesView(answers, '4K').tab).toBeNull();
        expect(sourcesView([done('a', [q('https://a/1', '1080p')])], null).tabs.map(t => t.n)).toEqual([1, 1]);
    });

    it('one list for every addon; the addon filter narrows it and its quality counts become its own', () => {
        const answers = [done('a', [q('https://a/1', '1080p'), q('https://a/2', '720p')]), done('b', [q('https://b/1', '1080p')]), failed('c')];
        expect(sourcesView(answers, null).list).toHaveLength(3);
        const b = sourcesView(answers, null, undefined, {}, undefined, 'b');
        expect([b.addon, b.list.map(s => s.stream.url), b.tabs.length]).toEqual(['b', ['https://b/1'], 2]);
        expect(sourcesView(answers, null, undefined, {}, undefined, 'a').tabs.map(t => [t.label, t.n])).toEqual([['All', 2], ['1080p', 1], ['720p', 1]]);
        // An addon with nothing to show (failed, or gone after a retry) falls back to All addons.
        expect(sourcesView(answers, null, undefined, {}, undefined, 'c').addon).toBeNull();
        expect(sourcesView(answers, null).addons.map(x => [x.addonId, x.n, x.state])).toEqual([['a', 2, 'done'], ['b', 1, 'done'], ['c', 0, 'error']]);
    });

    it('nothing playable: every addon answered or failed, no source and nothing to open', () => {
        const v = sourcesView([done('a', [{ kind: 'other', subtitles: [], name: 'torrent' }]), failed('b')], null);
        expect(v.nothing).toBe(true);
        expect(v.list).toEqual([]);
        expect(v.failed.map(a => a.addonId)).toEqual(['b']);
    });

    it('dims what is never picked by itself, with the reason', () => {
        const v = sourcesView([done('a', [q('https://a/1', '1080p'), q('https://a/2', '1080p ⬇️')])], null);
        expect(v.dim.get('https://a/2')).toBe('Not ready yet');
        expect(v.dim.has('https://a/1')).toBe(false);
    });

    it('keeps Last played apart from Recommended, and lists "Open in another app" apart', () => {
        const v = sourcesView([done('a', [
            stream('https://a/1', { name: '720p' }), stream('https://a/2', { name: '1080p' }),
            { kind: 'external', externalUrl: 'https://web/x', androidTvUrl: 'intent://x#Intent;end', subtitles: [] },
        ])], null, { addonId: 'a', quality: '1080p' });
        expect(v.lastPlayed?.stream.url).toBe('https://a/2');
        const three = sourcesView([done('a', [q('https://a/1', '1080p'), q('https://a/2', '720p'), q('https://a/3', 'SD'), q('https://a/4', '1080p two')])], null,
            { addonId: 'a', quality: '1080p' }, quick('https://a/1', 'https://a/2', 'https://a/3', 'https://a/4'));
        expect(three.lastPlayed?.stream.url).toBe('https://a/1');
        expect(three.recommended.map(s => s.stream.url)).toEqual(['https://a/4', 'https://a/2', 'https://a/3']);
        expect(v.external.map(s => s.stream.externalUrl)).toEqual(['https://web/x']);
        expect(externalLink(v.external[0].stream, false)).toBe('https://web/x');
        expect(externalLink(v.external[0].stream, true)).toBe('intent://x#Intent;end');
        expect(externalLink({ kind: 'external', externalUrl: 'file:///sdcard/x', subtitles: [] }, false)).toBeUndefined();
    });
});

describe('Recommended and the row text (ux-overhaul §3, §12.8 part 2)', () => {
    const src = (url: string, name: string, title: string, addonId = 'a') => describeSource(addonId, addonId.toUpperCase(), stream(url, { name, description: title }));
    const best = src('https://1', '1080p', 'Film.1080p.WEB-DL.HDR.DDP5.1 💾 1.4 GB');
    const big = src('https://2', '1080p', 'Film.1080p.BluRay.Atmos 💾 6.2 GB', 'c');
    const small = src('https://3', '720p', 'Film.720p.WEB 💾 650 MB');
    const sd = src('https://4', 'SD', 'Film.480p 💾 300 MB');
    const uhd = src('https://5', '4K', 'Film.2160p.WEB-DL 💾 14 GB');

    const answers = [done('a', [best.stream, big.stream, small.stream, sd.stream].map(st => ({ ...st })))];
    const tried = (startMs: Record<string, number | undefined>) =>
        ({ checked: new Map(Object.entries(startMs).map(([u, ms]) => [u, ms === undefined ? {} : { ok: true, startMs: ms }])) });

    it('one pick per quality, best quality first, up to 3: tried and quick to bring their video; no reason labels', () => {
        const v = sourcesView(answers, null, undefined, tried({ 'https://1': 900, 'https://2': 1200, 'https://3': 700, 'https://4': 400 }));
        expect(v.recommended.map(s => s.quality)).toEqual(['1080p', '720p', 'SD']);
        expect(v.recommended.map(s => s.stream.url)).toEqual(['https://2', 'https://3', 'https://4']);
    });

    it("a quality whose only quick copy is too heavy keeps its row in place; Play plays the first row that fits; a copy that fits wins", () => {
        // 0.5 MB/s usual: 6.2 GB over 2 h needs 0.86 MB/s, 1.4 GB 0.19 MB/s.
        const ok = { ok: true, startMs: 800 };
        const ctx = (checked: Map<string, object>) => ({ runtimeMin: 120, speedBps: 0.5e6, checked });
        // https://1 (fits) not tried yet: the heavy one waits for it.
        const waiting = new Map<string, object>([['https://2', ok], ['https://3', ok]]);
        expect(sourcesView(answers, null, undefined, ctx(waiting)).recommended.map(s => s.stream.url)).toEqual(['https://3']);
        // https://1 brought no video: the heavy one has its 1080p row; Play plays the 720p that fits.
        const only = new Map<string, object>([['https://2', ok], ['https://1', { ok: undefined }], ['https://3', ok]]);
        expect(sourcesView(answers, null, undefined, ctx(only)).recommended.map(s => s.stream.url)).toEqual(['https://2', 'https://3']);
        expect(bestSource(answers, ctx(only))?.stream.url).toBe('https://3');
        const both = new Map<string, object>([['https://2', ok], ['https://1', ok], ['https://3', ok]]);
        expect(sourcesView(answers, null, undefined, { runtimeMin: 120, speedBps: 0.5e6, checked: both }).recommended.map(s => s.stream.url)).toEqual(['https://1', 'https://3']);
    });

    it('sharper than the screen comes after the rest; a Recommended language leaves out copies known to be in another', () => {
        const all = [done('a', [uhd.stream, best.stream, small.stream, sd.stream].map(st => ({ ...st })))];
        const v = sourcesView(all, null, undefined, { screen: 1080, ...tried({ 'https://5': 900, 'https://1': 900, 'https://3': 900, 'https://4': 900 }) });
        expect(v.recommended.map(s => s.quality)).toEqual(['1080p', '720p', 'SD']);
        const hindi = src('https://8', '1080p', 'Film.1080p.WEB-DL.Hindi 💾 2 GB');
        const english = src('https://9', '720p', 'Film.720p.WEB.English 💾 1 GB');
        const lang = sourcesView([done('a', [hindi.stream, english.stream].map(st => ({ ...st })))], null, undefined,
            { language: 'en', ...tried({ 'https://8': 900, 'https://9': 900 }) });
        expect(lang.recommended.map(s => s.stream.url)).toEqual(['https://9']);
    });

    it('Play: no row has a pick yet, a tested copy before an untested top-ranked one; last played only while it can play', () => {
        const all = [done('a', [uhd.stream, best.stream].map(st => ({ ...st })))];
        // A phone: 4K has no row; only the 4K copy is tested so far.
        expect(bestSource(all, tried({ 'https://5': 900 }))?.stream.url).toBe('https://5');
        // Last time's copy can't skip now: a resume would start over, so Play takes another.
        const noSeek = { checked: new Map<string, object>([['https://1', { ok: true, startMs: 900, noIndex: true }], ['https://5', { ok: true, startMs: 900 }]]) };
        expect(bestSource(all, noSeek, { addonId: 'a', url: 'https://1' } as never)?.stream.url).toBe('https://5');
    });

    it('Play before any test: skips AV1 on a low-memory device without AV1 hardware, and a source known index-less; takes the next in ranking order', () => {
        const caps = { avc: 1080, hevc: 1080, vp9: 1080, av1: 0, dv: false, hdr: false };
        const answers = [done('a', [
            stream('https://a/av1', { name: '1080p AV1' }),
            stream('https://a/noidx', { name: '1080p' }),
            stream('https://a/ok', { name: '720p' }),
        ])];
        const rank = { deviceProblem: (x: Source) => deviceProblem(caps, x, true), checked: new Map<string, object>([['https://a/noidx', { ok: true, startMs: 500, noIndex: true }]]) };
        expect(bestSource(answers, rank as never)?.stream.url).toBe('https://a/ok');
        // Phones with enough memory keep the software decoder.
        expect(bestSource(answers, { deviceProblem: (x: Source) => deviceProblem(caps, x, false) })?.stream.url).toBe('https://a/av1');
        // Twelve at one quality: one check wanted for its row, not twelve.
        const many = [done('a', Array.from({ length: 12 }, (_, i) => stream('https://m/' + i, { name: '720p' })))];
        expect(linksToCheck(many, {}).length).toBe(1);
    });

    it("a checked link the player's own decoders don't handle is never picked by itself, and the card says why", () => {
        const answers = [done('a', [stream('https://a/hevc', { name: '4K HEVC' }), stream('https://a/ok', { name: '720p' })])];
        const checked = new Map<string, object>([['https://a/hevc', { ok: true, startMs: 500, plays: false }], ['https://a/ok', { ok: true, startMs: 500, plays: true }]]);
        expect(bestSource(answers, { checked } as never)?.stream.url).toBe('https://a/ok');
    });

    it('checks by rows: Play\'s row first, one per row; a pick wants nothing, but Play\'s row and the focused one get a backup', () => {
        const a720 = src('https://6', '720p', 'Film.720p.WEB 💾 700 MB');
        const list = [done('a', [best.stream, big.stream, small.stream, a720.stream, sd.stream].map(st => ({ ...st })))];
        const urls = (c: object, focus?: string) => linksToCheck(list, c, focus).map(l => l.url);
        // Nothing tried: the top-ranked row first (1080p: https://2), then the other rows top to bottom.
        const first = urls({});
        expect(first).toHaveLength(3);
        expect(first[0]).toBe('https://2');
        expect(first[2]).toBe('https://4');
        // 1080p and SD have picks: only 720p wants one, and Play's row (1080p) its backup.
        const picks = tried({ 'https://2': 900, 'https://4': 900 });
        expect(urls(picks)).toEqual(['https://1', first[1]]);
        // 720p's focused too: a backup there after its pick.
        const all = tried({ 'https://2': 900, 'https://4': 900, [first[1]]: 900 });
        expect(urls(all)).toEqual(['https://1']);
        expect(urls(all, '720p')).toEqual(['https://1', first[1] === 'https://3' ? 'https://6' : 'https://3']);
        // Every row filled and nothing else untried in Play's row: nothing wanted.
        expect(urls(tried({ 'https://2': 900, 'https://1': 900, 'https://4': 900, [first[1]]: 900 }))).toEqual([]);
    });

    it('a row goes down its list past a dead and an unknown result; a filled row wants nothing; the progress counts only these', () => {
        const a720 = src('https://6', '720p', 'Film.720p.WEB 💾 700 MB');
        const list = [done('a', [small.stream, a720.stream, sd.stream].map(st => ({ ...st })))];
        const row720 = (checked: [string, object][]) => linksToCheck(list, { checked: new Map(checked) as never }).map(l => l.url).filter(u => u === 'https://3' || u === 'https://6');
        const top = row720([])[0];
        const next = top === 'https://3' ? 'https://6' : 'https://3';
        expect(row720([[top, { ok: false }]])).toEqual([next]);
        expect(row720([[top, {}]])).toEqual([next]);
        // Filled: only Play's row (here 720p, the best) still wants its backup.
        expect(row720([[top, { ok: true, startMs: 900 }]])).toEqual([next]);
        expect(row720([[top, { ok: true, startMs: 900 }], [next, { ok: true, startMs: 900 }]])).toEqual([]);
        // Progress: nothing tried, 2 wanted (720p, SD); 720p filled: 1 of 2.
        expect(checkProgress(list, {})).toEqual({ done: 0, total: 2 });
        expect(checkProgress(list, tried({ [top]: 900 }))).toEqual({ done: 1, total: 2 });
    });

    it("Play's row stops at one working backup, even with copies left untried", () => {
        const copies = ['https://6', 'https://7', 'https://8'].map(u => src(u, '720p', 'Film.720p.WEB 💾 700 MB'));
        const list = [done('a', copies.map(c => ({ ...c.stream })))];
        const want = (checked: object) => linksToCheck(list, checked).map(l => l.url);
        const first = want({})[0];
        const second = want(tried({ [first]: 900 }))[0];
        expect(second).toBeDefined();
        expect(want(tried({ [first]: 900, [second]: 900 }))).toEqual([]);
    });

    it('a copy on a server at rest waits its turn: another server is asked, the resting one only when alone', () => {
        const copies = ['https://lim/1', 'https://lim/2', 'https://ok/3'].map(u => src(u, '720p', 'Film.720p.WEB 💾 700 MB'));
        const list = [done('a', copies.map(c => ({ ...c.stream })))];
        const resting = (u: string) => u.startsWith('https://lim/');
        expect(linksToCheck(list, {}).map(l => l.url)).toEqual(['https://lim/1']);
        expect(linksToCheck(list, {}, undefined, resting).map(l => l.url)).toEqual(['https://ok/3']);
        expect(linksToCheck(list, { checked: new Map([['https://ok/3', { ok: false }]]) as never }, undefined, resting).map(l => l.url)).toEqual(['https://lim/1']);
    });

    it('Play before any row is ready: the first suitable in ranking order, not above the screen', () => {
        const all = [done('a', [sd.stream, uhd.stream, best.stream].map(st => ({ ...st })))];
        expect(bestSource(all, { screen: 1080 })?.stream.url).toBe('https://1');
        expect(bestSource(all, {})?.stream.url).toBe('https://5');
    });

    it('Play before any test follows Data saver, the connection and the language, as the tested ranking does', () => {
        // Data saver: the smallest 1080p; without it the Blu-ray.
        expect(bestSource(answers, { saveData: true })?.stream.url).toBe('https://1');
        expect(bestSource(answers, {})?.stream.url).toBe('https://2');
        // 0.5 MB/s: the 6.2 GB copy needs 0.86.
        expect(bestSource(answers, { runtimeMin: 120, speedBps: 0.5e6 })?.stream.url).toBe('https://1');
        // A Hindi copy that fits ranks before an English one of unknown size; Recommended leaves it out, so Play does.
        const hindi = src('https://8', '1080p', 'Film.1080p.WEB-DL.Hindi 💾 2 GB');
        const english = src('https://9', '720p', 'Film.720p.WEB.English');
        const list = [done('a', [hindi.stream, english.stream].map(st => ({ ...st })))];
        const en = { language: 'en', runtimeMin: 120, speedBps: 2e6 };
        expect(bestSource(list, en)?.stream.url).toBe('https://9');
        expect(linksToCheck(list, en).map(l => l.url)).toEqual(['https://9']);
        // The English one is dead: the Hindi one gets its check, and Play.
        const noEnglish = { ...en, checked: new Map<string, object>([['https://9', { ok: false }]]) };
        expect(linksToCheck(list, noEnglish).map(l => l.url)).toEqual(['https://8']);
        expect(bestSource(list, noEnglish)?.stream.url).toBe('https://8');
    });

    it('nothing works in the rows: copies above the screen are checked one at a time, and Play takes the one that works', () => {
        const uhd2 = src('https://6', '4K', 'Film.2160p.WEB 💾 15 GB');
        const list = [done('a', [uhd.stream, uhd2.stream, sd.stream].map(st => ({ ...st })))];
        const at = (checked: [string, object][]) => ({ screen: 1080, checked: new Map<string, object>(checked) });
        const want = (...c: [string, object][]) => linksToCheck(list, at(c)).map(l => l.url);
        const ok = { ok: true, startMs: 900 };
        // SD can still work, or works: no 4K copy is opened.
        expect(want()).toEqual(['https://4']);
        expect(want(['https://4', ok])).toEqual([]);
        // SD is dead: the first 4K, then the next; one that works ends it, and is what Play plays.
        const [first] = want(['https://4', { ok: false }]);
        const [second] = want(['https://4', { ok: false }], [first, { ok: false }]);
        expect([first, second].sort()).toEqual(['https://5', 'https://6']);
        expect(want(['https://4', { ok: false }], [first, {}], [second, ok])).toEqual([]);
        expect(bestSource(list, at([['https://4', { ok: false }], [first, {}], [second, ok]]))?.stream.url).toBe(second);
        // Only copies above the screen: checked from the start, never one that isn't ready.
        const only = [done('a', [stream('https://n', { name: '4K ⬇️' }), { ...uhd.stream }])];
        expect(linksToCheck(only, { screen: 1080 }).map(l => l.url)).toEqual(['https://5']);
    });

    it('a next episode starts on last time\'s bingeGroup, another link; not once it is dead', () => {
        const g = (url: string, group: string) => stream(url, { name: '1080p', bingeGroup: group });
        const list = [done('a', [g('https://e2/x', 'other'), g('https://e2/t', 'tor-1080p')])];
        const last = { addonId: 'a', bingeGroup: 'tor-1080p', url: 'https://e1/t' };
        expect(bestSource(list, {}, last)?.stream.url).toBe('https://e2/t');
        expect(bestSource(list, { checked: new Map([['https://e2/t', { ok: false }]]) as never }, last)?.stream.url).not.toBe('https://e2/t');
    });

    it("only last time's copy works at a quality: its row shows it, not \"No working source found\"", () => {
        const c = { ...tried({ 'https://1': 900, 'https://3': 900 }) };
        c.checked.set('https://4', { ok: false } as never);
        const sd2 = src('https://7', 'SD', 'Film.480p.DVD 💾 400 MB');
        const list = [done('a', [best.stream, small.stream, sd.stream, sd2.stream].map(st => ({ ...st })))];
        c.checked.set('https://7', { ok: true, startMs: 900 } as never);
        const v = sourcesView(list, null, { addonId: 'a', url: 'https://7' } as never, c);
        expect(v.lastPlayed?.stream.url).toBe('https://7');
        expect(v.rows.map(r => `${r.quality}:${r.pick?.stream.url ?? 'none'}`)).toEqual(['1080p:https://1', '720p:https://3', 'SD:https://7']);
    });

    it('back from the player: the copy just played stays in its row while the page is open', () => {
        const other = src('https://8', '1080p', 'Film.1080p.WEB-DL 💾 2 GB');
        const list = [done('a', [best.stream, other.stream, small.stream].map(st => ({ ...st })))];
        const c = tried({ 'https://1': 900 });
        const held = new Map<string, string>();
        const row = (last?: string, h = held) => sourcesView(list, null, last ? { addonId: 'a', url: last } as never : undefined, c, h).rows[0];
        expect(row()?.pick?.stream.url).toBe('https://1');
        // Played: now Last played; 1080p's other copy is still untried, yet the row keeps it.
        expect(row('https://1')?.pick?.stream.url).toBe('https://1');
        // The other copy passes later: the row still keeps it.
        c.checked.set('https://8', { ok: true, startMs: 900 } as never);
        expect(row('https://1')?.pick?.stream.url).toBe('https://1');
        // A new visit (nothing held): the row shows the other tested copy.
        expect(row('https://1', new Map())?.pick?.stream.url).toBe('https://8');
    });

    it('fixed rows per device: each waits while a copy is untried, then its pick or "No working source found"', () => {
        const rows = (c: Record<string, number | undefined>, more = {}) =>
            sourcesView(answers, null, undefined, { ...tried(c), ...more }).rows.map(r => `${r.quality}:${r.pick?.stream.url ?? (r.open ? '…' : 'none')}`);
        expect(rows({})).toEqual(['1080p:…', '720p:…', 'SD:…']);
        expect(rows({ 'https://1': 900 })).toEqual(['1080p:https://1', '720p:…', 'SD:…']);
        // 720p's only copy tried and slow to start: nothing quicker at 720p, so it is 720p's pick (a slow line).
        expect(rows({ 'https://1': 900, 'https://3': 12000 })).toEqual(['1080p:https://1', '720p:https://3', 'SD:…']);
        // SD's only copy dead: its row stays, with nothing in it.
        const dead = { ...tried({ 'https://1': 900, 'https://3': 900 }) };
        dead.checked.set('https://4', { ok: false } as never);
        expect(sourcesView(answers, null, undefined, dead).rows.map(r => `${r.quality}:${r.pick?.stream.url ?? (r.open ? '…' : 'none')}`))
            .toEqual(['1080p:https://1', '720p:https://3', 'SD:none']);
        // A 4K TV: 4K, 1080p, 720p; no 4K copy listed, so 4K says none and Play plays 1080p.
        expect(rows({ 'https://1': 900, 'https://3': 900 }, { rows: UHD_TV_ROWS })).toEqual(['4K:none', '1080p:https://1', '720p:https://3']);
        expect(bestSource(answers, { ...tried({ 'https://1': 900, 'https://3': 900 }), rows: UHD_TV_ROWS })?.stream.url).toBe('https://1');
    });

    it('quality first: a 1080p that starts in 4 s is recommended before an SD that starts in half a second', () => {
        const v = sourcesView(answers, null, undefined, tried({ 'https://1': 4000, 'https://4': 500 }));
        expect(v.recommended.map(s => s.stream.url)).toEqual(['https://1', 'https://4']);
    });

    it('slow to start: recommended only when no copy at its quality is quick (a slow line); untried: never', () => {
        // 1080p: one slow, one with no video in time; nothing quick, so the slow one (owner, 2026-12-07).
        const slow = sourcesView(answers, null, undefined, tried({ 'https://1': 12000, 'https://2': undefined, 'https://4': 400 }));
        expect(slow.recommended.map(s => s.stream.url)).toEqual(['https://1', 'https://4']);
        // A quick copy at the same quality wins over the slow one.
        const quick = sourcesView(answers, null, undefined, tried({ 'https://1': 12000, 'https://2': 900, 'https://4': 400 }));
        expect(quick.recommended.map(s => s.stream.url)).toEqual(['https://2', 'https://4']);
        expect(sourcesView(answers, null).recommended).toEqual([]);
    });

    it('fits at the usual speed itself (100%): a 6.2 GB film over 2 h fits 0.9 MB/s, not 0.8 MB/s', () => {
        const checked = new Map<string, object>([['https://2', { ok: true, startMs: 800 }], ['https://1', { ok: true, startMs: 900 }]]);
        const at = (speedBps: number) => sourcesView(answers, null, undefined, { runtimeMin: 120, speedBps, checked }).recommended[0].stream.url;
        expect(at(0.9e6)).toBe('https://2');
        expect(at(0.8e6)).toBe('https://1');
    });

    it('a link past its own expiry is never recommended, nor tested (no request needed to know)', () => {
        const past = '20261201T000000Z';
        const r2 = (u: string) => `${u}?X-Amz-Date=${past}&X-Amz-Expires=18000&X-Amz-Signature=x`;
        const expired = src(r2('https://r2/a'), '1080p', 'Film.1080p.WEB-DL 💾 1.4 GB');
        const list = [done('a', [expired.stream, small.stream].map(st => ({ ...st })))];
        const checked = new Map<string, object>([[expired.stream.url!, { ok: true, startMs: 800 }], ['https://3', { ok: true, startMs: 800 }]]);
        expect(sourcesView(list, null, undefined, { checked }).recommended.map(s => s.stream.url)).toEqual(['https://3']);
        expect(linksToCheck(list, {}).map(l => l.url)).toEqual(['https://3']);
        // Last time's link expired: neither Play nor a resume plays it.
        const last = { addonId: 'a', url: expired.stream.url! };
        expect(bestSource(list, { checked }, last)?.stream.url).toBe('https://3');
        expect(autoPick(list, last, true, { checked })?.stream.url).not.toBe(expired.stream.url);
    });

    it('the full list keeps its order whatever the link results say; rows change in place (dim, size, quality)', () => {
        const urls = (v: ReturnType<typeof sourcesView>) => v.list.map(s => s.stream.url);
        const base = urls(sourcesView(answers, null, undefined, tried({})));
        const checked = new Map<string, object>([['https://1', { ok: false }], ['https://2', { ok: true, startMs: 900, bytes: 9e9 }], ['https://3', { ok: true, startMs: 900, quality: '1080p' }], ['https://4', { ok: true, noIndex: true }]]);
        const after = sourcesView(answers, null, undefined, { checked });
        expect(urls(after)).toEqual(base);
        expect(after.dim.get('https://1')).toBe('Source unavailable');
        expect(after.list.find(s => s.stream.url === 'https://3')?.quality).toBe('1080p');
    });

    it('a Recommended row keeps its pick while later tests at other copies arrive', () => {
        const held = new Map<string, string>();
        const row = (t: Record<string, number>) => sourcesView(answers, null, undefined, tried(t), held).rows[0];
        expect(row({ 'https://1': 900 }).pick?.stream.url).toBe('https://1');
        expect(row({ 'https://1': 900, 'https://2': 900 }).pick?.stream.url).toBe('https://1');
    });

    it('a shown pick holds while it stays good: a later test at its quality does not replace it', () => {
        const held = new Map<string, string>();
        // At 1080p https://2 (Blu-ray) ranks above https://1 (WEB-DL); only https://1 is tested first.
        const first = sourcesView(answers, null, undefined, tried({ 'https://1': 900 }), held);
        expect(first.recommended[0].stream.url).toBe('https://1');
        // https://2 is now tested too: the row keeps https://1.
        const later = sourcesView(answers, null, undefined, tried({ 'https://1': 900, 'https://2': 900 }), held);
        expect(later.recommended[0].stream.url).toBe('https://1');
        // Without the held picks, https://2 would show: the hold is what keeps it still.
        expect(sourcesView(answers, null, undefined, tried({ 'https://1': 900, 'https://2': 900 })).recommended[0].stream.url).toBe('https://2');
        // It fails: the next copy takes its place.
        const failed = sourcesView(answers, null, undefined, { checked: new Map<string, object>([['https://1', { ok: false, refused: true }], ['https://2', { ok: true, startMs: 900 }]]) }, held);
        expect(failed.recommended[0].stream.url).toBe('https://2');
    });

    it("a held pick the connection can't carry gives way to one it can", () => {
        const held = new Map<string, string>();
        const checked = new Map<string, object>([['https://2', { ok: true, startMs: 900 }], ['https://1', { ok: true, startMs: 900 }]]);
        const at = (speedBps: number) => sourcesView(answers, null, undefined, { runtimeMin: 120, speedBps, checked }, held).recommended[0].stream.url;
        // https://2 (6.2 GB) fits at 0.9 MB/s and is shown; the usual speed drops to 0.8: https://1 fits.
        expect(at(0.9e6)).toBe('https://2');
        expect(at(0.8e6)).toBe('https://1');
    });

    it('flipping Data saver re-picks: the smallest good copy, not the one held', () => {
        const held = new Map<string, string>();
        const checked = new Map<string, object>([['https://2', { ok: true, startMs: 900 }], ['https://1', { ok: true, startMs: 900 }]]);
        const at = (saveData: boolean) => sourcesView(answers, null, undefined, { runtimeMin: 120, speedBps: 2e6, checked, saveData }, held).recommended[0].stream.url;
        expect(at(false)).toBe('https://2');
        expect(at(true)).toBe('https://1');
        expect(at(false)).toBe('https://2');
    });

    it('Data saver: a smaller copy tested later replaces the held one', () => {
        const held = new Map<string, string>();
        const at = (urls: string[]) => sourcesView(answers, null, undefined,
            { runtimeMin: 120, speedBps: 2e6, saveData: true, checked: new Map<string, object>(urls.map(u => [u, { ok: true, startMs: 900 }])) }, held).recommended[0].stream.url;
        expect(at(['https://2'])).toBe('https://2');
        expect(at(['https://2', 'https://1'])).toBe('https://1');
    });

    it("Play plays what the list shows first: last time's link while it can play, else Recommended's first row", () => {
        const held = new Map<string, string>();
        const ctx = tried({ 'https://2': 900, 'https://3': 900 });
        expect(bestSource(answers, ctx, undefined, held)?.stream.url).toBe(sourcesView(answers, null, undefined, ctx, held).recommended[0].stream.url);
        expect(bestSource(answers, ctx, { addonId: 'a', url: 'https://3' })?.stream.url).toBe('https://3');
        const dead = { checked: new Map<string, object>([['https://3', { ok: false }], ['https://2', { ok: true, startMs: 900 }]]) };
        expect(bestSource(answers, dead, { addonId: 'a', url: 'https://3' })?.stream.url).toBe('https://2');
    });

    it("names nothing while last time's addon is still answering: Resume may play its copy", () => {
        const withLast = [...answers, loading('z')];
        expect(bestSource(withLast, {}, { addonId: 'z', url: 'https://z/1' })).toBeNull();
        expect(bestSource(withLast, {}, { addonId: 'a', url: 'https://3' })?.stream.url).toBe('https://3');
    });

    it('one copy of a file: the same size and quality on another server is not recommended twice', () => {
        const twin = src('https://7', '1080p', 'Film.1080p.WEB-DL 💾 1.41 GB', 'b');
        const v = sourcesView([...answers, done('b', [twin.stream])], null, undefined, tried({ 'https://1': 900, 'https://7': 500, 'https://3': 700 }));
        // The SDR copy ranks first here (no HDR screen); either way the file is offered once.
        expect(v.recommended.map(s => s.stream.url)).toEqual(['https://7', 'https://3']);
    });

    it('features: picture, sound, then copy and format; under Play: quality, picture, sound, addon, size', () => {
        expect(features(best)).toBe('HDR · 5.1 · WEB-DL');
        expect(features(big)).toBe('Dolby Atmos · Blu-ray');
        expect(features(src('https://6', '1080p', 'Just a name'))).toBe('Just a name');
        expect(playLine(best)).toBe('1080p · HDR · 5.1 · A · 1.4 GB');
    });
});

describe('Continue watching (8.4)', () => {
    it('one card per title, newest first; finished films drop out; titles only saved have their own list', () => {
        const filmCtx = (id: string) => ctx(id, { type: 'movie', metaId: id });
        const all = [
            entry('tt1:1:1', 1200, 1200, 1),
            entry('tt1:1:2', 300, 1200, 5),
            entry('tt7', 600, 600, 4, { videoPath: historyKey('movie', 'tt7'), addon: filmCtx('tt7') }),
            entry('tt8', 0, 0, 3, { videoPath: historyKey('movie', 'tt8'), addon: filmCtx('tt8'), saved: true, viewCount: 0 }),
            { ...entry('x', 10, 100, 9), videoPath: '/storage/a.mkv', addon: undefined },
            // Started and saved: in both.
            entry('tt9', 60, 600, 2, { videoPath: historyKey('movie', 'tt9'), addon: filmCtx('tt9'), saved: true }),
            // A show saved after an episode was started doesn't hide that episode.
            entry('tt1', 0, 0, 8, { videoPath: historyKey('series', 'tt1'), addon: ctx('tt1', { metaId: 'tt1' }), saved: true, viewCount: 0 }),
        ];
        expect(continueWatching(all).map(e => e.addon!.videoId)).toEqual(['tt1:1:2', 'tt9']);
        expect(savedTitles(all).map(e => e.addon!.videoId)).toEqual(['tt1', 'tt8', 'tt9']);
    });

    it('live channels stay out (Recents keeps them); opening one plays live, with no position kept', () => {
        const ch = ctx('ch1', { type: 'tv', metaId: 'ch1' });
        const watched = entry('ch1', 0, 0, 9, { videoPath: historyKey('tv', 'ch1'), addon: ch });
        expect(continueWatching([watched])).toEqual([]);
        expect(titleRoute({ ...watched, addon: ch }, 42)).toMatchObject({
            type: 'tv', id: 'ch1', preview: { posterShape: 'square' }, sheet: { videoId: 'ch1', auto: true, at: 42 },
        });
    });
});

describe("a film's page (S5 with its sources inline)", () => {
    it('Play uses the first source in ranking order the device can play before any test, else the first when every one is ruled out, once any answered', () => {
        const answers = [done('a', [stream('https://a/1', { name: '720p' }), stream('https://a/2', { name: '1080p' })]), loading('b')];
        expect(bestSource(answers)?.stream.url).toBe('https://a/2');
        // Tested and working: the best of those.
        expect(bestSource(answers, { checked: new Map([['https://a/2', { ok: true, startMs: 500 }]]) })?.stream.url).toBe('https://a/2');
        expect(bestSource(answers, { deviceProblem: s => (s.quality === '1080p' ? 'Too heavy' : undefined) })?.stream.url).toBe('https://a/1');
        expect(bestSource(answers, { deviceProblem: () => 'Too heavy' })?.stream.url).toBe('https://a/1');
        expect(bestSource([loading('a')])).toBeNull();
    });

    it('lists director and cast from the links, each name once', () => {
        const links = [
            { name: 'Matt Reeves', category: 'director', url: 'x' },
            ...['A', 'B', 'A', 'C', 'D', 'E', 'F', 'G'].map(name => ({ name, category: 'actor', url: 'x' })),
            { name: 'tt1877830', category: 'imdb', url: 'x' },
        ];
        expect(credits({ ...film, links })).toEqual({ director: 'Matt Reeves', cast: 'A, B, C, D, E, F' });
        expect(credits(film)).toEqual({ director: undefined, cast: undefined });
    });
});

describe('a refused link asks its addon again', () => {
    const was = { addonId: 'a', type: 'movie', metaId: 'tt1', videoId: 'tt1', title: 'F', filename: 'F.mkv', bingeGroup: 'g' };
    it('finds the same file, same server first, never the refused link', () => {
        const fresh = [
            { url: 'https://r2.x/new', filename: 'F.mkv' },
            { url: 'https://pd.x/old', filename: 'F.mkv' },
            { url: 'https://pd.x/new', filename: 'F.mkv' },
            { url: 'https://pd.x/other', filename: 'G.mkv' },
        ] as any;
        expect(sameFile(fresh, was, 'https://pd.x/old')?.url).toBe('https://pd.x/new');
        expect(sameFile([fresh[1]], was, 'https://pd.x/old')).toBeUndefined();
        expect(sameFile([{ url: 'https://r2.x/n', bingeGroup: 'g' }] as any, { ...was, filename: undefined }, 'https://pd.x/old')?.url).toBe('https://r2.x/n');
    });
    it('keeps the try count and backups on the fresh link', () => {
        const p = { videoPath: 'https://pd.x/old', addon: { ...was, tries: { n: 2, of: 3 }, fallback: [] } } as any;
        const next = refreshedParams(p, { url: 'https://pd.x/new' } as any);
        expect(next.videoPath).toBe('https://pd.x/new');
        expect(next.addon?.tries).toEqual({ n: 2, of: 3 });
        expect(next.addon?.url).toBe('https://pd.x/new');
    });
});

describe('sources played before', () => {
    const film: Meta = { id: 'tt9', type: 'movie', name: 'Film', posterShape: 'poster', genres: [], links: [], videos: [] };
    const src = (url: string, filename?: string, addonId = 'a') => describeSource(addonId, addonId.toUpperCase(), { url, name: '1080p', filename, subtitles: [] } as unknown as Stream);
    const key = historyKey('movie', 'tt9');
    const play = (s: Source) => {
        const { addon } = playerParams(film, undefined, s);
        useVideoHistoryStore.getState().incrementViewCount(key, 'Film', undefined, undefined, { addon: storedContext(addon!), played: [playedKey(addon!)] });
    };
    const entry = () => useVideoHistoryStore.getState().history.get(key);
    beforeEach(() => useVideoHistoryStore.getState().clearAllHistory());

    it('are known again by their file when the links are new', () => {
        play(src('https://h/1?t=old', 'one.mkv'));
        play(src('https://h/2?t=old', 'two.mkv'));
        const one = src('https://h/1?t=new', 'one.mkv');
        const two = src('https://h/2?t=new', 'two.mkv');
        expect(playedBefore(two, two, entry())).toBe('last');
        expect(playedBefore(one, two, entry())).toBe('before');
        expect(playedBefore(src('https://h/3', 'three.mkv'), two, entry())).toBeUndefined();
        // Another server's or addon's copy of the same file is another source.
        expect(playedBefore(src('https://other/1', 'one.mkv'), two, entry())).toBeUndefined();
        expect(playedBefore(src('https://h/1', 'one.mkv', 'b'), two, entry())).toBeUndefined();
        play(one);
        expect(entry()?.played).toHaveLength(2);
        expect(playedBefore(one, one, entry())).toBe('last');
        expect(JSON.stringify(entry()?.played)).not.toContain('one');
    });

    it("another episode's source isn't one this episode played, nor is a saved title's", () => {
        const s = src('https://h/1', 'one.mkv');
        expect(playedBefore(s, s, undefined)).toBeUndefined();
        useVideoHistoryStore.getState().setSaved(key, 'Film', playerParams(film, undefined, s).addon, true);
        expect(playedBefore(s, s, entry())).toBeUndefined();
    });
});

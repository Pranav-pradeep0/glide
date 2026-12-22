import { beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';

// The engine against scripts/mock-addon.js (no socket: fetch is routed to its `handle`).
const mockSaved = new Map<string, string>();
jest.mock('react-native-mmkv', () => ({
    createMMKV: () => ({
        set: (k: string, v: string) => mockSaved.set(k, v),
        getString: (k: string) => mockSaved.get(k),
        remove: (k: string) => mockSaved.delete(k),
    }),
}));

// SubtitleParser's renderer half needs reanimated; parsing does not.
jest.mock('react-native-reanimated', () => ({ __esModule: true, default: { Text: 'Text' } }));

const { handle } = require('../../scripts/mock-addon.js');
const { NativeModules } = require('react-native');
NativeModules.GlideSecrets = {
    encrypt: async (plain: string) => `sealed:${Buffer.from(plain).toString('base64')}`,
    decrypt: async (sealed: string) => {
        if (!sealed.startsWith('sealed:')) { throw new Error('bad key'); }
        return Buffer.from(sealed.slice(7), 'base64').toString();
    },
};

const { AddonService, allAnswers, clearAddonCache } = require('../../src/services/addons/AddonService');
const { TIMEOUTS, USER_AGENT } = require('../../src/services/addons/http');
const { activeAddons, useAddonStore } = require('../../src/store/addonStore');
const { buildSources } = require('../../src/services/addons/streams');
const { localVideoId, subtitleEntries } = require('../../src/services/addons/subtitles');
const { SubtitleParser } = require('../../src/utils/SubtitleParser');

const HOST = 'mock.lan:7000';
const link = (variant: string) => `http://${HOST}/${variant}/manifest.json`;
const requests: { path: string; headers: Record<string, string> }[] = [];
const STALL = 1000; // the mock's 25 s, scaled down

const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

beforeAll(() => {
    (global as any).fetch = (url: string, init: RequestInit = {}) => new Promise((resolve, reject) => {
        const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
        const path = url.replace(/^https?:\/\/[^/]+/, '');
        requests.push({ path, headers });
        const a = handle('GET', path, { ...headers, host: HOST });
        const answer = () => resolve(new Response(a.status === 302 ? null : a.body, { status: a.status, headers: a.headers }));
        const timer = a.delayMs ? setTimeout(answer, STALL) : (answer(), undefined);
        init.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(init.signal!.reason); });
    });
});

const store = () => useAddonStore.getState();
async function add(variant: string) {
    const p = await AddonService.preview(link(variant));
    await AddonService.install(p);
    return p;
}

beforeEach(() => {
    requests.length = 0;
    clearAddonCache();
    for (const a of store().addons) { store().remove(a.id); }
    store().setAllowAdult(false);
});

describe('adding addons (5.1)', () => {
    it('links already open: asking again changes nothing, so no screen redraws', async () => {
        await add('films');
        const { urls } = store();
        await store().unlock();
        expect(store().urls).toBe(urls);
        useAddonStore.setState({ urls: {} });
        await store().unlock();
        expect(store().urls).toEqual(urls);
    });

    it('previews a full addon and installs it; the link is stored sealed only', async () => {
        const p = await AddonService.preview(`  http://${HOST}/films  `);
        expect(p).toMatchObject({ status: 'ok', host: HOST, url: link('films') });
        expect(p.manifest.logo).toBe(`http://${HOST}/logo.png`);
        await AddonService.install(p);
        expect(store().addons.map((a: any) => a.host)).toEqual([HOST]);
        expect([...mockSaved.values()].join()).not.toContain(link('films'));
        expect(requests[0].headers['user-agent']).toBe(USER_AGENT);
        expect(USER_AGENT).toMatch(/^Glide\/\S+ \(Android\)$/);
        expect(requests[0].headers.accept).toBe('application/json');
    });

    it('already added, replace on a new link, needs setup, not a manifest, unreachable, legacy', async () => {
        await add('films');
        expect((await AddonService.preview(link('films'))).status).toBe('already');
        expect((await AddonService.preview(`http://${HOST}/films/`)).status).toBe('already');
        // Same addon id behind another link (another config): offer Replace.
        const other = await AddonService.preview(`http://${HOST.toUpperCase()}/films/manifest.json`);
        expect(other.status).toBe('replace');
        expect((await AddonService.preview(link('setup'))).status).toBe('needsSetup');
        expect((await AddonService.preview(link('pwa'))).status).toBe('notManifest');
        expect((await AddonService.preview(`http://${HOST}/nope/manifest.json`)).status).toBe('unreachable');
        expect((await AddonService.preview('https://x.example/stremio/v1')).status).toBe('legacy');
        expect((await AddonService.preview('hello')).status).toBe('invalid');
    });

    it('a 4xx is not retried; a 5xx is retried once', async () => {
        await AddonService.preview(`http://${HOST}/nope/manifest.json`);
        expect(requests).toHaveLength(1);
        requests.length = 0;
        await add('fail');
        requests.length = 0;
        const rows = await AddonService.rows();
        await expect(AddonService.page(rows[0])).rejects.toMatchObject({ kind: 'http', status: 500 });
        expect(requests).toHaveLength(2);
        expect(warn).toHaveBeenLastCalledWith(`[Addons] ${HOST}/…/catalog/movie/broken.json addon http 500`);
    });

    it('adult: blocked while the switch is off; hidden, kept and back when switched', async () => {
        expect((await AddonService.preview(link('adult'))).status).toBe('adultBlocked');
        store().setAllowAdult(true);
        await add('adult');
        expect((await AddonService.rows()).map((r: any) => r.key)).toEqual(['movie/adult']);
        store().setAllowAdult(false);
        expect(await AddonService.rows()).toEqual([]);
        expect(store().addons).toHaveLength(1);
        store().setAllowAdult(true);
        expect(await AddonService.rows()).toHaveLength(1);
    });

    it('a link that cannot be opened (restored on another phone) stays off', async () => {
        await add('films');
        useAddonStore.setState({ urls: {}, addons: store().addons.map((a: any) => ({ ...a, sealedUrl: 'other-phone' })) });
        expect(await AddonService.rows()).toEqual([]);
        expect(store().broken).toEqual(['glide.mock.films']);
    });

    it('order, switches and hidden rows', async () => {
        await add('films');
        await add('fail');
        store().move('glide.mock.fail', 0);
        expect((await AddonService.rows()).map((r: any) => r.addonId)[0]).toBe('glide.mock.fail');
        store().setEnabled('glide.mock.fail', false);
        store().setRowHidden('glide.mock.films', 'series/shows', true);
        expect((await AddonService.rows()).map((r: any) => r.key)).toEqual(['movie/blender']);
        expect(activeAddons()).toHaveLength(1);
    });
});

describe('rows, search, titles, sources, subtitles', () => {
    beforeEach(async () => { await add('films'); });

    it('pages a row until it ends; genre filters', async () => {
        const [row] = await AddonService.rows();
        const pager = AddonService.pager(row);
        const pages: string[][] = [];
        for (let p = await pager.next(); p; p = await pager.next()) { pages.push(p.map((m: any) => m.id)); }
        expect(pages).toEqual([['gm:bbb', 'gm:sintel'], ['gm:ed', 'gm:tos']]);
        expect(requests.map(r => r.path).filter(p => p.includes('/catalog/'))).toEqual([
            '/films/catalog/movie/blender.json',
            '/films/catalog/movie/blender/skip=2.json',
            '/films/catalog/movie/blender/skip=4.json',
        ]);
        const live = AddonService.pager(row, 'Live action');
        expect((await live.next())!.map((m: any) => m.id)).toEqual(['gm:tos']);
    });

    it('a row without skip support is one page', async () => {
        const rows = await AddonService.rows();
        const pager = AddonService.pager(rows.find((r: any) => r.key === 'series/shows'));
        expect(await pager.next()).toHaveLength(1);
        expect(await pager.next()).toBeNull();
    });

    it('Discover: a failing or HTML row rejects its page (Retry); See all pages end on an empty page', async () => {
        await add('fail');
        await add('html');
        const rows = await AddonService.rows();
        expect(rows.map((r: any) => `${r.addonName}: ${r.catalog.name}`)).toEqual([
            'Mock films: Open movies', 'Mock films: Open series', 'Mock failing: Broken row', 'Mock HTML: Challenge row',
        ]);
        await expect(AddonService.page(rows[2])).rejects.toThrow();
        await expect(AddonService.page(rows[3])).rejects.toThrow();
        // A genre with one page: the next ask is empty, then the pager stays ended without asking.
        const pager = AddonService.pager(rows[0], 'Live action');
        expect(await pager.next()).toHaveLength(1);
        expect(await pager.next()).toBeNull();
        const asked = requests.length;
        expect(await pager.next()).toBeNull();
        expect(requests).toHaveLength(asked);
    });

    it('search asks each searchable catalogue, search-only ones included', async () => {
        const got: [string, string[]][] = [];
        await AddonService.search('steel', (r: any) => got.push([r.row.key, r.items.map((m: any) => m.name)]));
        expect(got.sort()).toEqual([['movie/blender', ['Tears of Steel']], ['movie/find', ['Tears of Steel']]]);
    });

    it('title page: episodes with unencoded ids; caching; not found', async () => {
        const { meta, addonId } = (await AddonService.meta('series', 'gm:show'))!;
        expect(addonId).toBe('glide.mock.films');
        expect(meta.videos.map((v: any) => v.id)).toEqual(['gm:show:0:1', 'gm:show:1:1', 'gm:show:1:2', 'gm:show:2:1']);
        await AddonService.meta('series', 'gm:show');
        expect(requests.filter(r => r.path.includes('/meta/'))).toHaveLength(1);
        expect(await AddonService.meta('movie', 'gm:nothing')).toBeNull();
        expect(await AddonService.meta('movie', 'tt1')).toBeNull(); // nobody handles tt
    });

    it('sources: playable only, with headers; slow, failing and HTML addons fail alone', async () => {
        await add('slow');
        await add('fail');
        await add('html');
        TIMEOUTS.stream = STALL / 4;
        const answers: any[] = [];
        await AddonService.streams('series', 'gm:show:1:1', {}, (r: any) => answers.push(r));
        TIMEOUTS.stream = 20_000;
        const byId = Object.fromEntries(answers.map(a => [a.addonId, a]));
        expect(byId['glide.mock.slow'].error).toBe(true);
        expect(byId['glide.mock.fail'].error).toBe(true);
        expect(byId['glide.mock.html'].error).toBe(true);
        const { play, external } = buildSources([byId['glide.mock.films']]);
        expect(play.map((s: any) => s.quality)).toEqual(['1080p', '720p', 'SD', '4K']);
        expect(play[0]).toMatchObject({ size: '1.2 GB', tags: ['HEVC', '5.1'] });
        expect(play[2].stream.headers).toEqual({ 'X-Glide-Mock': 'yes', Referer: `http://${HOST}/` });
        expect(external).toHaveLength(1);
        expect(requests.some(r => r.path === '/films/stream/series/gm:show:1:1.json')).toBe(true);
        // Streams are never cached.
        await AddonService.streams('series', 'gm:show:1:1', {}, () => {});
        expect(requests.filter(r => r.path === '/films/stream/series/gm:show:1:1.json')).toHaveLength(2);
    });

    it('a video that carries its own sources asks no addon', async () => {
        const video = { id: 'v', title: 'V', streams: [{ kind: 'url', url: 'https://x/v.mp4', subtitles: [] }] };
        const answers: any[] = [];
        await AddonService.streams('movie', 'v', { video, metaAddonId: 'glide.mock.films' }, (r: any) => answers.push(r));
        expect(answers).toEqual([{ addonId: 'glide.mock.films', addonName: 'Mock films', streams: video.streams }]);
        expect(requests.some(r => r.path.includes('/stream/'))).toBe(false);
    });

    it('subtitles with file details; the mock serves cp1251 and ASS files', async () => {
        await add('subs');
        const subs = await AddonService.subtitles('movie', 'gm:bbb', { filename: 'Big Buck Bunny.mp4', videoSize: 1000 });
        expect(subs.map((s: any) => [s.lang, s.addonName])).toEqual([['eng', 'Mock subtitles'], ['rus', 'Mock subtitles'], ['eng', 'Mock subtitles']]);
        expect(requests.at(-1)!.path).toBe('/subs/subtitles/movie/gm:bbb/videoSize=1000&filename=Big%20Buck%20Bunny.mp4.json');
        const ru = handle('GET', '/subs/file/ru-cp1251.srt', {}).body as Buffer;
        expect(ru.includes(Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]))).toBe(true); // "Привет"
    });

    it("the player's Addons list for a film from the phone: tt id, SDH tag, cp1251 and ASS read", async () => {
        await add('subs');
        const target = localVideoId('tt1254207', 'Big.Buck.Bunny.2008.1080p.mkv')!;
        const entries = subtitleEntries(await AddonService.subtitles(target.type, target.id, { filename: 'Big.Buck.Bunny.2008.1080p.mkv', videoSize: 5 }));
        expect(requests.at(-1)!.path).toBe('/subs/subtitles/movie/tt1254207/videoSize=5&filename=Big.Buck.Bunny.2008.1080p.mkv.json');
        expect(entries.map((e: any) => [e.title, e.addonName, e.sdh, e.codePage])).toEqual([
            ['English', 'Mock subtitles', false, undefined],
            ['Russian', 'Mock subtitles', false, 'windows-1251'],
            ['English SDH (ASS)', 'Mock subtitles', true, undefined],
        ]);
        // What SubtitleText.kt does with the bytes: not valid UTF-8, so the entry's code page.
        const bytes = (path: string) => handle('GET', path, {}).body as Buffer;
        expect(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes('/subs/file/ru-cp1251.srt'))).toThrow();
        const ruText = new TextDecoder(entries[1].codePage).decode(bytes('/subs/file/ru-cp1251.srt'));
        expect(SubtitleParser.parse(ruText).map((c: any) => c.text)).toEqual(['Привет от тестового дополнения.']);
        expect(SubtitleParser.parse(String(bytes('/subs/file/en.ass'))).map((c: any) => c.text)).toEqual(['<i>Hello in ASS.</i>']); // italics kept
    });

    it('asks for the episode a file name gives', async () => {
        await add('subs');
        const target = localVideoId('tt0108778', 'Friends.S01E02.mkv')!;
        await AddonService.subtitles(target.type, target.id, { filename: 'Friends.S01E02.mkv' });
        expect(requests.at(-1)!.path).toBe('/subs/subtitles/series/tt0108778:1:2/filename=Friends.S01E02.mkv.json');
    });
});

describe('mock sources behave as the plan says', () => {
    it('redirect, header-guarded, placeholder', () => {
        expect(handle('GET', '/films/go/gm:bbb', {})).toMatchObject({ status: 302 });
        expect(handle('GET', '/films/guarded/gm:bbb', {}).status).toBe(403);
        expect(handle('GET', '/films/guarded/gm:bbb', { 'x-glide-mock': 'yes' }).status).toBe(302);
        expect(handle('GET', '/films/resolve/gm:bbb', { host: 'h' }).headers.Location).toMatch(/\/videos\/downloading_v3\.mp4$/);
    });
});

describe('Settings › Addons (Session 3)', () => {
    const { moveAmong, shownAddons } = require('../../src/store/addonStore');
    const { offersLine } = require('../../src/services/addons/route');
    const { linkHandoff } = require('../../src/services/addons/handoff');
    const ids = () => store().addons.map((a: any) => a.id);

    it('adult switch off hides adult addons from the list and from use, kept and unchanged; on brings them back', async () => {
        store().setAllowAdult(true);
        await add('films');
        await add('adult');
        store().setAllowAdult(false);
        expect(shownAddons(store()).map((a: any) => a.id)).toEqual(['glide.mock.films']);
        expect(activeAddons().map((a: any) => a.id)).toEqual(['glide.mock.films']);
        expect(store().addons.find((a: any) => a.id === 'glide.mock.adult').enabled).toBe(true);
        store().setAllowAdult(true);
        expect(activeAddons().map((a: any) => a.id)).toEqual(['glide.mock.films', 'glide.mock.adult']);
    });

    it('reorder counts only shown addons; a hidden one keeps its place among the rest', async () => {
        store().setAllowAdult(true);
        await add('films');
        await add('adult');
        await add('fail');
        store().setAllowAdult(false);
        store().move('glide.mock.fail', 0);
        expect(ids()).toEqual(['glide.mock.fail', 'glide.mock.films', 'glide.mock.adult']);
        // Lands right after the shown addon it passed; the hidden one stays behind films.
        store().move('glide.mock.fail', 1);
        expect(ids()).toEqual(['glide.mock.films', 'glide.mock.fail', 'glide.mock.adult']);
        store().move('glide.mock.fail', 9); // past the end: already last of the shown ones
        expect(ids()).toEqual(['glide.mock.films', 'glide.mock.fail', 'glide.mock.adult']);
    });

    it('moveAmong: up, down, ends, unknown id', () => {
        const list = ['a', 'h', 'b', 'c'].map(id => ({ id }));
        const shown = list.filter(x => x.id !== 'h');
        const order = (l: { id: string }[]) => l.map(x => x.id).join('');
        expect(order(moveAmong(list, shown, 'c', 0))).toBe('cahb');
        expect(order(moveAmong(list, shown, 'a', 1))).toBe('hbac');
        expect(order(moveAmong(list, shown, 'a', 2))).toBe('hbca');
        expect(moveAmong(list, shown, 'b', 1)).toBe(list);
        expect(moveAmong(list, shown, 'zz', 0)).toBe(list);
    });

    it('replace: new link, same place, row choices kept', async () => {
        await add('films');
        await add('fail');
        store().setRowHidden('glide.mock.films', 'series/shows', true);
        const other = `http://${HOST.toUpperCase()}/films/manifest.json`;
        const p = await AddonService.preview(other);
        expect(p.status).toBe('replace');
        await AddonService.install(p);
        expect(ids()).toEqual(['glide.mock.films', 'glide.mock.fail']);
        expect(store().addons[0].hiddenRows).toEqual(['series/shows']);
        expect(store().urls['glide.mock.films']).toBe(other);
        expect((await AddonService.preview(other)).status).toBe('already');
    });

    it('re-adding a link that could not be opened turns it back on', async () => {
        await add('films');
        store().setEnabled('glide.mock.films', false);
        useAddonStore.setState({ urls: {}, addons: store().addons.map((a: any) => ({ ...a, sealedUrl: 'other-phone' })) });
        await store().unlock();
        expect(store().broken).toEqual(['glide.mock.films']);
        await add('films');
        expect(store().broken).toEqual([]);
        expect(activeAddons()).toHaveLength(1);
    });

    it('the "what it adds" line, in plain words', async () => {
        const words = async (v: string) => offersLine((await AddonService.preview(link(v))).manifest);
        expect(await words('films')).toBe('Rows · Search · Sources · Movies, Series');
        expect(await words('subs')).toBe('Subtitles · Movies, Series');
        expect(await words('slow')).toBe('Sources · Movies, Series');
        store().setAllowAdult(true);
        expect(await words('adult')).toBe('Rows · Movies, Series');
    });

    it('shared link handoff: held until the Add sheet can open, newest wins, delivered once', () => {
        let ready = false;
        const opened: string[] = [];
        const h = linkHandoff((l: string) => ready && !!opened.push(l));
        h.offer('https://a.example/manifest.json');
        h.offer('https://b.example/manifest.json');
        h.flush();
        expect(opened).toEqual([]);
        ready = true;
        h.flush();
        h.flush();
        expect(opened).toEqual(['https://b.example/manifest.json']);
        h.offer('https://c.example/manifest.json');
        expect(opened).toEqual(['https://b.example/manifest.json', 'https://c.example/manifest.json']);
    });
});

describe('playing a title from the mock (Session 6)', () => {
    const { nextVideo, playerParams, sourcesView } = require('../../src/services/addons/play');

    it('names who it asks first, then answers in their slots; Retry asks one addon', async () => {
        await add('films');
        await add('fail');
        const started: string[][] = [];
        const answered: string[] = [];
        const meta = (await AddonService.meta('movie', 'gm:bbb')).meta;
        await AddonService.streams('movie', 'gm:bbb', { meta, onStart: (a: { addonId: string }[]) => started.push(a.map(x => x.addonId)) },
            (r: { addonId: string }) => answered.push(r.addonId));
        expect(started).toEqual([['glide.mock.films', 'glide.mock.fail']]);
        expect(answered.sort()).toEqual(['glide.mock.fail', 'glide.mock.films']);
        requests.length = 0;
        await AddonService.streams('movie', 'gm:bbb', { meta, only: 'glide.mock.fail', onStart: (a: { addonId: string }[]) => started.push(a.map(x => x.addonId)) }, () => {});
        expect(started[1]).toEqual(['glide.mock.fail']);
        // Only that addon (asked twice: a 500 is retried once, 5.6).
        expect([...new Set(requests.map(r => r.path))]).toEqual(['/fail/stream/movie/gm:bbb.json']);
    });

    it('a film page acts like a film; its sources list sorts, drops torrents/YouTube, keeps the external one', async () => {
        await add('films');
        const { meta } = await AddonService.meta('movie', 'gm:bbb');
        expect(meta.defaultVideoId).toBe('gm:bbb');
        const results: any[] = [];
        await AddonService.streams('movie', 'gm:bbb', { meta }, (r: any) => results.push(r));
        const v = sourcesView(results.map(r => ({ ...r, state: "done" })), null, { addonId: 'glide.mock.films', bingeGroup: 'mock|720p' });
        expect(v.list.map((s: any) => s.quality).sort()).toEqual(['1080p', '4K', '720p', 'SD']);
        expect(v.external.map((s: any) => s.stream.externalUrl)).toEqual(['https://studio.blender.org/films/']);
        expect(v.lastPlayed?.stream.url).toBe(`http://${HOST}/films/go/gm:bbb`);
        // The headers source plays with its headers.
        const guarded = v.list.find((s: any) => s.stream.headers)!;
        expect(playerParams(meta, undefined, guarded).external.headers).toEqual({ 'X-Glide-Mock': 'yes', Referer: `http://${HOST}/` });
    });

    it('next episode: the show\'s order skipping Specials, then last time\'s bingeGroup', async () => {
        await add('films');
        const { meta, addonId } = await AddonService.meta('series', 'gm:show');
        expect(meta.videos.map((v: any) => v.id)).toContain('gm:show:0:1');
        const next = nextVideo(meta, 'gm:show:1:2');
        expect(next.id).toBe('gm:show:2:1');
        expect(nextVideo(meta, 'gm:show:2:1')).toBeUndefined();
        requests.length = 0;
        const pick = await AddonService.pick(meta, next, { addonId: 'glide.mock.films', bingeGroup: 'mock|720p', quality: '1080p' }, addonId);
        expect(requests.map(r => r.path)).toEqual(['/films/stream/series/gm:show:2:1.json']);
        expect(pick.source.stream.bingeGroup).toBe('mock|720p');
        expect(pick.answers.length).toBeGreaterThan(0);
        // Its backups are known from the moment it is picked, not only once every addon has answered.
        expect(allAnswers(pick.source.stream.url)).toBe(pick.answers);
        // No source like last time's: let the user choose.
        expect(await AddonService.pick(meta, next, { addonId: 'someone.else', bingeGroup: 'x' }, addonId)).toBeNull();
    });
});

describe('live TV channels from the mock (Session 6b, 8.6)', () => {
    const { fallbackParams, filmVideoId, isFilm, nextFeed, playerParams, storedContext } = require('../../src/services/addons/play');
    const { discoverRows } = require('../../src/services/addons/route');
    const { livePlaylist } = require('../../scripts/mock-addon.js');
    const feeds = async (id: string) => {
        const { meta } = await AddonService.meta('tv', id);
        const answers: any[] = [];
        await AddonService.streams('tv', filmVideoId(meta), { meta }, (r: any) => answers.push({ ...r, state: 'done' }));
        return { meta, answers, play: buildSources(answers).play };
    };

    it('lists the channel row as square tiles and skips the programme guide row', async () => {
        await add('live');
        const rows = discoverRows(activeAddons(store()));
        expect(rows.map((r: any) => r.catalog.id)).toEqual(['channels']);
        const items = await AddonService.page(rows[0]);
        expect(items.map((i: any) => i.id)).toEqual(['gm:ch1', 'gm:ch2', 'gm:ch3']);
        expect(items[0].posterShape).toBe('square');
    });

    it('a channel plays by its own id; its guide in `videos` is ignored', async () => {
        await add('live');
        const { meta, play } = await feeds('gm:ch1');
        expect(meta.videos).toHaveLength(1);
        expect(isFilm(meta)).toBe(true);
        expect(filmVideoId(meta)).toBe('gm:ch1');
        expect(play.map((s: any) => s.stream.url)).toEqual([`http://${HOST}/live/hls/ch1.m3u8`, `http://${HOST}/live/dead/ch1.m3u8`]);
        expect(play[0].stream.headers).toEqual({ 'X-Glide-Mock': 'yes', Referer: `http://${HOST}/` });
    });

    it('a failed feed falls back to each other feed once, which are not kept in history', async () => {
        await add('live');
        const { meta, answers, play } = await feeds('gm:ch2');
        // The first feed is dead: its player carries the live one, with its headers.
        const params = playerParams(meta, undefined, play[0], nextFeed(answers, play[0]));
        expect(params.addon.fallback).toMatchObject([{ url: `http://${HOST}/live/hls/ch2.m3u8`, headers: { 'X-Glide-Mock': 'yes' } }]);
        expect(storedContext(params.addon).fallback).toBeUndefined();
        const next = fallbackParams(params, 'error');
        expect(next.videoPath).toBe(`http://${HOST}/live/hls/ch2.m3u8`);
        expect(next.external.headers['X-Glide-Mock']).toBe('yes');
        expect(next.addon.fallback).toBeUndefined();
        expect(fallbackParams(next, 'error')).toBeNull();
        // Several feeds: each is tried once, in order.
        const many = { ...params, addon: { ...params.addon, fallback: [{ url: 'a', addonId: 'x' }, { url: 'b', addonId: 'y' }], tries: undefined } };
        const a = fallbackParams(many, 'error');
        expect([a.videoPath, a.addon.addonId, a.addon.fallback, a.addon.tries]).toEqual(['a', 'x', [{ url: 'b', addonId: 'y' }], { n: 2, of: 3, why: 'error' }]);
        // A backup known not to play now is passed over without using a try.
        const skipped = fallbackParams(many, 'error', (u: string) => u === 'a');
        expect([skipped.videoPath, skipped.addon.fallback, skipped.addon.tries.n]).toEqual(['b', undefined, 2]);
        // A stream's kind travels with it to the next player.
        expect(fallbackParams({ ...many, addon: { ...many.addon, fallback: [{ url: 'h', addonId: 'x', kind: 'hls' }] } }, 'error').addon.kind).toBe('hls');
        const b = fallbackParams(a, 'error');
        expect([b.videoPath, b.addon.fallback]).toEqual(['b', undefined]);
        expect(fallbackParams(b, 'error')).toBeNull();
        // Picking the last feed wraps to the first; a channel with one feed has none.
        expect(nextFeed(answers, play[1]).map((s: any) => s.stream.url)).toEqual([play[0].stream.url]);
        const only = await feeds('gm:ch3');
        expect(nextFeed(only.answers, only.play[0])).toBeUndefined();
    });

    it('the live feed needs its headers; the dead one is gone', () => {
        expect(handle('GET', '/live/hls/ch1.m3u8', {}).status).toBe(403);
        expect(handle('GET', '/live/hls/ch1.m3u8', { 'x-glide-mock': 'yes' }).status).toBe(200);
        expect(handle('GET', '/live/dead/ch1.m3u8', {}).status).toBe(404);
    });

    it('the playlist is a live window that slides every 10 s and loops the film', () => {
        const at = (s: number) => livePlaylist(s * 1000) as string;
        const seq = (p: string) => Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(p)![1]);
        expect(at(1000)).not.toContain('#EXT-X-ENDLIST');
        expect(at(1000).match(/#EXTINF/g)).toHaveLength(18);
        expect(seq(at(1009))).toBe(seq(at(1000)));
        expect(seq(at(1010))).toBe(seq(at(1000)) + 1);
        // Segment 63 is the film's first again, after a discontinuity.
        const loop = at(620); // window from segment 62
        expect(loop).toContain('#EXT-X-DISCONTINUITY\n#EXTINF:10.000,\nhttps://test-streams.mux.dev/x36xhzz/url_0/url_462/');
        expect(loop).toContain('#EXT-X-DISCONTINUITY-SEQUENCE:0');
        expect(at(630)).toContain('#EXT-X-DISCONTINUITY-SEQUENCE:1');
    });
});

describe('fallback when a source fails to start, from the mock (docs/ux-overhaul.md §6)', () => {
    const play = require('../../src/services/addons/play');
    const { describePlayerError, retryHelps } = require('../../src/utils/playerErrors');
    const film = (id: string) => ({ id, type: 'movie', name: id, genres: [] });
    const sources = async (id: string) => {
        const meta = film(id);
        const answers: any[] = [];
        await AddonService.streams('movie', id, { meta }, (r: any) => answers.push({ ...r, state: 'done' }));
        const { ranked } = require('../../src/services/addons/rank').rankSources(buildSources(answers).play);
        return { meta, answers, ranked };
    };
    const host = (u: string) => u.replace(`http://${HOST}`, '');

    it('bad links rank first; the player carries the ranked rest, each with its own details', async () => {
        await add('fallback');
        const { meta, answers, ranked } = await sources('gf:three');
        expect(ranked.map((s: any) => host(s.stream.url))).toEqual([
            '/fallback/dead/gf%3Athree', '/fallback/resolve/gf%3Athree', '/fallback/hang/gf%3Athree',
            'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4',
        ]);
        const params = play.playerParams(meta, undefined, ranked[0], play.nextSources(answers, ranked[0]));
        expect(params.addon.tries).toEqual({ n: 1, of: 4 });
        expect(params.addon.bytes).toBe(2e9);
        expect(params.addon.fallback.map((f: any) => host(f.url))).toEqual(ranked.slice(1).map((s: any) => host(s.stream.url)));
        expect(params.addon.fallback[2]).toMatchObject({ quality: '720p', bytes: 300e6 });
        // History keeps none of the try's details.
        const kept = play.storedContext(params.addon);
        expect([kept.fallback, kept.tries, kept.bytes, kept.format]).toEqual([undefined, undefined, undefined, undefined]);
    });

    it('tries the next source with the reason, at most 3 sources, then gives up', async () => {
        await add('fallback');
        const { meta, answers, ranked } = await sources('gf:three');
        const first = play.playerParams(meta, undefined, ranked[0], play.nextSources(answers, ranked[0]));
        const second = play.fallbackParams(first, 'error');
        expect(host(second.videoPath)).toBe('/fallback/resolve/gf%3Athree');
        expect(second.addon.tries).toEqual({ n: 2, of: 4, why: 'error' });
        expect(second.addon.bytes).toBe(1.6e9);
        expect(play.switchText(second.addon, 5)).toEqual({ title: 'Source unavailable', detail: 'Playing the next source in 5 s · 2 of 3' });
        expect(play.sourceLine(second.addon)).toBe('1080p · Mock fallback');
        const third = play.fallbackParams(second, 'notReady');
        expect(host(third.videoPath)).toBe('/fallback/hang/gf%3Athree');
        expect(play.switchText(third.addon)).toEqual({ title: 'Source not ready', detail: `Play ${play.sourceLine(third.addon)} next? · 3 of 3` });
        // The 720p that works is left: still, 3 tries are the limit.
        expect(third.addon.fallback).toHaveLength(1);
        expect(play.fallbackParams(third, 'noFrame')).toBeNull();
        expect(play.MAX_TRIES).toBe(3);
    });

    it('a film with one other source tries it, then has none; one source has no fallback', async () => {
        await add('fallback');
        const { meta, answers, ranked } = await sources('gf:hang');
        const first = play.playerParams(meta, undefined, ranked[0], play.nextSources(answers, ranked[0]));
        const next = play.fallbackParams(first, 'noFrame');
        expect(next.addon.quality).toBe('720p');
        expect(play.switchText(next.addon, 1).title).toBe("Source didn't start");
        expect(play.fallbackParams(next, 'error')).toBeNull();
        const alone = play.playerParams(meta, undefined, ranked[1], undefined);
        expect([alone.addon.tries, play.fallbackParams(alone, 'error')]).toEqual([undefined, null]);
    });

    it('the mock serves a dead link, a placeholder, one that never answers and a throttled one', () => {
        expect(handle('GET', '/fallback/dead/gf%3Athree', {}).status).toBe(404);
        expect(handle('GET', '/fallback/resolve/gf%3Athree', { host: HOST }).headers.Location).toBe(`http://${HOST}/videos/downloading_v3.mp4`);
        expect(handle('GET', '/fallback/hang/gf%3Ahang', {}).delayMs).toBeGreaterThan(60_000);
        expect(handle('GET', '/fallback/slow/gf%3Aslow', {}).throttle).toEqual({ url: expect.stringContaining('elephantsdream'), bps: 150_000 });
        expect(handle('GET', '/fallback/stalls/gf%3Astalls', {}).throttle).toMatchObject({ bps: 60_000, fastBytes: 6e6 });
        expect(JSON.parse(handle('GET', '/fallback/catalog/movie/tests.json', {}).body).metas).toHaveLength(5);
    });

    it('too slow: below the video\'s rate plus 20%; unknown size, length or speed is fine', () => {
        const gb = 1e9; // 1 GB over 600 s needs ~1.7 MB/s, 2 MB/s with the spare
        expect(play.tooSlow(gb, 600, 150_000)).toBe(true);
        expect(play.tooSlow(gb, 600, 1_900_000)).toBe(true);
        expect(play.tooSlow(gb, 600, 2_100_000)).toBe(false);
        expect([play.tooSlow(undefined, 600, 1), play.tooSlow(gb, 0, 1), play.tooSlow(gb, 600, 0)]).toEqual([false, false, false]);
    });

    it('keeps buffering: 2 stalls within 5 minutes', () => {
        const t = 10_000_000;
        expect(play.keepsBuffering([t], t)).toBe(false);
        expect(play.keepsBuffering([t - 4 * 60_000, t], t)).toBe(true);
        expect(play.keepsBuffering([t - 6 * 60_000, t], t)).toBe(false);
    });

    it('a faster source: a slow server gets the next ranked; a slow connection the best that fits', async () => {
        await add('fallback');
        const { meta, answers, ranked } = await sources('gf:three');
        const p = play.playerParams(meta, undefined, ranked[0], play.nextSources(answers, ranked[0]));
        const used = { ...p, addon: { ...p.addon, tries: { n: 3, of: 4 } } };
        const to = (bps: number, usual?: number) => host(play.fasterParams(used, bps, 600, usual).videoPath);
        // Left: 1.6 GB (needs 3.2 MB/s over 10 minutes), 1.4 GB (2.8 MB/s), the 300 MB that works (0.6 MB/s).
        // Far below the usual speed: the server. The next ranked on another server, however big
        // (the ones on this test server are skipped).
        expect(to(100_000, 3e6)).toMatch(/big_buck_bunny_720p/);
        expect(to(0, 3e6)).toMatch(/big_buck_bunny_720p/);
        // Near the usual: the connection. The best that fits, else the smallest.
        expect(to(2.9e6, 3e6)).toBe('/fallback/hang/gf%3Athree');
        expect(to(1e6, 1e6)).toMatch(/big_buck_bunny_720p/);
        expect(to(0.5e6, 0.6e6)).toMatch(/big_buck_bunny_720p/);
        // The user asked: the try count starts again. Nothing left: null (the list opens).
        expect(play.fasterParams(used, 100_000, 600, 3e6).addon.tries).toEqual({ n: 2, of: 4, why: 'slow' });
        expect(play.fasterParams({ ...p, addon: { ...p.addon, fallback: undefined } }, 1, 600)).toBeNull();
    });

    it('a faster source on a slow evening (2026-12-22): the second slow server means the connection; tested links first', () => {
        const f = (url: string, gb: number, quality = '1080p') => ({ url, bytes: gb * 1e9, quality, addonId: 'a', addonName: 'A' });
        const Mbps = 1e6 / 8, len = 6874;
        const start: any = {
            videoPath: 'https://one/dv',
            addon: { quality: '1080p', fallback: [f('https://two/h264', 3.04), f('https://one/untested', 3.05), f('https://two/x264', 1.91), f('https://two/720', 1.1, '720p')] },
        };
        const checked = new Map([['https://two/h264', { ok: true, startMs: 482 }], ['https://two/720', { ok: true, startMs: 573 }]]);
        // The first: another server's 1080p that 3.34 Mbps carries, not the heavier next one.
        const second = play.fasterParams(start, 3.34 * Mbps, len, 8.09 * Mbps, checked);
        expect(second.videoPath).toBe('https://two/x264');
        // That is slow as well: the line. One known to work that it carries, not the untested heavy copy.
        const third = play.fasterParams(second, 2.89 * Mbps, len, 8.09 * Mbps, checked);
        expect(third.videoPath).toBe('https://two/720');
        // Picture before "tested": an untested 1080p copy the line carries, not a tested SD one.
        const heavy: any = { videoPath: 'https://one/h264', addon: { quality: '1080p', slowServer: 'two', fallback: [f('https://two/sd', 0.38, 'SD'), f('https://two/x264', 1.91)] } };
        const sd = new Map([['https://two/sd', { ok: true, startMs: 712 }]]);
        expect(play.fasterParams(heavy, 3.14 * Mbps, len, 5.99 * Mbps, sd).videoPath).toBe('https://two/x264');
        // A link known dead is never offered.
        const dead = new Map([['https://two/x264', { ok: false }]]);
        expect(play.fasterParams(start, 3.34 * Mbps, len, 8.09 * Mbps, dead).videoPath).toBe('https://two/h264');
    });

    it('the error card on an addon play speaks of sources; Retry only where it can help', () => {
        expect(describePlayerError('ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES', undefined, undefined, { format: '4K HEVC' }))
            .toEqual({ title: 'Format not supported', body: "This phone can't play 4K HEVC video." });
        expect(describePlayerError('ERROR_CODE_IO_BAD_HTTP_STATUS', undefined, undefined, {}).title).toBe('Source unavailable');
        expect(describePlayerError('ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT', undefined, undefined, {}).title).toBe('Source not responding');
        expect(describePlayerError('ERROR_CODE_IO_NETWORK_CONNECTION_FAILED', undefined, undefined, {}).title).toBe("Can't connect");
        expect(describePlayerError('Playback error', undefined, undefined, {}).title).toBe("Can't play this source");
        expect(describePlayerError('addon_not_ready', undefined, undefined, {}).title).toBe('Source not ready');
        // A local file keeps its wording, without "decoder".
        expect(describePlayerError('ERROR_CODE_DECODER_INIT_FAILED').body).not.toMatch(/decoder/i);
        expect(['ERROR_CODE_IO_NETWORK_CONNECTION_FAILED', 'ERROR_CODE_AUDIO_UNSUPPORTED', 'Playback error'].map(retryHelps)).toEqual([true, true, true]);
        expect(['ERROR_CODE_DECODING_FORMAT_UNSUPPORTED', 'ERROR_CODE_IO_BAD_HTTP_STATUS', 'addon_not_ready', 'ERROR_CODE_PARSING_CONTAINER_MALFORMED'].map(retryHelps))
            .toEqual([false, false, false, false]);
    });
});

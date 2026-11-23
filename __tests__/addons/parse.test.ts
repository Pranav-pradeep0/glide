import { describe, expect, it } from '@jest/globals';
import { parseManifest, parseMeta, parseMetas, parseStreams, parseSubtitles, cacheMs, typeLabel } from '../../src/services/addons/parse';
import { capabilities, needsSetup } from '../../src/services/addons/route';
import { buildSources } from '../../src/services/addons/streams';

// Fixtures are real answers captured 2026-11-23 (docs/addons.md section 4), trimmed.
const fx = (name: string) => require(`./fixtures/${name}.json`);
const manifest = (name: string, base = 'https://addon.example') => parseManifest(fx(`manifest.${name}`), base)!;

describe('manifests of every kind of addon (section 4)', () => {
    it('catalogue + details: Cinemeta rows skip required extras; legacy extras read', () => {
        const m = manifest('cinemeta');
        const c = capabilities(m);
        expect(c.details).toBe(true);
        expect(c.sources).toBe(false);
        expect(c.rows.map(r => `${r.type}/${r.id}`)).toEqual(['movie/top', 'series/top', 'movie/imdbRating', 'series/imdbRating']);
        const year = m.catalogs.find(x => x.id === 'year')!;
        expect(year.extra.find(e => e.name === 'genre')!.isRequired).toBe(true);
        expect(m.catalogs.find(x => x.id === 'last-videos')!.extra[0].isRequired).toBe(true);
        expect(c.search).toBe(true);
    });

    it('catalogue + details with other id kinds: TMDB (tmdb:) and Kitsu (kitsu)', () => {
        expect(manifest('tmdb').idPrefixes).toEqual(['tmdb:']);
        expect(capabilities(manifest('tmdb')).rows.length).toBeGreaterThan(0);
        const kitsu = capabilities(manifest('kitsu'));
        expect(kitsu.types).toContain('anime');
        expect(kitsu.subtitles).toBe(true);
    });

    it('rows only (Streaming Catalogs) offers no details', () => {
        const c = capabilities(manifest('streamcat'));
        expect(c.rows).toHaveLength(10);
        expect(c.details).toBe(false);
    });

    it('sources only: Torrentio, Comet; MediaFusion mixes string and object resources', () => {
        for (const name of ['torrentio', 'comet']) {
            const c = capabilities(manifest(name));
            expect([c.sources, c.rows.length, c.details]).toEqual([true, 0, false]);
            expect(needsSetup(manifest(name))).toBe(false);
        }
        const mf = manifest('mediafusion');
        expect(mf.resources.map(r => r.name)).toEqual(['catalog', 'stream', 'meta']);
        expect(mf.resources[1].idPrefixes).toContain('tmdb:');
        expect(mf.configurable).toBe(true);
    });

    it('subtitles only (OpenSubtitles); plain-http logo kept', () => {
        const m = manifest('opensubs');
        expect(capabilities(m)).toMatchObject({ subtitles: true, sources: false, rows: [] });
        expect(m.logo).toBe('http://www.strem.io/images/addons/opensubtitles-logo.png');
    });

    it('YouTube channels: rows and the type are hidden', () => {
        const c = capabilities(manifest('channels'));
        expect(c.rows).toEqual([]);
        expect(c.search).toBe(false);
        expect(c.types).toEqual([]);
    });

    it('setup required: configurationRequired, or nothing in resources', () => {
        const base = { id: 'x', name: 'X', resources: [] as unknown[] };
        expect(needsSetup(parseManifest(base, 'https://a')!)).toBe(true);
        expect(needsSetup(parseManifest({ ...base, resources: ['stream'], behaviorHints: { configurationRequired: true } }, 'https://a')!)).toBe(true);
    });

    it('not a manifest: a website PWA manifest, junk, missing fields', () => {
        expect(parseManifest({ name: 'Site', short_name: 'S', start_url: '/', icons: [] }, 'https://a')).toBeNull();
        expect(parseManifest('<html>', 'https://a')).toBeNull();
        expect(parseManifest({ id: 'x', name: 'X' }, 'https://a')).toBeNull();
    });

    it('lenient: relative logo resolved, unknown fields dropped, bad catalogues skipped, custom types', () => {
        const m = parseManifest({
            id: 'x', name: 'X', resources: ['catalog', 42, { types: [] }], types: ['Podcasts'],
            logo: '/logo.svg', background: 'bg.png', junk: { a: 1 },
            catalogs: [{ type: 'Podcasts', id: 'p' }, { id: 'no-type' }, 'bad'],
            behaviorHints: { adult: true, p2p: true },
        }, 'https://h.example/cfg%7B%7D')!;
        expect(m.logo).toBe('https://h.example/logo.svg');
        expect(m.background).toBe('https://h.example/cfg%7B%7D/bg.png');
        expect(m.resources).toEqual([{ name: 'catalog' }]);
        expect(m.catalogs).toEqual([{ type: 'Podcasts', id: 'p', name: 'p', extra: [] }]);
        expect(m.adult).toBe(true);
        expect('junk' in m).toBe(false);
        expect(typeLabel('Podcasts')).toBe('Podcasts');
        expect(typeLabel('events')).toBe('Events');
        expect([typeLabel('movie'), typeLabel('series'), typeLabel('tv')]).toEqual(['Movies', 'Series', 'TV']);
    });
});

describe('rows, titles, sources, subtitles', () => {
    it('reads Cinemeta rows and search answers', () => {
        const metas = parseMetas(fx('catalog.cinemeta'));
        expect(metas).toHaveLength(3);
        expect(metas[0]).toMatchObject({ type: 'movie', posterShape: 'poster' });
        expect(metas[0].imdbId).toMatch(/^tt\d+$/);
        expect(parseMetas(fx('catalog.cinemeta-search')).length).toBeGreaterThan(0);
        expect(cacheMs(fx('catalog.cinemeta'))).toBeGreaterThanOrEqual(5 * 60_000);
    });

    it('row items without a poster, with shapes, or broken', () => {
        const metas = parseMetas({ metas: [
            { id: 'a', type: 'tv', name: 'Channel', posterShape: 'square', logo: 'https://l/x.png' },
            { id: 'b', type: 'movie' },
            { id: 'c', type: 'movie', name: 'C', poster: 'javascript:alert(1)', posterShape: 'round', imdbRating: 7.1 }, // eslint-disable-line no-script-url
            null,
        ] });
        expect(metas.map(m => m.id)).toEqual(['a', 'c']);
        expect(metas[0].posterShape).toBe('square');
        expect(metas[1]).toMatchObject({ poster: undefined, posterShape: 'poster', imdbRating: '7.1' });
    });

    it('a series title page (Cinemeta): episodes from `number`, IMDb link', () => {
        const meta = parseMeta(fx('meta.cinemeta-series'))!;
        expect(meta.imdbId).toBe('tt0108778');
        expect(meta.videos.map(v => [v.id, v.season, v.episode])).toEqual([
            ['tt0108778:0:1', 0, 1], ['tt0108778:1:1', 1, 1], ['tt0108778:1:2', 1, 2], ['tt0108778:2:1', 2, 1],
        ]);
        expect(meta.links.some(l => l.category === 'imdb')).toBe(true);
    });

    it('Kitsu episodes carry IMDb ids of their own', () => {
        const meta = parseMeta(fx('meta.kitsu'))!;
        expect(meta.videos[0]).toMatchObject({ id: 'kitsu:1:1', imdbId: 'tt0213338', imdbSeason: 1, imdbEpisode: 1 });
    });

    it('`{ meta: {} }` and junk are "not found"', () => {
        expect(parseMeta({ meta: {} })).toBeNull();
        expect(parseMeta({})).toBeNull();
        expect(parseMeta(null)).toBeNull();
    });

    it('torrent catalogue sources (Torrentio without debrid): nothing playable', () => {
        const streams = parseStreams(fx('streams.torrentio'));
        expect(streams).toHaveLength(2);
        expect(streams.every(s => s.kind === 'other')).toBe(true);
        expect(buildSources([{ addonId: 't', addonName: 'T', streams }])).toEqual({ play: [], external: [] });
    });

    it('external links (WatchHub) go to "Open in another app" with the TV intent', () => {
        const { play, external } = buildSources([{ addonId: 'w', addonName: 'W', streams: parseStreams(fx('streams.watchhub')) }]);
        expect(play).toEqual([]);
        expect(external).toHaveLength(2);
        expect(external[1].stream.androidTvUrl).toMatch(/^intent:\/\//);
    });

    it('subtitles (OpenSubtitles); `cacheMaxAge` limits', () => {
        const subs = parseSubtitles(fx('subtitles.opensubs'));
        expect(subs[0]).toEqual({ id: '5833874', url: expect.stringMatching(/^https:/), lang: 'eng', label: undefined });
        expect(cacheMs({ cacheMaxAge: 10 })).toBe(5 * 60_000);
        expect(cacheMs({ cacheMaxAge: 10 ** 9 })).toBe(24 * 60 * 60_000);
        expect(cacheMs({})).toBe(60 * 60_000);
    });

    it('live TV: proxy headers per source, odd values dropped', () => {
        const [s] = parseStreams({ streams: [{ url: 'https://live.example/c.m3u8', behaviorHints: {
            proxyHeaders: { request: { 'User-Agent': 'X', Referer: 'https://r/', Bad: 1 }, response: { a: 'b' } },
        } }] });
        expect(s.headers).toEqual({ 'User-Agent': 'X', Referer: 'https://r/' });
    });

    it('caps huge lists', () => {
        const metas = parseMetas({ metas: Array.from({ length: 2000 }, (_, i) => ({ id: `${i}`, type: 'movie', name: 'x' })) });
        expect(metas).toHaveLength(500);
    });
});

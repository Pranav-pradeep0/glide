import { describe, expect, it } from '@jest/globals';
import { parseManifest, parseMeta } from '../../src/services/addons/parse';
import { discoverRows, handles, imdbVideoId, nextSkip, searchRows, takePage, targets } from '../../src/services/addons/route';
import type { ActiveAddon, Catalog, MetaPreview } from '../../src/services/addons/types';
import { baseOf, encodePart, hostOf, normalizeLink, redact, resolveAsset, resourceUrl, sharedAddonLink } from '../../src/services/addons/url';

const fx = (name: string) => require(`./fixtures/${name}.json`);
const addon = (name: string, hiddenRows: string[] = []): ActiveAddon => {
    const manifest = parseManifest(fx(`manifest.${name}`), `https://${name}.example`)!;
    return { id: manifest.id, base: `https://${name}.example`, manifest, hiddenRows };
};

describe('links (3.1, 5.1)', () => {
    it('picks the addon link out of shared text (9.2a)', () => {
        expect(sharedAddonLink('https://a.example/cfg/manifest.json')).toBe('https://a.example/cfg/manifest.json');
        expect(sharedAddonLink('Try this: https://a.example/x%7Cy/manifest.json.')).toBe('https://a.example/x%7Cy/manifest.json');
        expect(sharedAddonLink('stremio://a.example/manifest.json')).toBe('stremio://a.example/manifest.json');
        expect(sharedAddonLink('see https://a.example/page then stremio://b.example/cfg')).toBe('stremio://b.example/cfg');
        expect(sharedAddonLink('https://news.example/article')).toBeUndefined();
        expect(sharedAddonLink('just some words')).toBeUndefined();
    });
    it('reads pasted links', () => {
        expect(normalizeLink('  https://a.example/cfg/manifest.json ')).toEqual({ url: 'https://a.example/cfg/manifest.json' });
        expect(normalizeLink('stremio://a.example/manifest.json')).toEqual({ url: 'https://a.example/manifest.json' });
        expect(normalizeLink('https://a.example/cfg/')).toEqual({ url: 'https://a.example/cfg/manifest.json' });
        expect(normalizeLink('http://192.168.1.5:7000/films')).toEqual({ url: 'http://192.168.1.5:7000/films/manifest.json' });
        expect(normalizeLink('ftp://a/manifest.json')).toEqual({ error: 'invalid' });
        expect(normalizeLink('not a link')).toEqual({ error: 'invalid' });
        expect(normalizeLink('https://')).toEqual({ error: 'invalid' });
        expect(normalizeLink('https://old.example/stremio/v1')).toEqual({ error: 'legacy' });
        expect(normalizeLink('ipfs://Qm123/manifest.json')).toEqual({ error: 'legacy' });
    });

    it('shows only the host; logs never hold the config prefix', () => {
        const link = 'https://torrentio.strem.fun/realdebrid=SECRETKEY/manifest.json';
        const base = baseOf(link);
        expect(base).toBe('https://torrentio.strem.fun/realdebrid=SECRETKEY');
        expect(hostOf('https://user:pw@Host.Example:8443/x')).toBe('host.example:8443');
        const url = resourceUrl(base, 'stream', 'movie', 'tt1');
        expect(redact(url, base)).toBe('torrentio.strem.fun/…/stream/movie/tt1.json');
        expect(redact(url)).toBe('torrentio.strem.fun');
        expect(redact(url, base)).not.toContain('SECRET');
    });

    it('builds resource paths: `:` kept, extras encoded in order, empty ones left out', () => {
        expect(resourceUrl('https://a', 'stream', 'series', 'tt0108778:1:1')).toBe('https://a/stream/series/tt0108778:1:1.json');
        expect(resourceUrl('https://a', 'catalog', 'movie', 'top', { search: 'star wars', genre: 'Sci-Fi & Fantasy', skip: undefined }))
            .toBe('https://a/catalog/movie/top/search=star%20wars&genre=Sci-Fi%20%26%20Fantasy.json');
        expect(resourceUrl('https://a', 'catalog', 'movie', 'top', { skip: 0 })).toBe('https://a/catalog/movie/top/skip=0.json');
        expect(encodePart('a/b?c#d e')).toBe('a%2Fb%3Fc%23d%20e');
    });

    it('resolves logos', () => {
        expect(resolveAsset('https://h/cfg', '/l.png')).toBe('https://h/l.png');
        expect(resolveAsset('https://h/cfg', 'l.png')).toBe('https://h/cfg/l.png');
        expect(resolveAsset('https://h/cfg', '//cdn/l.png')).toBe('https://cdn/l.png');
        expect(resolveAsset('https://h/cfg', 'data:image/png;base64,xx')).toBeUndefined();
        expect(resolveAsset('https://h/cfg', 42)).toBeUndefined();
    });
});

describe('who is asked what (5.3)', () => {
    it('handles: resource, type and id prefix; catalogues never by prefix', () => {
        const t = addon('torrentio').manifest;
        expect(handles(t, 'stream', 'movie', 'tt123')).toBe(true);
        expect(handles(t, 'stream', 'anime', 'kitsu:1:1')).toBe(true);
        expect(handles(t, 'stream', 'movie', 'tmdb:1')).toBe(false);
        expect(handles(t, 'stream', 'tv', 'tt1')).toBe(false);
        expect(handles(t, 'meta', 'movie', 'tt1')).toBe(false);
        const os = addon('opensubs').manifest; // string resource → manifest types/prefixes
        expect(handles(os, 'subtitles', 'series', 'tt1:1:1')).toBe(true);
        expect(handles(os, 'subtitles', 'series', 'kitsu:1:1')).toBe(false);
        expect(handles(addon('cinemeta').manifest, 'catalog', 'movie', 'anything')).toBe(true);
        const noPrefix = parseManifest({ id: 'x', name: 'X', resources: ['stream'], types: ['movie'] }, 'https://x')!;
        expect(handles(noPrefix, 'stream', 'movie', 'whatever:1')).toBe(true);
    });

    it('rows: user order, manifest order, minus hidden; search rows include search-only catalogues', () => {
        const rows = discoverRows([addon('streamcat', ['movie/nfx']), addon('cinemeta'), addon('channels')]);
        expect(rows[0].key).toBe('series/nfx');
        expect(rows.filter(r => r.addonId === 'com.linvo.cinemeta').map(r => r.key))
            .toEqual(['movie/top', 'series/top', 'movie/imdbRating', 'series/imdbRating']);
        expect(rows.some(r => r.catalog.type === 'channel')).toBe(false);
        const search = searchRows([addon('cinemeta', ['movie/top']), addon('channels')]);
        expect(search.map(r => r.key)).toEqual(['movie/top', 'series/top']);
        const searchOnly = parseManifest({ id: 's', name: 'S', resources: ['catalog'], types: ['movie'],
            catalogs: [{ type: 'movie', id: 'q', extra: [{ name: 'search', isRequired: true }] },
                       { type: 'movie', id: 'g', extra: [{ name: 'search' }, { name: 'genre', isRequired: true }] }] }, 'https://s')!;
        const a = { id: 's', base: 'https://s', manifest: searchOnly, hiddenRows: [] };
        expect(discoverRows([a])).toEqual([]);
        expect(searchRows([a]).map(r => r.key)).toEqual(['movie/q']);
    });

    it('bridges a tmdb: title to tt-only source and subtitle addons', () => {
        const meta = { id: 'tmdb:1399', type: 'series', name: 'X', posterShape: 'poster' as const, genres: [], imdbId: 'tt0944947' };
        const asked = targets([addon('torrentio'), addon('mediafusion'), addon('opensubs')], 'stream', 'series', 'tmdb:1399:1:2', meta);
        expect(asked.map(t => [t.addon.manifest.name, t.id])).toEqual([
            ['Torrentio', 'tt0944947:1:2'],
            ['MediaFusion | ElfHosted', 'tmdb:1399:1:2'],
        ]);
        expect(targets([addon('opensubs')], 'subtitles', 'movie', 'tmdb:1', { ...meta, id: 'tmdb:1' }).map(t => t.id)).toEqual(['tt0944947']);
        expect(targets([addon('torrentio')], 'stream', 'movie', 'tmdb:1', { ...meta, imdbId: undefined })).toEqual([]);
    });

    it('IMDb ids from links, Kitsu episodes, and plain tt ids', () => {
        const kitsu = parseMeta(fx('meta.kitsu'))!;
        expect(imdbVideoId('kitsu:1:1', kitsu, kitsu.videos[0])).toBe('tt0213338:1:1');
        expect(imdbVideoId('tt1:2:3')).toBe('tt1:2:3');
        const linked = { ...kitsu, imdbId: undefined, videos: [], links: [{ name: 'IMDb', category: 'imdb', url: 'https://www.imdb.com/title/tt7654321/' }] };
        expect(imdbVideoId(kitsu.id, linked)).toBe('tt7654321');
        expect(imdbVideoId('kitsu:1:4', linked)).toBe('tt7654321:1:4');
        // Kitsu's "imdb" link points at kitsu.io: no id there.
        expect(imdbVideoId('kitsu:1:4', { ...kitsu, imdbId: undefined })).toBeUndefined();
    });
});

describe('paging rows (5.4)', () => {
    const cat = (extra: Catalog['extra']): Catalog => ({ type: 'movie', id: 'c', name: 'C', extra });
    const items = (...ids: string[]): MetaPreview[] => ids.map(id => ({ id, type: 'movie', name: id, posterShape: 'poster', genres: [] }));

    it('skip = items so far; stops without skip support, after 20 pages, or when fixed options run out', () => {
        const skippable = cat([{ name: 'skip', isRequired: false }]);
        expect(nextSkip(skippable, 0, 0)).toBeUndefined();
        expect(nextSkip(skippable, 1, 20)).toBe(20);
        expect(nextSkip(skippable, 20, 400)).toBeNull();
        expect(nextSkip(cat([]), 1, 20)).toBeNull();
        const fixed = cat([{ name: 'skip', isRequired: false, options: ['0', '100', '200'] }]);
        expect([nextSkip(fixed, 1, 7), nextSkip(fixed, 2, 9), nextSkip(fixed, 3, 9)]).toEqual([100, 200, null]);
    });

    it('ends on an empty page or one with nothing new (addons that ignore skip)', () => {
        const seen = new Set<string>();
        expect(takePage(seen, items('a', 'b', 'a'))).toEqual({ fresh: items('a', 'b'), end: false });
        expect(takePage(seen, items('a', 'b')).end).toBe(true);
        expect(takePage(seen, []).end).toBe(true);
        expect(takePage(seen, items('b', 'c')).fresh).toEqual(items('c'));
    });
});

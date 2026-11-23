import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { debounced, discoverShown, searchTerm, SEARCH_DEBOUNCE_MS, tileShape, typeChips } from '../../src/services/addons/discover';
import { parseManifest } from '../../src/services/addons/parse';
import { discoverRows, isRowCatalog, searchRows } from '../../src/services/addons/route';
import type { ActiveAddon, Manifest, MetaPreview } from '../../src/services/addons/types';

const fx = (name: string) => parseManifest(require(`./fixtures/manifest.${name}.json`), `https://${name}.example`)!;
const manifest = (catalogs: unknown[], extra: object = {}): Manifest =>
    parseManifest({ id: 'x', name: 'X', version: '1', description: '', types: ['movie'], resources: ['catalog'], catalogs, ...extra }, 'https://x.example')!;
const active = (m: Manifest, hiddenRows: string[] = []): ActiveAddon => ({ id: m.id, base: 'https://x.example', manifest: m, hiddenRows });
const installed = (m: Manifest, o: { enabled?: boolean; hiddenRows?: string[] } = {}) =>
    ({ id: m.id, enabled: o.enabled ?? true, manifest: m, hiddenRows: o.hiddenRows ?? [] });
const preview = (shape: MetaPreview['posterShape']): MetaPreview => ({ id: 'a', type: 'movie', name: 'A', posterShape: shape, genres: [] });

describe('Discover tab appears only when an addon offers a row (decision 11)', () => {
    const rows = manifest([{ type: 'movie', id: 'top', name: 'Top' }]);
    const state = (addons: ReturnType<typeof installed>[], o: { allowAdult?: boolean; broken?: string[] } = {}) =>
        ({ addons, allowAdult: o.allowAdult ?? false, broken: o.broken ?? [] });

    it('no addons, or none with rows: no tab', () => {
        expect(discoverShown(state([]))).toBe(false);
        expect(discoverShown(state([installed(fx('torrentio'))]))).toBe(false); // sources only
        expect(discoverShown(state([installed(fx('opensubs'))]))).toBe(false); // subtitles only
    });
    it('a switched-on addon with a row: tab', () => {
        expect(discoverShown(state([installed(rows)]))).toBe(true);
        expect(discoverShown(state([installed(fx('cinemeta'))]))).toBe(true);
    });
    it('switched off, every row hidden, link broken, or adult while not allowed: no tab', () => {
        expect(discoverShown(state([installed(rows, { enabled: false })]))).toBe(false);
        expect(discoverShown(state([installed(rows, { hiddenRows: ['movie/top'] })]))).toBe(false);
        expect(discoverShown(state([installed(rows)], { broken: ['x'] }))).toBe(false);
        const adult = manifest([{ type: 'movie', id: 'top', name: 'Top' }], { behaviorHints: { adult: true } });
        expect(discoverShown(state([installed(adult)]))).toBe(false);
        expect(discoverShown(state([installed(adult)], { allowAdult: true }))).toBe(true);
    });
    it('only search rows, or only YouTube channels: no tab', () => {
        expect(discoverShown(state([installed(manifest([{ type: 'movie', id: 's', name: 'S', extra: [{ name: 'search', isRequired: true }] }]))]))).toBe(false);
        expect(discoverShown(state([installed(manifest([{ type: 'channel', id: 'yt', name: 'YT' }]))]))).toBe(false);
    });
});

describe('row filtering (8.6)', () => {
    it('channel rows hidden; programme guides (date required) skipped; tv rows kept', () => {
        const m = manifest([
            { type: 'tv', id: 'live', name: 'Live' },
            { type: 'tv', id: 'guide', name: 'Guide', extra: [{ name: 'date', isRequired: true }] },
            { type: 'tv', id: 'guide-opt', name: 'Guide, date optional', extra: [{ name: 'date' }] },
            { type: 'channel', id: 'yt', name: 'YouTube' },
            { type: 'channel', id: 'yt-s', name: 'YouTube search', extra: [{ name: 'search' }] },
        ]);
        expect(discoverRows([active(m)]).map(r => r.catalog.id)).toEqual(['live', 'guide-opt']);
        expect(searchRows([active(m)])).toEqual([]);
        expect(m.catalogs.filter(isRowCatalog).map(c => c.id)).toEqual(['live', 'guide-opt']);
    });
    it("the real YouTube channels addon gives no rows", () => {
        expect(discoverRows([active(fx('channels'))])).toEqual([]);
    });
    it('tv tiles are square; others take the first item shape', () => {
        expect(tileShape('tv', [preview('poster')])).toBe('square');
        expect(tileShape('tv', [])).toBe('square');
        expect(tileShape('movie', [preview('landscape'), preview('poster')])).toBe('landscape');
        expect(tileShape('movie', [])).toBe('poster');
    });
});

describe('type chips (S4)', () => {
    it('All + each row type in order, with plain labels', () => {
        const rows = discoverRows([active(manifest([
            { type: 'series', id: 'a', name: 'A' },
            { type: 'movie', id: 'b', name: 'B' },
            { type: 'series', id: 'c', name: 'C' },
            { type: 'tv', id: 'd', name: 'D' },
            { type: 'podcasts', id: 'e', name: 'E' },
        ]))]);
        expect(typeChips(rows)).toEqual([
            { key: null, label: 'All' }, { key: 'series', label: 'Series' }, { key: 'movie', label: 'Movies' },
            { key: 'tv', label: 'TV' }, { key: 'podcasts', label: 'Podcasts' },
        ]);
    });
    it('one type, or none: no chips', () => {
        expect(typeChips(discoverRows([active(manifest([{ type: 'movie', id: 'a', name: 'A' }, { type: 'movie', id: 'b', name: 'B' }]))]))).toEqual([]);
        expect(typeChips([])).toEqual([]);
    });
});

describe('search (S4c): 2 characters, 400 ms pause', () => {
    afterEach(() => { jest.useRealTimers(); });

    it('searches the trimmed words from 2 characters', () => {
        expect(searchTerm('')).toBeNull();
        expect(searchTerm(' a ')).toBeNull();
        expect(searchTerm(' ab ')).toBe('ab');
        expect(searchTerm('big buck')).toBe('big buck');
        expect(SEARCH_DEBOUNCE_MS).toBe(400);
    });
    it('only the last value, once typing pauses; cancel drops it', () => {
        jest.useFakeTimers();
        const got: (string | null)[] = [];
        const typing = debounced((v: string | null) => got.push(v), SEARCH_DEBOUNCE_MS);
        for (const t of ['s', 'st', 'ste', 'stee']) { typing.push(searchTerm(t)); jest.advanceTimersByTime(399); }
        expect(got).toEqual([]);
        jest.advanceTimersByTime(1);
        expect(got).toEqual(['stee']);
        typing.push('steel');
        typing.cancel();
        jest.advanceTimersByTime(1000);
        expect(got).toEqual(['stee']);
    });
});

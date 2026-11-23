// Which addon is asked what (docs/addons.md 5.3, 5.4), the same rules as Stremio's own client. Pure.
import { typeLabel } from './parse';
import type { ActiveAddon, Catalog, Manifest, Meta, MetaPreview, Resource, Row, Video } from './types';

/** Never shown: YouTube channels need an extractor (decision 3). */
const HIDDEN_TYPES = ['channel'];

/** Whether the addon answers `resource` for this type and id. Catalogues are never filtered by id. */
export function handles(m: Manifest, resource: Resource, type: string, id?: string): boolean {
    return m.resources.some(r => {
        if (r.name !== resource || !(r.types ?? m.types).includes(type)) { return false; }
        const prefixes = r.idPrefixes ?? m.idPrefixes;
        // A prefix list, even an empty one, must match (stremio-core).
        return resource === 'catalog' || !prefixes || (id !== undefined && prefixes.some(p => id.startsWith(p)));
    });
}

const has = (m: Manifest, resource: Resource) => m.resources.some(r => r.name === resource);
const rowKey = (c: Catalog) => `${c.type}/${c.id}`;
const shown = (c: Catalog) => !HIDDEN_TYPES.includes(c.type);

/** Rows are catalogues needing no extra; search-only ones live on the search screen. */
export const isRowCatalog = (c: Catalog) => shown(c) && !c.extra.some(e => e.isRequired);
export const isSearchCatalog = (c: Catalog) =>
    shown(c) && c.extra.some(e => e.name === 'search') && c.extra.every(e => !e.isRequired || e.name === 'search');

/** An addon that adds nothing until it's set up on its website (S2c). */
export function needsSetup(m: Manifest): boolean {
    return m.configurationRequired || m.resources.length === 0;
}

/** "What it adds" (S2 chips, S3). */
export function capabilities(m: Manifest) {
    const rows = m.catalogs.filter(isRowCatalog);
    return {
        rows,
        search: m.catalogs.some(isSearchCatalog),
        details: has(m, 'meta'),
        sources: has(m, 'stream'),
        subtitles: has(m, 'subtitles'),
        types: [...new Set([...m.types, ...m.catalogs.map(c => c.type)])].filter(t => !HIDDEN_TYPES.includes(t)),
    };
}

/** "It adds" (S2 chips, S1's line): what it gives Glide, then the kinds of titles, in plain words. */
export function offerLabels(m: Manifest): { adds: string[]; types: string[] } {
    const c = capabilities(m);
    const adds = [
        c.rows.length > 0 && 'Rows',
        c.search && 'Search',
        c.sources && 'Sources',
        c.subtitles && 'Subtitles',
    ].filter((s): s is string => !!s);
    return { adds, types: c.types.map(typeLabel) };
}

/** S1's "what it adds" line: `Rows · Sources · Movies, Series`. */
export function offersLine(m: Manifest): string {
    const { adds, types } = offerLabels(m);
    return [...adds, types.join(', ')].filter(Boolean).join(' · ');
}

function rowsOf(addons: ActiveAddon[], pick: (c: Catalog) => boolean): Row[] {
    return addons.flatMap(a =>
        a.manifest.catalogs
            .filter(c => pick(c) && !a.hiddenRows.includes(rowKey(c)))
            .map(catalog => ({ addonId: a.id, addonName: a.manifest.name, catalog, key: rowKey(catalog) })));
}

/** Discover rows: addons in user order, catalogues in manifest order, minus hidden ones. */
export const discoverRows = (addons: ActiveAddon[]) => rowsOf(addons, isRowCatalog);
/** One search row per searchable catalogue (S4c). Hidden rows stay searchable: hiding is for Discover. */
export const searchRows = (addons: ActiveAddon[]) =>
    rowsOf(addons.map(a => ({ ...a, hiddenRows: [] })), isSearchCatalog);

/** An IMDb id for the title: `imdb_id`, else a `tt…` in one of its links. */
export function imdbIdOf(meta: MetaPreview & { links?: Meta['links'] }): string | undefined {
    if (meta.imdbId) { return meta.imdbId; }
    for (const l of meta.links ?? []) {
        const m = /\b(tt\d{5,})\b/.exec(l.url);
        if (m) { return m[1]; }
    }
    return undefined;
}

/** The IMDb form of a video id (`tt…` or `tt…:{s}:{e}`), for addons that only know IMDb ids. */
export function imdbVideoId(videoId: string, meta?: Meta | MetaPreview, video?: Video): string | undefined {
    if (/^tt\d+(:\d+:\d+)?$/.test(videoId)) { return videoId; }
    // Kitsu gives each episode IMDb's own id, season and episode.
    if (video?.imdbId) {
        return video.imdbSeason !== undefined && video.imdbEpisode !== undefined
            ? `${video.imdbId}:${video.imdbSeason}:${video.imdbEpisode}`
            : video.imdbId;
    }
    const show = meta && imdbIdOf(meta);
    if (!show) { return undefined; }
    if (!meta || videoId === meta.id) { return show; }
    const season = video?.season ?? Number(/:(\d+):\d+$/.exec(videoId)?.[1]);
    const episode = video?.episode ?? Number(/:(\d+)$/.exec(videoId)?.[1]);
    return Number.isFinite(season) && Number.isFinite(episode) ? `${show}:${season}:${episode}` : show;
}

/**
 * Who to ask for sources or subtitles, with the id each understands: the title's own id, else its
 * IMDb form (a `tmdb:` title still gets sources from `tt`-only addons). Addons in user order.
 */
export function targets(
    addons: ActiveAddon[],
    resource: 'stream' | 'subtitles',
    type: string,
    videoId: string,
    meta?: Meta | MetaPreview,
    video?: Video,
): { addon: ActiveAddon; id: string }[] {
    let bridged: string | undefined | null = null;
    return addons.flatMap(addon => {
        if (handles(addon.manifest, resource, type, videoId)) { return [{ addon, id: videoId }]; }
        bridged = bridged === null ? imdbVideoId(videoId, meta, video) : bridged;
        return bridged && handles(addon.manifest, resource, type, bridged) ? [{ addon, id: bridged }] : [];
    });
}

export const MAX_PAGES = 20;

/**
 * The `skip` for the next page of a row, or null when there is none: the catalogue doesn't page,
 * its fixed `skip` options ran out, or 20 pages were loaded (5.4).
 */
export function nextSkip(c: Catalog, pagesLoaded: number, itemsSoFar: number): number | undefined | null {
    if (pagesLoaded === 0) { return undefined; }
    const skip = c.extra.find(e => e.name === 'skip');
    if (!skip || pagesLoaded >= MAX_PAGES) { return null; }
    if (skip.options) {
        const value = skip.options.map(Number).filter(n => n > 0)[pagesLoaded - 1];
        return value === undefined ? null : value;
    }
    return itemsSoFar;
}

/** New items of a page; the row ends on an empty page or one with nothing new (addons ignoring `skip`). */
export function takePage(seen: Set<string>, items: MetaPreview[]): { fresh: MetaPreview[]; end: boolean } {
    const fresh = items.filter(i => {
        const key = `${i.type}/${i.id}`;
        return !seen.has(key) && !!seen.add(key);
    });
    return { fresh, end: fresh.length === 0 };
}

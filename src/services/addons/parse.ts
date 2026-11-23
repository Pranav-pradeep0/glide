// Lenient reading of addon answers (docs/addons.md 3.2–3.6). Unknown fields are dropped, wrong
// types are skipped item by item, lists are capped. Pure.
import { resolveAsset } from './url';
import type {
    Catalog, CatalogExtra, Manifest, Meta, MetaLink, MetaPreview, PosterShape, ResourceSpec, Stream,
    Subtitle, Video,
} from './types';

const MAX_ITEMS = 500;
const MAX_VIDEOS = 5000;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown): string | undefined => (typeof x === 'string' && x.trim() ? x : undefined);
const num = (x: unknown): number | undefined => {
    const n = typeof x === 'string' && x.trim() ? Number(x) : x;
    return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};
const strs = (x: unknown): string[] =>
    Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && s !== '') : [];
const web = (x: unknown): string | undefined => {
    const s = str(x)?.trim();
    return s && /^https?:\/\//i.test(s) ? s : undefined;
};
const tt = (x: unknown): string | undefined => {
    const s = str(x);
    return s && /^tt\d+$/.test(s) ? s : undefined;
};
const objects = (x: unknown, max: number): Obj[] => (Array.isArray(x) ? x.filter(isObj).slice(0, max) : []);

/** An addon manifest, or null when it isn't one (e.g. a site's PWA manifest). */
export function parseManifest(json: unknown, base: string): Manifest | null {
    if (!isObj(json) || typeof json.id !== 'string' || typeof json.name !== 'string' || !Array.isArray(json.resources)) {
        return null;
    }
    const resources: ResourceSpec[] = [];
    for (const r of json.resources) {
        if (typeof r === 'string') {
            resources.push({ name: r });
        } else if (isObj(r) && typeof r.name === 'string') {
            resources.push({
                name: r.name,
                ...(Array.isArray(r.types) && { types: strs(r.types) }),
                ...(Array.isArray(r.idPrefixes) && { idPrefixes: strs(r.idPrefixes) }),
            });
        }
    }
    const hints = isObj(json.behaviorHints) ? json.behaviorHints : {};
    return {
        id: json.id,
        name: json.name,
        version: str(json.version) ?? '',
        description: str(json.description) ?? '',
        resources,
        types: strs(json.types),
        ...(Array.isArray(json.idPrefixes) && { idPrefixes: strs(json.idPrefixes) }),
        catalogs: objects(json.catalogs, MAX_ITEMS).flatMap(parseCatalog),
        logo: resolveAsset(base, json.logo),
        background: resolveAsset(base, json.background),
        adult: hints.adult === true,
        configurable: hints.configurable === true,
        configurationRequired: hints.configurationRequired === true,
    };
}

function parseCatalog(c: Obj): Catalog[] {
    const type = str(c.type);
    const id = str(c.id);
    if (!type || !id) { return []; }
    const required = strs(c.extraRequired);
    // `extra` is current; `extraSupported`/`extraRequired` are the old way (both appear in Cinemeta).
    const extra: CatalogExtra[] = Array.isArray(c.extra)
        ? objects(c.extra, 50).flatMap(e => {
              const name = str(e.name);
              if (!name) { return []; }
              const options = strs(e.options);
              return [{
                  name,
                  isRequired: e.isRequired === true || required.includes(name),
                  ...(options.length && { options }),
              }];
          })
        : strs(c.extraSupported).map(name => ({ name, isRequired: required.includes(name) }));
    return [{ type, id, name: str(c.name) ?? id, extra }];
}

const SHAPES: PosterShape[] = ['poster', 'square', 'landscape'];

/** One item of a row; null without id, type or name. */
export function parseMetaPreview(m: unknown): MetaPreview | null {
    if (!isObj(m)) { return null; }
    const id = str(m.id);
    const type = str(m.type);
    const name = str(m.name);
    if (!id || !type || !name) { return null; }
    const genres = strs(m.genres);
    return {
        id,
        type,
        name,
        poster: web(m.poster),
        posterShape: SHAPES.includes(m.posterShape as PosterShape) ? (m.posterShape as PosterShape) : 'poster',
        releaseInfo: str(m.releaseInfo) ?? (num(m.releaseInfo) !== undefined ? String(m.releaseInfo) : undefined),
        imdbRating: str(m.imdbRating) ?? (num(m.imdbRating) !== undefined ? String(m.imdbRating) : undefined),
        genres: genres.length ? genres : strs(m.genre),
        description: str(m.description),
        background: web(m.background),
        logo: web(m.logo),
        imdbId: tt(m.imdb_id),
    };
}

export function parseMetas(json: unknown): MetaPreview[] {
    if (!isObj(json)) { return []; }
    return objects(json.metas, MAX_ITEMS).flatMap(m => parseMetaPreview(m) ?? []);
}

/** A title page; null for `{ meta: {} }` (not found) or anything unreadable. */
export function parseMeta(json: unknown): Meta | null {
    const m = isObj(json) && isObj(json.meta) ? json.meta : null;
    const preview = m && parseMetaPreview(m);
    if (!m || !preview) { return null; }
    const hints = isObj(m.behaviorHints) ? m.behaviorHints : {};
    return {
        ...preview,
        released: str(m.released),
        runtime: str(m.runtime),
        links: objects(m.links, 200).flatMap((l): MetaLink[] => {
            const url = str(l.url);
            return url ? [{ name: str(l.name) ?? '', category: str(l.category) ?? '', url }] : [];
        }),
        videos: objects(m.videos, MAX_VIDEOS).flatMap(parseVideo),
        defaultVideoId: str(hints.defaultVideoId),
    };
}

function parseVideo(v: Obj): Video[] {
    const id = str(v.id);
    if (!id) { return []; }
    return [{
        id,
        title: str(v.title) ?? str(v.name) ?? '',
        season: num(v.season),
        // Cinemeta sends `number` beside `episode`; older addons only `number`.
        episode: num(v.episode) ?? num(v.number),
        released: str(v.released),
        thumbnail: web(v.thumbnail),
        overview: str(v.overview) ?? str(v.description),
        ...(Array.isArray(v.streams) && { streams: parseStreams({ streams: v.streams }) }),
        imdbId: tt(v.imdb_id),
        imdbSeason: num(v.imdbSeason),
        imdbEpisode: num(v.imdbEpisode),
    }];
}

export function parseStream(s: Obj): Stream {
    const hints = isObj(s.behaviorHints) ? s.behaviorHints : {};
    const proxy = isObj(hints.proxyHeaders) && isObj(hints.proxyHeaders.request) ? hints.proxyHeaders.request : null;
    const headers = proxy
        ? Object.fromEntries(Object.entries(proxy).filter((e): e is [string, string] => typeof e[1] === 'string'))
        : {};
    const url = str(s.url);
    const externalUrl = str(s.externalUrl);
    return {
        kind: url ? 'url' : externalUrl ? 'external' : 'other',
        url,
        externalUrl,
        androidTvUrl: str(s.androidTvUrl),
        name: str(s.name),
        description: str(s.description) ?? str(s.title),
        subtitles: parseSubtitleList(s.subtitles),
        ...(Object.keys(headers).length && { headers }),
        bingeGroup: str(hints.bingeGroup),
        filename: str(hints.filename),
        videoSize: num(hints.videoSize),
        videoHash: str(hints.videoHash),
    };
}

export function parseStreams(json: unknown): Stream[] {
    return isObj(json) ? objects(json.streams, MAX_ITEMS).map(parseStream) : [];
}

function parseSubtitleList(x: unknown): Subtitle[] {
    return objects(x, MAX_ITEMS).flatMap(s => {
        const url = web(s.url);
        if (!url) { return []; }
        const id = str(s.id) ?? (num(s.id) !== undefined ? String(s.id) : url);
        return [{ id, url, lang: str(s.lang) ?? '', label: str(s.label) }];
    });
}

export function parseSubtitles(json: unknown): Subtitle[] {
    return isObj(json) ? parseSubtitleList(json.subtitles) : [];
}

const MIN_CACHE = 5 * 60_000;
const MAX_CACHE = 24 * 60 * 60_000;

/** How long to keep a catalogue/meta answer, in ms (3.6): `cacheMaxAge`, else 1 h, kept in 5 min–24 h. */
export function cacheMs(json: unknown): number {
    const s = isObj(json) ? num(json.cacheMaxAge) : undefined;
    return s === undefined ? 60 * 60_000 : Math.min(MAX_CACHE, Math.max(MIN_CACHE, s * 1000));
}

const TYPE_LABELS: Record<string, string> = {
    movie: 'Movies', series: 'Series', anime: 'Anime', channel: 'Channels', tv: 'TV',
};

/** Any type string as a label: known ones by name, others with the first letter capitalised. */
export function typeLabel(type: string): string {
    return TYPE_LABELS[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
}

// The addon engine (docs/addons.md 5): add, rows, pages, title details, sources, subtitles.
import { short, trace } from '@/utils/trace';
import { activeAddons, useAddonStore } from '@/store/addonStore';
import { AddonError, getJson, TIMEOUTS } from './http';
import { cacheMs, parseManifest, parseMeta, parseMetas, parseStreams, parseSubtitles } from './parse';
import { discoverRows, handles, needsSetup, nextSkip, searchRows, takePage, targets } from './route';
import { autoPick, type Answer } from './play';
import type { RankContext } from './rank';
import { readLabels, type LastUsed, type Source } from './streams';
import type { ActiveAddon, Manifest, Meta, MetaPreview, Row, Stream, Subtitle, Video } from './types';
import { baseOf, hostOf, normalizeLink, resourceUrl } from './url';

/** A source picked without asking, and every answer so far (its fallbacks come from them). */
export interface Picked { source: Source; answers: Answer[] }

/** The addons' answers so far for the source a pick started ([AddonService.pick]): kept up to date as
 *  the slower ones answer, so a pick that fails fast still finds the backups answered by then. */
let late: { url: string; answers: Answer[] } | undefined;
/** What all the addons answered for this picked link, if they have; its backups are worked out from these. */
export const allAnswers = (url: string) => (late?.url === url ? late.answers : undefined);
const lateListeners = new Set<() => void>();
/** Called as each slower addon answers for the pick. */
export function onAnswers(fn: () => void): () => void {
    lateListeners.add(fn);
    return () => { lateListeners.delete(fn); };
}
function setLate(next: { url: string; answers: Answer[] }) {
    late = next;
    lateListeners.forEach(f => f());
}

export type Preview =
    | {
          /** ok: Install. needsSetup: S2c. adultBlocked: S2d. already: nothing to do. replace: same addon, new link. */
          status: 'ok' | 'needsSetup' | 'adultBlocked' | 'already' | 'replace';
          url: string;
          host: string;
          manifest: Manifest;
      }
    | { status: 'invalid' | 'legacy' | 'notManifest' | 'unreachable' };

const DAY = 24 * 60 * 60_000;

// A dead addon is not asked again for 10 minutes (in memory); Retry ([AddonService.retryAddon]) skips the wait.
const FAIL_MS = 10 * 60_000;
const failed = new Map<string, { at: number; error: AddonError }>();
const failedAt = new Map<string, number>();
const recentlyFailed = (id: string, what: string) => Date.now() - (failedAt.get(`${what}:${id}`) ?? 0) < FAIL_MS;
const MAX_MANIFEST = 1024 * 1024;

// Catalogue pages and metas, in memory (5.6). Streams are never cached: debrid links expire.
const cache = new Map<string, { until: number; value: unknown }>();
const CACHE_ENTRIES = 300;

async function cachedJson(url: string, base: string, timeoutMs: number, signal?: AbortSignal) {
    const hit = cache.get(url);
    if (hit && hit.until > Date.now()) { return hit.value; }
    const value = await getJson(url, { timeoutMs, signal, base });
    cache.delete(url);
    cache.set(url, { until: Date.now() + cacheMs(value), value });
    if (cache.size > CACHE_ENTRIES) { cache.delete(cache.keys().next().value!); }
    return value;
}

async function active(): Promise<ActiveAddon[]> {
    await useAddonStore.getState().unlock();
    return activeAddons();
}

const addonById = async (id: string) => (await active()).find(a => a.id === id);

async function fetchManifest(url: string, signal?: AbortSignal): Promise<Manifest | 'notManifest' | 'unreachable'> {
    try {
        const json = await getJson(url, { timeoutMs: TIMEOUTS.manifest, signal, base: baseOf(url), maxBytes: MAX_MANIFEST });
        return parseManifest(json, baseOf(url)) ?? 'notManifest';
    } catch (e) {
        if (!(e instanceof AddonError)) { throw e; }
        return e.kind === 'notJson' || e.kind === 'tooBig' ? 'notManifest' : 'unreachable';
    }
}

export interface PageExtra {
    skip?: number;
    genre?: string;
    search?: string;
}

export interface Pager {
    /** The next page's new items; null once the row has ended. */
    next(signal?: AbortSignal): Promise<MetaPreview[] | null>;
}

export const AddonService = {
    /** Reads a pasted/shared link and says what Add should show (5.1). */
    async preview(input: string, signal?: AbortSignal): Promise<Preview> {
        const link = normalizeLink(input);
        if ('error' in link) { return { status: link.error }; }
        const manifest = await fetchManifest(link.url, signal);
        if (typeof manifest === 'string') { return { status: manifest }; }
        const store = useAddonStore.getState();
        await store.unlock();
        const installed = store.addons.find(a => a.id === manifest.id);
        const status = manifest.adult && !useAddonStore.getState().allowAdult ? 'adultBlocked'
            : needsSetup(manifest) ? 'needsSetup'
            : !installed ? 'ok'
            : useAddonStore.getState().urls[installed.id] === link.url ? 'already'
            : 'replace';
        return { status, url: link.url, host: hostOf(link.url), manifest };
    },

    /** Installs a preview the user accepted (ok or replace). */
    async install(p: Preview): Promise<void> {
        if (p.status !== 'ok' && p.status !== 'replace') { throw new Error(`can't install: ${p.status}`); }
        await useAddonStore.getState().add(p.url, p.manifest);
    },

    /** Refetches manifests older than a day (all with `force`); a failed fetch keeps the old copy. */
    async refreshManifests(force = false): Promise<void> {
        const store = useAddonStore.getState();
        await store.unlock();
        const { addons, urls } = useAddonStore.getState();
        await Promise.all(addons
            .filter(a => urls[a.id] && (force || (Date.now() - a.fetchedAt > DAY && !recentlyFailed(a.id, 'manifest'))))
            .map(async a => {
                const m = await fetchManifest(urls[a.id]).catch(() => null);
                if (m && typeof m !== 'string' && m.id === a.id) { store.updateManifest(a.id, m); }
                else { failedAt.set(`manifest:${a.id}`, Date.now()); }
            }));
    },

    /** The user asked again (Retry): forget that this addon failed, so it is tried at once. */
    retryAddon(id: string): void {
        failedAt.delete(`manifest:${id}`);
        failed.delete(id);
    },

    async rows(): Promise<Row[]> {
        return discoverRows(await active());
    },

    async page(row: Row, extra: PageExtra = {}, signal?: AbortSignal): Promise<MetaPreview[]> {
        const addon = await addonById(row.addonId);
        if (!addon) { return []; }
        const url = resourceUrl(addon.base, 'catalog', row.catalog.type, row.catalog.id, { ...extra });
        const bad = failed.get(addon.id);
        if (bad && Date.now() - bad.at < FAIL_MS) { throw bad.error; }
        try {
            return parseMetas(await cachedJson(url, addon.base, TIMEOUTS.catalog, signal));
        } catch (e) {
            // Only a dead host is remembered; one catalogue's bad answer is that catalogue's problem (2026-12-18).
            if (e instanceof AddonError && (e.kind === 'network' || e.kind === 'timeout')) { failed.set(addon.id, { at: Date.now(), error: e }); }
            throw e;
        }
    },

    /** Endless paging for a row or See all (5.4); `genre` picks one of the catalogue's genres. */
    pager(row: Row, genre?: string): Pager {
        const seen = new Set<string>();
        let pages = 0;
        let received = 0;
        let ended = false;
        return {
            async next(signal) {
                const skip = nextSkip(row.catalog, pages, received);
                if (ended || skip === null) { return null; }
                const items = await AddonService.page(row, { genre, skip }, signal);
                pages += 1;
                received += items.length;
                const { fresh, end } = takePage(seen, items);
                ended = end;
                return end ? null : fresh;
            },
        };
    },

    /** One result per searchable catalogue, in order, as each answers (S4c). */
    async search(
        query: string,
        onRow: (r: { row: Row; items: MetaPreview[] } | { row: Row; error: true }) => void,
        signal?: AbortSignal,
    ): Promise<void> {
        const rows = searchRows(await active());
        await Promise.all(rows.map(row => AddonService.page(row, { search: query }, signal).then(
            items => onRow({ row, items }),
            e => { if (signal?.aborted) { throw e; } onRow({ row, error: true }); })));
    },

    /** Title details: the first addon (user order) with an answer wins; null if none (5.3). */
    async meta(type: string, id: string, signal?: AbortSignal): Promise<{ meta: Meta; addonId: string } | null> {
        // A series answer without episodes (a catalog addon's thin copy) yields to a later addon's
        // full one; it's still used when no addon has episodes.
        let thin: { meta: Meta; addonId: string } | null = null;
        for (const addon of (await active()).filter(a => handles(a.manifest, 'meta', type, id))) {
            try {
                const json = await cachedJson(resourceUrl(addon.base, 'meta', type, id), addon.base, TIMEOUTS.meta, signal);
                const meta = parseMeta(json);
                if (meta && (type !== 'series' || meta.videos.length > 0)) { return { meta, addonId: addon.id }; }
                if (meta) { thin ??= { meta, addonId: addon.id }; }
            } catch (e) {
                if (signal?.aborted) { throw e; }
            }
        }
        return thin;
    },

    /**
     * Sources from every addon at once; `onAddon` per addon as it answers (S6). A video that
     * carries its own sources asks no addon. `onStart` first names who will be asked, in user
     * order (S6b's spinners); `only` asks just that addon (Retry).
     */
    async streams(
        type: string,
        videoId: string,
        o: {
            meta?: Meta | MetaPreview;
            video?: Video;
            metaAddonId?: string;
            only?: string;
            onStart?: (addons: { addonId: string; addonName: string }[]) => void;
        },
        onAddon: (r: { addonId: string; addonName: string; streams: Stream[] } | { addonId: string; addonName: string; error: true }) => void,
        signal?: AbortSignal,
    ): Promise<void> {
        const addons = await active();
        if (o.video?.streams?.length) {
            const owner = { addonId: o.metaAddonId ?? '', addonName: addons.find(a => a.id === o.metaAddonId)?.manifest.name ?? '' };
            o.onStart?.([owner]);
            onAddon({ ...owner, streams: o.video.streams });
            return;
        }
        const asked = targets(addons, 'stream', type, videoId, o.meta, o.video).filter(t => !o.only || t.addon.id === o.only);
        o.onStart?.(asked.map(({ addon }) => ({ addonId: addon.id, addonName: addon.manifest.name })));
        const t0 = Date.now();
        trace('addons', `asking ${asked.map(a => a.addon.manifest.name).join(', ')} for ${type} ${videoId}`);
        await Promise.all(asked.map(({ addon, id }) =>
            // Never from the phone's web cache: HdHub allows 4 h, and its links expire sooner (2026-12-08).
            getJson(resourceUrl(addon.base, 'stream', type, id), { timeoutMs: TIMEOUTS.stream, signal, base: addon.base, fresh: true }).then(
                json => {
                    const streams = parseStreams(json);
                    trace('addons', `${addon.manifest.name} answered ${streams.length} sources in ${Date.now() - t0}ms`);
                    onAddon({ addonId: addon.id, addonName: addon.manifest.name, streams });
                },
                e => {
                    if (signal?.aborted) { throw e; }
                    trace('addons', `${addon.manifest.name} FAILED after ${Date.now() - t0}ms: ${String(e)}`);
                    onAddon({ addonId: addon.id, addonName: addon.manifest.name, error: true });
                })));
    },

    /** One addon's sources asked again (a refused link is often only old); [] if it fails. */
    async fresh(type: string, metaId: string, videoId: string, addonId: string, signal?: AbortSignal): Promise<Stream[]> {
        let out: Stream[] = [];
        // The title's details (kept in memory): an addon reached through an IMDb bridge (Kitsu, TMDB
        // ids) is asked by the bridged id, as the first time.
        const found = await AddonService.meta(type, metaId, signal).catch(() => null);
        const video = found?.meta.videos?.find(v => v.id === videoId);
        await AddonService.streams(type, videoId, { only: addonId, meta: found?.meta, video, metaAddonId: found?.addonId }, r => { if ('streams' in r) { out = r.streams; } }, signal);
        return out;
    },

    /**
     * The source to play without showing the list (next episode, 8.2): last time's (same
     * `bingeGroup`, else same addon and quality) as soon as its addon answers, else the only one.
     * Null: let the user choose.
     */
    pick(meta: Meta | MetaPreview, video: Video | undefined, last: LastUsed | undefined, metaAddonId?: string, signal?: AbortSignal, ctx?: RankContext): Promise<Picked | null> {
        let answers: Answer[] = [];
        let picked: Source | undefined;
        // Leaving once it has picked doesn't stop the slower addons: their sources are the backups.
        const own = new AbortController();
        signal?.addEventListener('abort', () => { if (!picked) { own.abort(); } }, { once: true });
        // Labels read in slices first ([readLabels]), as on the title page: it runs under a playing video.
        const reads: Promise<void>[] = [];
        return new Promise(resolve => {
            AddonService.streams(meta.type, video?.id ?? meta.id, {
                meta, video, metaAddonId,
                onStart: asked => { answers = asked.map(a => ({ ...a, state: 'loading' })); },
            }, r => { reads.push(('error' in r ? Promise.resolve() : readLabels(r.addonId, r.addonName, r.streams)).then(() => {
                if (own.signal.aborted) { return; }
                answers = answers.map(a => (a.addonId !== r.addonId ? a : 'error' in r ? { ...r, state: 'error' } : { ...r, state: 'done' }));
                if (picked) { setLate({ url: picked.stream.url!, answers }); }
                const p = picked ?? autoPick(answers, last, true, ctx);
                if (p && !picked) {
                    trace('play', `resume pick: ${p.addonName} ${p.quality} ${short(p.stream.url)} (last time: ${last?.addonId ?? '-'} ${last?.bingeGroup ?? last?.quality ?? ''}); ${answers.filter(a => a.state === 'loading').length} addons still answering`);
                    picked = p; setLate({ url: p.stream.url!, answers }); resolve({ source: p, answers });
                }
            })); }, own.signal).then(() => Promise.all(reads)).then(() => {
                const p = picked ?? autoPick(answers, last, true, ctx);
                if (p) { setLate({ url: p.stream.url!, answers }); trace('play', `all addons answered for the pick: ${answers.map(a => `${a.addonName}=${a.state}`).join(' ')}`); }
                if (!p) { trace('play', 'resume pick: last source not found, showing the list'); }
                resolve(p && { source: p, answers });
            }, () => resolve(null));
        });
    },

    /** Subtitles from every subtitles addon, merged; addons that fail are left out (8.3). */
    async subtitles(
        type: string,
        videoId: string,
        o: { meta?: Meta | MetaPreview; video?: Video; filename?: string; videoSize?: number; videoHash?: string } = {},
        signal?: AbortSignal,
    ): Promise<(Subtitle & { addonId: string; addonName: string })[]> {
        const extra = { videoHash: o.videoHash, videoSize: o.videoSize, filename: o.filename };
        const lists = await Promise.all(targets(await active(), 'subtitles', type, videoId, o.meta, o.video).map(({ addon, id }) =>
            getJson(resourceUrl(addon.base, 'subtitles', type, id, extra), { timeoutMs: TIMEOUTS.subtitles, signal, base: addon.base })
                .then(json => parseSubtitles(json).map(s => ({ ...s, addonId: addon.id, addonName: addon.manifest.name })))
                .catch(e => { if (signal?.aborted) { throw e; } return []; })));
        return lists.flat();
    },
};

/** Tests only. */
export const clearAddonCache = () => cache.clear();

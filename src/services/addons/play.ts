// Playing addon titles (docs/addons.md 8.1, 8.2, 8.4, S5, S6, S6b): history keys, episode order,
// the title page's main button, the source sheet's states and what plays without asking. Pure.
import type { VideoHistoryEntry } from '@/types';
import { getResumablePosition, isFinished } from '@/utils/playbackResume';
import { rankSources, type RankContext } from './rank';
import { imdbIdOf } from './route';
import { buildSources, lastUsedIndex, type LastUsed, type Source } from './streams';
import type { AddonPlayContext, Meta, MetaPreview, Stream, Video } from './types';

// ---------------------------------------------------------------------------
// History (8.4): addon plays are kept by title and video, never by the source's link.

const SCHEME = 'addon://';

export const historyKey = (type: string, videoId: string) => `${SCHEME}${type}/${encodeURIComponent(videoId)}`;
export const isAddonKey = (path: string) => path.startsWith(SCHEME);

export function parseHistoryKey(path: string): { type: string; videoId: string } | null {
    const m = /^addon:\/\/([^/]+)\/(.+)$/.exec(path);
    if (!m) { return null; }
    try {
        return { type: m[1], videoId: decodeURIComponent(m[2]) };
    } catch {
        return null;
    }
}

/** What history keeps of a play: no subtitles or file details, which belong to that one source. */
export function storedContext(a: AddonPlayContext): AddonPlayContext {
    const kept = { ...a };
    delete kept.subtitles;
    delete kept.filename;
    delete kept.videoSize;
    delete kept.videoHash;
    delete kept.fallback;
    return kept;
}

// ---------------------------------------------------------------------------
// Titles and episodes (3.3).

type AnyMeta = Meta | MetaPreview;
const videosOf = (meta: AnyMeta): Video[] => ('videos' in meta ? meta.videos : []);

/** A live TV channel (8.6): played by its own id; its `videos` are a programme guide, ignored. */
export const isChannel = (meta: { type: string }) => meta.type === 'tv';

/** One video: a channel, no episodes, or `defaultVideoId` (the title page acts like a film). */
export const isFilm = (meta: AnyMeta) =>
    isChannel(meta) || videosOf(meta).length === 0 || !!('defaultVideoId' in meta && meta.defaultVideoId);
export const filmVideoId = (meta: AnyMeta) => (!isChannel(meta) && 'defaultVideoId' in meta && meta.defaultVideoId) || meta.id;

/** A video without a season number is in season 1. */
export const seasonOf = (v: Video) => v.season ?? 1;

/** Seasons in order, "Specials" (season 0) last. */
export function seasons(meta: AnyMeta): number[] {
    const all = [...new Set(videosOf(meta).map(seasonOf))].sort((a, b) => a - b);
    return all[0] === 0 ? [...all.slice(1), 0] : all;
}

export const seasonLabel = (s: number) => (s === 0 ? 'Specials' : `Season ${s}`);

const byEpisode = (a: Video, b: Video) => seasonOf(a) - seasonOf(b) || (a.episode ?? 0) - (b.episode ?? 0);

export const seasonEpisodes = (meta: AnyMeta, season: number) =>
    videosOf(meta).filter(v => seasonOf(v) === season).sort(byEpisode);

/** Episodes in watching order: every season but Specials, by season then episode (8.2). */
export const watchOrder = (meta: AnyMeta) => videosOf(meta).filter(v => seasonOf(v) !== 0).sort(byEpisode);

/** The episode after this one; none after the last, or after a special. */
export function nextVideo(meta: AnyMeta, videoId: string): Video | undefined {
    const list = watchOrder(meta);
    const at = list.findIndex(v => v.id === videoId);
    return at < 0 ? undefined : list[at + 1];
}

/** `S1 E2`, else the episode's own title. */
export const episodeLabel = (v: Video) =>
    v.episode !== undefined ? `S${seasonOf(v)} E${v.episode}` : v.title;

const pad = (n: number) => String(n).padStart(2, '0');

/** The player's name: the player and Recents read `S01E02` back as "S1 E2". */
export function playName(meta: AnyMeta, video?: Video): string {
    if (!video || isFilm(meta)) { return meta.name; }
    return video.episode !== undefined
        ? `${meta.name} S${pad(seasonOf(video))}E${pad(video.episode)}`
        : `${meta.name} - ${video.title}`;
}

/** The video a play of this title means: the episode, else the film itself. */
export const videoIdOf = (meta: AnyMeta, video?: Video) => video?.id ?? filmVideoId(meta);

/** VideoPlayer's params for a source (8.1); `fallback`: a channel's other feeds, in order (8.6). */
export function playerParams(meta: AnyMeta, video: Video | undefined, source: Source, fallback?: Source[]) {
    const { stream } = source;
    const addon: AddonPlayContext = {
        addonId: source.addonId,
        type: meta.type,
        metaId: meta.id,
        videoId: videoIdOf(meta, video),
        title: meta.name,
        poster: meta.poster ?? meta.background,
        season: video?.season,
        episode: video?.episode,
        bingeGroup: stream.bingeGroup,
        quality: source.quality,
        releaseGroup: source.releaseGroup,
        subtitles: stream.subtitles.length ? stream.subtitles : undefined,
        filename: stream.filename,
        videoSize: stream.videoSize,
        videoHash: stream.videoHash,
        fallback: fallback?.map(f => ({
            url: f.stream.url!, headers: f.stream.headers, addonId: f.addonId,
            quality: f.quality, bingeGroup: f.stream.bingeGroup,
        })),
    };
    return {
        videoPath: stream.url!,
        videoName: playName(meta, video),
        cleanTitle: meta.name,
        imdbId: imdbIdOf(meta),
        playMode: 'normal' as const,
        external: stream.headers ? { headers: stream.headers } : undefined,
        addon,
    };
}

// ---------------------------------------------------------------------------
// What history says about a title.

const entriesOf = (entries: VideoHistoryEntry[], meta: AnyMeta) =>
    entries.filter(e => isAddonKey(e.videoPath) && e.addon?.metaId === meta.id && e.addon.type === meta.type);

const latest = (entries: VideoHistoryEntry[]) =>
    entries.reduce<VideoHistoryEntry | undefined>((a, e) => (!a || e.lastWatchedTime > a.lastWatchedTime ? e : a), undefined);

/** Last time's source for this title, any episode: its addon, `bingeGroup` and quality (5.5). */
export function lastUsedFor(entries: VideoHistoryEntry[], meta: AnyMeta): LastUsed | undefined {
    const e = latest(entriesOf(entries, meta).filter(x => x.addon?.addonId));
    return e?.addon && { addonId: e.addon.addonId, bingeGroup: e.addon.bingeGroup, quality: e.addon.quality };
}

/** S5's main button: Play (film), Resume S1 E2, or Play the next / first episode. Null: nothing to play. */
export function mainAction(meta: AnyMeta, entries: VideoHistoryEntry[]): { label: string; videoId: string } | null {
    const mine = entriesOf(entries, meta);
    if (isFilm(meta)) {
        const id = filmVideoId(meta);
        const e = mine.find(x => x.addon?.videoId === id);
        return { label: e && getResumablePosition(e.lastPausedPosition, e.duration) !== null ? 'Resume' : 'Play', videoId: id };
    }
    const order = watchOrder(meta);
    const all = order.length ? order : seasonEpisodes(meta, 0);
    if (!all.length) { return null; }
    const last = latest(mine.filter(x => all.some(v => v.id === x.addon?.videoId)));
    const at = last && all.find(v => v.id === last.addon!.videoId)!;
    if (last && at && getResumablePosition(last.lastPausedPosition, last.duration) !== null) {
        return { label: `Resume ${episodeLabel(at)}`, videoId: at.id };
    }
    const next = last && at && isFinished(last.lastPausedPosition, last.duration) ? nextVideo(meta, at.id) ?? at : at ?? all[0];
    return { label: `Play ${episodeLabel(next)}`, videoId: next.id };
}

/** "Save for later" (8.4) keeps the title itself: a film's video, a show's own id. */
export const savedKey = (meta: AnyMeta) => historyKey(meta.type, isFilm(meta) ? filmVideoId(meta) : meta.id);

/** Discover's Continue watching: one entry per title, newest first; finished films and channels drop out. */
export function continueWatching(entries: VideoHistoryEntry[]): VideoHistoryEntry[] {
    const seen = new Set<string>();
    return [...entries]
        .filter(e => isAddonKey(e.videoPath) && e.addon && !isChannel(e.addon))
        .sort((a, b) => b.lastWatchedTime - a.lastWatchedTime)
        .filter(e => {
            const k = `${e.addon!.type}/${e.addon!.metaId}`;
            return !seen.has(k) && !!seen.add(k);
        })
        .filter(e => e.saved || !(e.addon!.videoId === e.addon!.metaId && isFinished(e.lastPausedPosition, e.duration)));
}

/**
 * Where opening a history entry goes: the title page, which picks a source and resumes when
 * there's a place to resume. A channel always plays (live, 8.6).
 */
export function titleRoute(e: VideoHistoryEntry & { addon: AddonPlayContext }, at = Date.now()) {
    const a = e.addon;
    const channel = isChannel(a);
    const preview: MetaPreview = {
        id: a.metaId, type: a.type, name: a.title, poster: a.poster, posterShape: channel ? 'square' : 'poster', genres: [],
    };
    const resume = channel || getResumablePosition(e.lastPausedPosition, e.duration) !== null;
    return { type: a.type, id: a.metaId, preview, sheet: resume ? { videoId: a.videoId, auto: true, at } : undefined };
}

// ---------------------------------------------------------------------------
// The source sheet (S6, S6b).

export type Answer = { addonId: string; addonName: string } & (
    | { state: 'loading' }
    | { state: 'error' }
    | { state: 'done'; streams: Stream[] }
);

const done = (answers: Answer[]) =>
    answers.flatMap(a => (a.state === 'done' ? [{ addonId: a.addonId, addonName: a.addonName, streams: a.streams }] : []));

export interface SheetView {
    /** "All (4)" and one per addon with sources; empty unless two or more addons have some. */
    chips: { addonId: string | null; label: string }[];
    /** The chip in force: null (All) when the chosen addon has no chip any more. */
    filter: string | null;
    /** Addons still answering or that failed, in user order. */
    status: Answer[];
    /** Sources by addon, user order; only the chosen addon's with a filter. */
    groups: { addonId: string; addonName: string; sources: Source[] }[];
    external: Source[];
    /** The Last used source's link, if one matches. */
    lastUrl?: string;
    loading: boolean;
    /** Every addon answered or failed and nothing can be played or opened. */
    nothing: boolean;
}

export function sheetView(answers: Answer[], filter: string | null, last?: LastUsed): SheetView {
    const { play, external } = buildSources(done(answers));
    const counts = answers
        .map(a => ({ addonId: a.addonId, label: a.addonName, n: play.filter(s => s.addonId === a.addonId).length }))
        .filter(c => c.n > 0);
    const chips = counts.length < 2 ? [] : [
        { addonId: null, label: `All (${play.length})` },
        ...counts.map(c => ({ addonId: c.addonId, label: `${c.label} (${c.n})` })),
    ];
    const shownFilter = chips.some(c => c.addonId === filter) ? filter : null;
    const groups = counts
        .filter(c => !shownFilter || c.addonId === shownFilter)
        .map(c => ({ addonId: c.addonId, addonName: c.label, sources: play.filter(s => s.addonId === c.addonId) }));
    const loading = answers.some(a => a.state === 'loading');
    const i = lastUsedIndex(play, last);
    return {
        chips,
        filter: shownFilter,
        status: answers.filter(a => a.state !== 'done'),
        groups,
        external,
        lastUrl: i >= 0 ? play[i].stream.url : undefined,
        loading,
        nothing: !loading && play.length === 0 && external.length === 0,
    };
}

/**
 * The source to play without asking, or null to show the list:
 * - `auto` (resume, next episode): last time's source once its addon answers (same `bingeGroup`,
 *   else same addon and quality);
 * - always: the only playable source, once every addon answered (S6).
 */
export function autoPick(answers: Answer[], last: LastUsed | undefined, auto: boolean): Source | null {
    const { play, external } = buildSources(done(answers));
    if (auto) {
        const i = lastUsedIndex(play, last);
        if (i >= 0) { return play[i]; }
    }
    const settled = answers.length > 0 && answers.every(a => a.state !== 'loading');
    return settled && play.length === 1 && external.length === 0 ? play[0] : null;
}

/** The link an "Open in another app" source opens: the addon's TV intent on a TV, else the web link. */
export function externalLink(s: Stream, tv: boolean): string | undefined {
    const link = (tv && s.androidTvUrl) || s.externalUrl;
    return link && /^(https?|intent):/i.test(link) ? link : undefined;
}

/**
 * A film's Play (S5), once one addon has answered: the top-ranked source (docs/ux-overhaul.md §4:
 * "worked here before" replaces plain "last used"). If the checks rule every source out (all not
 * ready, all too heavy), the addons' first one: the user pressed Play.
 */
export function bestSource(answers: Answer[], ctx: RankContext = {}): Source | null {
    const { play } = buildSources(done(answers));
    return rankSources(play, ctx).ranked[0] ?? play[0] ?? null;
}

/** A channel's feeds to try when `source` fails (8.6): the rest in list order, wrapping; none if it's the only one. */
export function nextFeed(answers: Answer[], source: Source): Source[] | undefined {
    const { play } = buildSources(done(answers));
    const at = play.findIndex(s => s.stream.url === source.stream.url);
    const rest = [...play.slice(at + 1), ...play.slice(0, Math.max(at, 0))].filter(s => s.stream.url !== source.stream.url);
    return rest.length ? rest : undefined;
}

/** The player's params for the next fallback feed; it carries the ones still untried, so each is tried once. */
export function fallbackParams<P extends { videoPath: string; external?: { headers?: Record<string, string> }; addon?: AddonPlayContext }>(p: P): P | null {
    const [f, ...rest] = p.addon?.fallback ?? [];
    if (!f || !p.addon) { return null; }
    return {
        ...p,
        videoPath: f.url,
        external: f.headers ? { headers: f.headers } : undefined,
        addon: { ...p.addon, addonId: f.addonId, quality: f.quality, bingeGroup: f.bingeGroup, fallback: rest.length ? rest : undefined },
    };
}

/** Director and cast from the title's links, as lines for the page. */
export function credits(meta: AnyMeta): { director?: string; cast?: string } {
    const names = (category: string, max: number) => {
        const list = ('links' in meta ? meta.links : []).filter(l => l.category === category).map(l => l.name);
        return list.length ? [...new Set(list)].slice(0, max).join(', ') : undefined;
    };
    return { director: names('director', 3), cast: names('actor', 6) };
}

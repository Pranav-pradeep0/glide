// Playing addon titles (docs/addons.md 8.1, 8.2, 8.4, S5, S6, S6b): history keys, episode order,
// the title page's main button, the source sheet's states and what plays without asking. Pure.
import { mbps, short, trace, traceChange } from '@/utils/trace';
import type { VideoHistoryEntry } from '@/types';
import { clockTime, formatFileSize } from '@/utils/formatUtils';
import { hashPath } from '@/utils/hashPath';
import { getResumablePosition, isFinished, minutesLeft, resumeProgress } from '@/utils/playbackResume';
import { aboveScreen, ASSUMED_SPEED, dead, expiresAt, fitOf, LEVELS, NO_INDEX, PHONE_ROWS, rankSources, startsInTime, withFacts, type LinkCheck, type RankContext } from './rank';
import { imdbIdOf } from './route';
import { buildSources, lastUsedIndex, type LastUsed, type Source } from './streams';
import type { AddonPlayContext, FailReason, FallbackSource, Meta, MetaPreview, SourceFields, Stream, Video } from './types';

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
    delete kept.bytes;
    delete kept.format;
    delete kept.tags;
    delete kept.kind;
    delete kept.fallback;
    delete kept.slowServer;
    delete kept.tries;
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

/** What a play takes from its source: a fallback replaces every one of these. */
function sourceFields(source: Source): SourceFields {
    const { stream } = source;
    return {
        addonId: source.addonId,
        addonName: source.addonName,
        bingeGroup: stream.bingeGroup,
        quality: source.quality,
        releaseGroup: source.releaseGroup,
        subtitles: stream.subtitles.length ? stream.subtitles : undefined,
        filename: stream.filename,
        url: stream.url,
        videoSize: stream.videoSize,
        videoHash: stream.videoHash,
        bytes: source.bytes,
        format: [source.quality, source.tags.find(t => t === 'AV1' || t === 'HEVC' || t === 'H.264')].filter(Boolean).join(' ') || undefined,
        tags: source.tags,
        kind: source.kind,
    };
}

/**
 * A source as history remembers it was played: its addon, server and file, since an addon hands out
 * new links each time. No file name: its group and size, else the link itself. A hash, so no link is kept.
 */
export function playedKey(a: Pick<SourceFields, 'addonId' | 'url' | 'filename' | 'quality' | 'releaseGroup' | 'bytes'>): string {
    const file = a.filename ?? (a.releaseGroup && a.bytes ? `${a.quality}|${a.releaseGroup}|${a.bytes}` : undefined);
    return hashPath(`${a.addonId}|${file ? `${a.url?.split('/')[2]}|${file}` : a.url}`);
}

/** How a source was played before for this video (its history entry): last time's, an earlier one, or not. */
export function playedBefore(source: Source, lastPlayed: Source | undefined, entry: VideoHistoryEntry | undefined): 'last' | 'before' | undefined {
    if (!entry?.viewCount) { return undefined; }
    const key = playedKey(sourceFields(source));
    const known = !!entry.played?.includes(key);
    // Last played can be another episode's group: it's this video's only if this video played it.
    if (source.stream.url === lastPlayed?.stream.url && (entry.played?.[0] === key || entry.addon?.url === source.stream.url)) { return 'last'; }
    return known || entry.addon?.url === source.stream.url ? 'before' : undefined;
}

/** At most this many sources are tried, the picked one included, before the list opens (§6). */
export const MAX_TRIES = 3;
/** Fallbacks a player carries: the tries left, plus a few for "switch to a faster source". */
const CARRIED = 5;

/**
 * VideoPlayer's params for a source (8.1); `fallback`: the next ones, best first, tried when it
 * fails to start (docs/ux-overhaul.md §6; a channel's feeds, 8.6).
 */
const backups = (fallback?: Source[]) => ({
    fallback: fallback?.slice(0, CARRIED).map((f): FallbackSource => ({ ...sourceFields(f), url: f.stream.url!, headers: f.stream.headers })),
    tries: fallback?.length ? { n: 1, of: 1 + fallback.length } : undefined,
});

/**
 * A resume or next episode starts as soon as last time's addon answers; the slower addons' sources
 * join its backups once all have answered (`all`). Only for the first source: a later one carries
 * what was left. ponytail: one pick remembered at a time; enough while one play starts at once.
 */
export function withAllBackups<P extends PlayParams>(p: P, all: Answer[] | undefined, ctx: RankContext): P {
    if (!all || !p.addon || (p.addon.tries?.n ?? 1) > 1) { return p; }
    const me = playable(all, ctx).play.find(s => s.stream.url === p.videoPath);
    trace('play', `backups rebuilt from every addon's answer (${all.length} addons)${me ? '' : ': playing link not among them, kept'}`);
    return me ? { ...p, addon: { ...p.addon, ...backups(nextSources(all, me, ctx)) } } : p;
}

export function playerParams(meta: AnyMeta, video: Video | undefined, source: Source, fallback?: Source[]) {
    const { stream } = source;
    const addon: AddonPlayContext = {
        type: meta.type,
        metaId: meta.id,
        videoId: videoIdOf(meta, video),
        title: meta.name,
        runtime: 'runtime' in meta ? meta.runtime : undefined,
        poster: meta.poster ?? meta.background,
        background: video?.thumbnail ?? meta.background,
        season: video?.season,
        episode: video?.episode,
        episodeTitle: video?.title,
        ...sourceFields(source),
        ...backups(fallback),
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
    return e?.addon && { addonId: e.addon.addonId, bingeGroup: e.addon.bingeGroup, quality: e.addon.quality, url: e.addon.url };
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

/**
 * The Resume button (board §12.8): "Resume" with where you are under it ("S1 E2 · 6 min left",
 * "9 min left · from 6:12") and the ring's progress; otherwise S5's Play / Play S1 E3 alone.
 */
export function mainButton(meta: AnyMeta, entries: VideoHistoryEntry[]): { label: string; sub?: string; progress?: number; videoId: string } | null {
    const main = mainAction(meta, entries);
    if (!main) { return null; }
    const e = entriesOf(entries, meta).find(x => x.addon?.videoId === main.videoId);
    const progress = e && resumeProgress(e.lastPausedPosition, e.duration);
    if (!e || progress === undefined) { return main; }
    const left = minutesLeft(e.lastPausedPosition, e.duration)!;
    const sub = isFilm(meta) ? `${left} · from ${clockTime(e.lastPausedPosition)}` : `${main.label.replace(/^Resume /, '')} · ${left}`;
    return { label: 'Resume', sub, progress, videoId: main.videoId };
}

/** "Save for later" (8.4) keeps the title itself: a film's video, a show's own id. */
export const savedKey = (meta: AnyMeta) => historyKey(meta.type, isFilm(meta) ? filmVideoId(meta) : meta.id);

/** Saved for later and never played: a title of the user's list, not history. */
const onlySaved = (e: VideoHistoryEntry) => !!e.saved && e.viewCount === 0 && !e.lastPausedPosition;

/** Discover's Saved for later, newest first; a title stays in it, played or not, until it is unsaved. */
export const savedTitles = (entries: VideoHistoryEntry[]) =>
    entries.filter(e => e.saved && e.addon && isAddonKey(e.videoPath)).sort((a, b) => b.lastWatchedTime - a.lastWatchedTime);

/** Discover's Continue watching: one entry per title, newest first; finished films, channels and titles only saved drop out. */
export function continueWatching(entries: VideoHistoryEntry[]): VideoHistoryEntry[] {
    const seen = new Set<string>();
    return [...entries]
        .filter(e => isAddonKey(e.videoPath) && e.addon && !isChannel(e.addon) && !onlySaved(e))
        .sort((a, b) => b.lastWatchedTime - a.lastWatchedTime)
        .filter(e => {
            const k = `${e.addon!.type}/${e.addon!.metaId}`;
            return !seen.has(k) && !!seen.add(k);
        })
        .filter(e => !(e.addon!.videoId === e.addon!.metaId && isFinished(e.lastPausedPosition, e.duration)));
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

export interface SourcesView {
    /** Sources listed (playable ones, dimmed included); "14 sources". */
    total: number;
    /** "2 of 4 addons answered". */
    answered: number;
    asked: number;
    loading: boolean;
    /** Last time's source, in its own section above Recommended; never in Recommended too. */
    lastPlayed?: Source;
    /** Recommended's picks, in row order ([recommendedPicks]). */
    recommended: Source[];
    /** Recommended's fixed rows ([recommendedRows]): the pick, else `open` while a copy is untried. */
    rows: RecommendedRow[];
    /** Quality tabs: All, then each level with sources, with counts; shown even for one level (owner: the row always shows). */
    tabs: { level: string | null; label: string; n: number }[];
    /** The tab in force: null (All) when the chosen level has no sources. */
    tab: string | null;
    /**
     * Every source in one list, best first, whatever addon it came from (owner, 2026-12-08: groups by
     * addon split the ranking); only the chosen level's and addon's. In label order, ruled-out ones last; link results never reorder it.
     */
    list: Source[];
    /** The addon filter in force: null (All addons) when the chosen one has no sources. */
    addon: string | null;
    /** The Addons list: each addon asked, its count, and whether it answered. */
    addons: { addonId: string; addonName: string; n: number; state: Answer['state'] }[];
    /** Why a source is never picked by itself, by its link: shown dimmed with this in place of its name. */
    dim: Map<string, string>;
    /** Addons that didn't answer: "Not responding · Retry". */
    failed: Answer[];
    external: Source[];
    /** Every addon answered or failed and nothing can be played or opened. */
    nothing: boolean;
}

/** Quality as the list shows it: the left column and the tabs. */
export const qualityLabel = (q: string) => (q === 'Source' ? 'Other' : q);

/** The same file, likely on another server: same quality and size within 2%. */
const twins = (a: Source, b: Source) =>
    a.quality === b.quality && !!a.bytes && !!b.bytes && Math.abs(a.bytes - b.bytes) < a.bytes * 0.02;

/** One Recommended row: its pick; none and `open`: a copy is still untried; neither: "No working source found". */
export interface RecommendedRow { quality: string; pick?: Source; open: boolean }

/**
 * §3 Recommended v2 (owner, 2026-12-08): a fixed row for each quality this device plays
 * ([PHONE_ROWS], [UHD_TV_ROWS]), best first, so the rows never move while tests run. Each is the
 * best-ranked copy at its quality that was tried and brought its video in time ([START_LIMIT_MS]):
 * one that fits the connection first (its speed test, else its size), one measured too slow only
 * when no other copy at that quality starts; the player's messages move on if it fails. With a Recommended language,
 * copies known to be in another one are left out. Untried: never recommended.
 */
function recommendedPicks(ranked: Source[], ctx: RankContext): Source[] {
    return recommendedRows(ranked, ctx).flatMap(r => r.pick ?? []);
}

/**
 * Recommended's rows, `open` where a copy at that quality not tried yet could still be its pick:
 * the row waits for it (the board's "Recommended v2").
 */
/** With a Recommended language some copy is known to be in: a copy known to be in another one only. */
function otherLanguage(ranked: Source[], ctx: RankContext): (s: Source) => boolean {
    const spoken = !!ctx.language && ranked.some(s => s.languages.includes(ctx.language!));
    return s => spoken && !s.multi && s.languages.length > 0 && !s.languages.includes(ctx.language!);
}

function recommendedRows(ranked: Source[], ctx: RankContext): RecommendedRow[] {
    const other = otherLanguage(ranked, ctx);
    const pick = new Map<string, Source>();
    const untried = new Set<string>();
    // Qualities with a copy that fits not tried yet: a too-heavy one waits for it (Love Actually's
    // Play went 25 GB 4K, then a 33 GB Remux, then 10 GB within 3 s, 2026-12-08).
    const fitUntried = new Set<string>();
    // A slow line: nothing starts in time anywhere, so the best that answered at all, once every copy
    // at its quality was tried (an untried one could still be quick). Never an empty Recommended
    // when links work, just slowly.
    const late = new Map<string, Source>();
    for (const s of ranked) {
        if (other(s)) { continue; }
        const c = ctx.checked?.get(s.stream.url!);
        if (!pick.has(s.quality) && startsInTime(c) && (fitOf(s, ctx) < 2 || !fitUntried.has(s.quality))) { pick.set(s.quality, s); }
        if (!late.has(s.quality) && c?.ok === true) { late.set(s.quality, s); }
        if (!c && s.ready !== false) {
            untried.add(s.quality);
            if (fitOf(s, ctx) < 2) { fitUntried.add(s.quality); }
        }
    }
    for (const [q, s] of late) { if (!pick.has(q) && !untried.has(q)) { pick.set(q, s); } }
    return (ctx.rows ?? PHONE_ROWS).map(q => ({ quality: q, pick: pick.get(q), open: !pick.has(q) && untried.has(q) }));
}

const PICTURE: [string, string][] = [['DV', 'Dolby Vision'], ['HDR10+', 'HDR10+'], ['HDR', 'HDR']];
const SOUND: [string, string][] = [['Atmos', 'Dolby Atmos'], ['7.1', '7.1'], ['5.1', '5.1']];
const KIND = ['Remux', 'Blu-ray', 'WEB-DL', 'WEBRip', 'HDTV', 'HEVC', 'AV1', 'H.264', 'IMAX', '3D', 'Upscaled'];
const first = (s: Source, list: [string, string][]) => list.find(([t]) => s.tags.includes(t))?.[1];

/** A row's features line: "HDR · 5.1 · WEB-DL" (picture, sound, then copy and format), at most 4. */
export function features(s: Source): string {
    const words = [first(s, PICTURE), first(s, SOUND), ...KIND.filter(t => s.tags.includes(t))].filter(Boolean).slice(0, 4);
    return words.length ? words.join(' · ') : s.lines[0] ?? 'Video';
}

/** Under Play (TV film page): what Play plays, "1080p · HDR · 5.1 · Torrentio · 1.4 GB". */
export const playLine = (s: Source) =>
    [qualityLabel(s.quality), first(s, PICTURE), first(s, SOUND), s.addonName, s.size].filter(Boolean).join(' · ');

/** No index: it can't seek, so it's never picked by itself. */
const noIndex = (s: Source, ctx: RankContext) => !!ctx.checked?.get(s.stream.url!)?.noIndex;

/** Its link won't play now: past its own expiry, or tried and dead ([dead]). */
const untrusted = (s: Source, ctx: RankContext) => dead(s, ctx);

/** Playable sources, each as its file says it is once its link was tried ([withFacts]). */
function playable(answers: Answer[], ctx: RankContext) {
    const { play, external } = buildSources(done(answers));
    return { play: play.map(s => {
        const c = ctx.checked?.get(s.stream.url!);
        const was = facts.get(s);
        if (was && was.c === c) { return was.out; }
        const out = withFacts(s, c);
        facts.set(s, { c, out });
        return out;
    }), external };
}
/** The same source with the same link check gives the same object, so rows that didn't change don't draw again. */
const facts = new WeakMap<Source, { c: LinkCheck | undefined; out: Source }>();

const byLevel = (x: Source, y: Source) => LEVELS.indexOf(x.quality) - LEVELS.indexOf(y.quality);
const orders = new WeakMap<Answer[], { key: string; urls: string[] }>();
/** The ranking's other inputs by value: the context is made again on every batch of results. */
const inputsKey = (ctx: RankContext) => JSON.stringify({ ...ctx, checked: undefined, deviceProblem: undefined });

/**
 * The full list's order, from the labels alone (no link results), so a result never moves or unmounts
 * a row: only a content change. Kept per answers array while the ranking's other inputs stay the same.
 * Ruled out by label last, as before.
 */
function listOrder(answers: Answer[], ctx: RankContext): string[] {
    const key = inputsKey(ctx);
    const hit = orders.get(answers);
    if (hit?.key === key) { return hit.urls; }
    const { ranked, excluded } = rankSources(buildSources(done(answers)).play, { ...ctx, checked: undefined });
    const urls = [...ranked, ...excluded.map(e => e.source).sort(byLevel)].map(s => s.stream.url!);
    orders.set(answers, { key, urls });
    return urls;
}

type Ranked = { play: Source[]; external: Source[] } & ReturnType<typeof rankSources>;
const ranks = new WeakMap<Answer[], WeakMap<RankContext, Ranked>>();

/** One ranking per (answers, context) pair, by identity: the page's readers share it instead of each ranking again. */
function rankedFor(answers: Answer[], ctx: RankContext): Ranked {
    let byCtx = ranks.get(answers);
    if (!byCtx) { ranks.set(answers, byCtx = new WeakMap()); }
    let r = byCtx.get(ctx);
    if (!r) {
        const t0 = performance.now();
        const { play, external } = playable(answers, ctx);
        r = { play, external, ...rankSources(play, ctx) };
        byCtx.set(ctx, r);
        trace('rank', () => `ranked ${play.length} sources in ${Math.round(performance.now() - t0)} ms`);
    }
    return r;
}

/** One source for the diagnostics log: what it is and what its link test said. */
export function traceSource(s: Source, ctx: RankContext): string {
    const c = ctx.checked?.get(s.stream.url!);
    const ends = expiresAt(c?.media ?? s.stream.url);
    const test = (!c ? 'untested' : c.ok === false ? (c.refused ? 'REFUSED' : 'DEAD') : c.ok === undefined ? 'unknown'
        : `start ${c.startMs}ms${c.noIndex ? ' NO INDEX' : ''}`)
        + (ends === undefined ? '' : ends <= Date.now() ? ' EXPIRED' : ` expires in ${Math.round((ends - Date.now()) / 60_000)} min`);
    const need = ctx.runtimeMin && s.bytes ? ` needs ${mbps(s.bytes / (ctx.runtimeMin * 60))}` : '';
    return `${s.quality} ${s.addonName} ${s.size ?? '?'}${need} [${s.tags.join(',')}] ${test} ${short(s.stream.url)}`;
}

/**
 * What the list shows on top and Play plays, from one place so they agree: last time's link while it
 * can play (its own section), then Recommended's picks, held while they stay good ([holdPicks]).
 */
function picks(answers: Answer[], last: LastUsed | undefined, ctx: RankContext, held?: Map<string, string>) {
    const { play, external, ranked, excluded, beat } = rankedFor(answers, ctx);
    const i = lastUsedIndex(play, last);
    const lastPlayed = i >= 0 ? play[i] : undefined;
    // Last time's link plays again only while it can: not dead, and not ruled out (not ready, can't
    // skip, this device can't play it): a resume on a file that can't skip starts over.
    const usable = lastPlayed && !untrusted(lastPlayed, ctx) && !excluded.some(e => e.source.stream.url === lastPlayed.stream.url) ? lastPlayed : undefined;
    const trusted = ranked.filter(s => s.stream.url !== lastPlayed?.stream.url && !untrusted(s, ctx));
    // A held pick in another language gives way too (a copy found to be in the user's language).
    const other = otherLanguage(trusted, ctx);
    return {
        play, external, ranked, excluded, beat, lastPlayed, usable, trusted, other,
        // Last played can stay held: back from the player, its row keeps it (2026-12-08).
        recommended: holdPicks(held, recommendedPicks(trusted, ctx), [...(usable ? [usable] : []), ...trusted.filter(s => !other(s))], ctx),
    };
}

export function sourcesView(answers: Answer[], tab: string | null, last?: LastUsed, ctx: RankContext = {}, held?: Map<string, string>, addon: string | null = null): SourcesView {
    const { play, external, ranked, excluded, lastPlayed, usable, trusted, recommended } = picks(answers, last, ctx, held);
    const loading = answers.some(a => a.state === 'loading');
    // The addon filter: the quality counts become that addon's (board page 7).
    const shownAddon = addon && play.some(s => s.addonId === addon) ? addon : null;
    const base = shownAddon ? play.filter(s => s.addonId === shownAddon) : play;
    const levels = LEVELS.filter(l => base.some(s => s.quality === l));
    const tabs = !levels.length ? [] : [
        { level: null, label: 'All', n: base.length },
        ...levels.map(l => ({ level: l, label: qualityLabel(l), n: base.filter(s => s.quality === l).length })),
    ];
    const shownTab = tabs.some(t => t.level === tab) ? tab : null;
    // Fixed order ([listOrder]); results only change a row's content (dim words, size, quality).
    const at = new Map(play.map(s => [s.stream.url, s]));
    const list = listOrder(answers, ctx).flatMap(u => at.get(u) ?? []).filter(s => (!shownAddon || s.addonId === shownAddon) && (!shownTab || s.quality === shownTab));
    traceChange('rank', 'sourcesView', () => {
        const rows = recommendedRows(trusted, ctx);
        const nl = '\n    ';
        return `LIST ${play.length} sources, ${answers.filter(a => a.state === 'loading').length} addons loading; connection ${ctx.network ?? '?'} ${mbps(ctx.speedBps)}${ctx.saveData ? ' data saver' : ''}`
            + `${nl}Recommended:${rows.map(r => r.pick ? recommended.find(p => p.quality === r.quality)! : r)
                .map(r => `${nl}  ${r.quality} = ${'stream' in r ? traceSource(r, ctx) : r.open ? 'still testing' : 'none works'}`).join('') || ' none'}`
            + `${nl}ranked top:${ranked.slice(0, 8).map((x, i) => `${nl}  ${i + 1}. ${traceSource(x, ctx)}`).join('')}`
            + `${nl}excluded: ${excluded.map(e => `${e.reason}: ${e.source.quality} ${e.source.addonName}`).join('; ') || 'none'}`;
    });
    return {
        total: play.length,
        answered: answers.filter(a => a.state !== 'loading').length,
        asked: answers.length,
        loading,
        lastPlayed,
        recommended,
        // Each row shows the held pick where one is ([holdPicks]). Nothing else works at its quality but
        // last time's copy (shown above, in Last played): the row shows it too, not "No working source
        // found" (owner, 2026-12-08).
        rows: recommendedRows(trusted, ctx).map(r => ({
            ...r,
            pick: recommended.find(p => p.quality === r.quality) ?? r.pick
                ?? (usable?.quality === r.quality && (!r.open || held?.get(r.quality) === usable.stream.url) ? usable : undefined),
        })),
        tabs,
        tab: shownTab,
        list,
        addon: shownAddon,
        addons: answers.map(a => ({ addonId: a.addonId, addonName: a.addonName, n: play.filter(s => s.addonId === a.addonId).length, state: a.state })),
        dim: new Map([
            // Can't seek: greyed out, no words (owner, 2026-12-07).
            ...excluded.map(e => [e.source.stream.url!, e.reason === NO_INDEX ? '' : e.reason] as const),
            // Tried just now and dead: the board's words for an expired link.
            ...play.filter(s => untrusted(s, ctx)).map(s => [s.stream.url!, 'Source unavailable'] as const),
        ]),
        failed: answers.filter(a => a.state === 'error'),
        external,
        nothing: !loading && play.length === 0 && external.length === 0,
    };
}

/**
 * The source to play without asking, or null to show the list:
 * - `auto` (resume, next episode): last time's source once its addon answers (the same link, else
 *   same `bingeGroup`, else same addon and quality), never one known not to play now ([dead]: a
 *   resume played a link checked dead 11 min before, 2026-12-07);
 * - always: the only playable source, once every addon answered (S6).
 */
export function autoPick(answers: Answer[], last: LastUsed | undefined, auto: boolean, ctx: RankContext = {}): Source | null {
    const { play, external } = buildSources(done(answers));
    if (auto) {
        // Never one ruled out: a file that can't skip would start the resume over (and overwrite the place).
        const out = new Set(rankSources(play, ctx).excluded.map(e => e.source.stream.url));
        const live = play.filter(s => !dead(s, ctx) && !out.has(s.stream.url));
        const i = lastUsedIndex(live, last);
        if (i >= 0) { return live[i]; }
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
 * Recommended's rows as the checks see them: per quality, its candidates in ranking order (ready,
 * not above the screen, not in another language), its pick (started in time and fits, as
 * [recommendedRows] decides), and the candidates without a result yet. "Unknown" counts as tried.
 */
function lanes(answers: Answer[], ctx: RankContext) {
    const { ranked } = rankedFor(answers, ctx);
    // As Recommended ([picks]): once every copy in the user's language is dead, the others count.
    const other = otherLanguage(ctx.language ? ranked.filter(s => !dead(s, ctx)) : ranked, ctx);
    const usable = ranked.filter(s => !other(s) && s.ready !== false && !aboveScreen(s, ctx.screen));
    const tried = (s: Source) => dead(s, ctx) || !!ctx.checked?.has(s.stream.url!);
    return (ctx.rows ?? PHONE_ROWS).map(quality => {
        const all = usable.filter(s => s.quality === quality);
        const good = all.filter(s => startsInTime(ctx.checked?.get(s.stream.url!)) && fitOf(s, ctx) < 2);
        return { quality, all, pick: good[0], good: good.length, done: all.filter(tried).length, untried: all.filter(s => !tried(s)) };
    });
}

const restingLast = (list: Source[], resting: (url: string) => boolean) =>
    [...list].sort((x, y) => +resting(x.stream.url!) - +resting(y.stream.url!));

/**
 * What to check now per lane: its first untried one while it has no pick; a row with a pick, `backup`:
 * the next, until one backup works (it walked the whole row before, 2026-12-19). A copy on a server
 * at rest only when no other is left: rows sat still for its whole minute (2026-12-22).
 */
function wanted(rows: ReturnType<typeof lanes>, backup: (quality: string) => boolean, resting: (url: string) => boolean) {
    return rows.map(r => restingLast(r.untried, resting).slice(0, !r.pick ? 1 : r.good < 2 && backup(r.quality) ? 1 : 0));
}

/**
 * No row has a copy that works, or one left to check: Play plays one outside them (sharper than the
 * screen, a quality with no row, another language), so those are checked too, one at a time in
 * ranking order, until one works. Without this Play started one never checked.
 */
function outsideRows(answers: Answer[], rows: ReturnType<typeof lanes>, ctx: RankContext, resting: (url: string) => boolean): Source[] {
    const check = (s: Source) => ctx.checked?.get(s.stream.url!);
    if (rows.some(r => r.untried.length || r.all.some(s => !dead(s, ctx) && check(s)?.ok))) { return []; }
    const inRow = new Set(rows.flatMap(r => r.all));
    const rest = rankedFor(answers, ctx).ranked.filter(s => !inRow.has(s) && s.ready !== false && !dead(s, ctx));
    if (rest.some(s => startsInTime(check(s)))) { return []; }
    const other = otherLanguage(rest, ctx);
    const untried = restingLast(rest.filter(s => !check(s)), resting);
    return [untried.find(s => !other(s)) ?? untried[0]].filter(Boolean);
}

/** The row Play plays from: the first with a pick that fits, else any pick, else (nothing tried) the top-ranked row. */
function playRow(rows: ReturnType<typeof lanes>, ctx: RankContext) {
    return rows.find(r => r.pick && fitOf(r.pick, ctx) < 2) ?? rows.find(r => r.pick) ?? rows.find(r => r.all.length);
}

/**
 * §4: the links to check now ([checkLinks]), by Recommended's rows: each row without a pick wants its
 * first untried copy in ranking order; Play's row and the focused one (TV) also a backup once they
 * have a pick. Play's row first. Called again after every batch of results: filled rows want nothing.
 * Rows that end with nothing: [outsideRows].
 * Not ready ones are never opened (a request could start their download). `resting`: this link's
 * server refused for a limit of its own, and native waits before asking it again.
 */
export function linksToCheck(answers: Answer[], ctx: RankContext, focusedRow?: string, resting: (url: string) => boolean = () => false): { url: string; headers?: Record<string, string> }[] {
    const rows = lanes(answers, ctx);
    const play = playRow(rows, ctx)?.quality;
    const want = wanted(rows, q => q === play || q === focusedRow, resting);
    const order = rows.map((_, i) => i).sort((x, y) => +(rows[y].quality === play) - +(rows[x].quality === play) || x - y);
    return [...order.flatMap(i => want[i]), ...outsideRows(answers, rows, ctx, resting)].map(s => ({ url: s.stream.url!, headers: s.stream.headers }));
}

/** The list's status line: Recommended's rows settled, of those with any copy to check. */
export function checkProgress(answers: Answer[], ctx: RankContext): { done: number; total: number } {
    // By Recommended's rows, so the count never grows (owner, 2026-12-19: "2 of 6", then "8 of 12"):
    // a row is done when it has a working copy or nothing left to check.
    const rows = lanes(answers, ctx).filter(r => r.all.length);
    return { done: rows.filter(r => r.pick || !r.untried.length).length, total: rows.length };
}

/**
 * A film's Play (S5), once one addon has answered: what the list shows first ([picks]): last time's
 * link while it can play, else Recommended's first row (tested, held while it stays good). Until
 * one is tested: the first in ranking order the device can play (not above the screen, not dead,
 * not in another language when some copy is in the user's, as Recommended). Every source ruled out (all not ready,
 * all too heavy): the addons' first one. `held`: the list's, shared ([useSources]).
 */
export function bestSource(answers: Answer[], ctx: RankContext = {}, last?: LastUsed, held?: Map<string, string>): Source | null {
    // Last time's addon still answering: its copy may be the one Resume plays, so nothing is named
    // yet (Love Actually's line named Flix-Streams, then Resume played last time's PenguPlay, 2026-12-09).
    if (last && answers.some(a => a.addonId === last.addonId && a.state === 'loading')) { return null; }
    const { play, ranked, usable, trusted, other, recommended, beat } = picks(answers, last, ctx, held);
    // The first row that works and fits (owner, 2026-12-08); none fits: the first that works. No row
    // has one (still testing, or the working copies are at other qualities): a copy that started in
    // time, one that fits first; else the first suitable in ranking order.
    const works = (s: Source) => startsInTime(ctx.checked?.get(s.stream.url!));
    // Copies in another language only once none in the user's is left to try, as Recommended leaves them out.
    const mine = trusted.filter(s => !other(s));
    const working = (list: Source[]) => list.find(s => works(s) && fitOf(s, ctx) < 2) ?? list.find(works);
    const early = () => mine.find(s => !aboveScreen(s, ctx.screen) && !ctx.checked?.has(s.stream.url!));
    const tested = working(mine) ?? (early() ? undefined : working(trusted));
    const best = usable ?? recommended.find(p => fitOf(p, ctx) < 2) ?? recommended[0] ?? tested ?? early() ?? mine[0] ?? ranked[0];
    const out = best ?? play.find(s => !noIndex(s, ctx)) ?? play[0] ?? null;
    traceChange('play', 'best', () => `Play picks ${out ? traceSource(out, ctx) : 'nothing'} (${usable ? 'last played' : recommended[0] ? 'Recommended' : tested ? 'tested, outside the rows' : best ? 'nothing tested yet: ranking order' : 'every source ruled out: the first listed'})`);
    traceChange('rank', 'pick', () => `pick ${out ? short(out.stream.url) : 'none'} of ${play.length}: top 3 ranked`
        + ranked.slice(0, 3).map((x, i) => `\n  ${i + 1}. ${traceSource(x, ctx)}${beat[i] ? ` (ahead on ${beat[i]})` : ''}`).join('')
        + (out && out !== ranked[0] ? `\n  not the top ranked: ${usable ? 'last played' : recommended[0] || tested ? 'tested / held pick' : 'ranking order, untested'}` : ''));
    return out;
}

/**
 * Recommended's picks, keeping the one already shown at each quality while it still starts in time
 * and isn't dead: a later test replaces it only when it fails (Dune's Play pick changed 3 times in
 * 7 s, 1080p to 1080p, 2026-12-07). A new, better quality, or one that fits where the held one
 * doesn't, still replaces it; so does changing Data saver or the Recommended language. `held` (quality → link shown) is updated
 * with what is returned.
 */
export function holdPicks(held: Map<string, string> | undefined, shown: Source[], pool: Source[], ctx: RankContext): Source[] {
    // Data saver or the Recommended language changed: the user asked for other picks, so nothing is
    // held (2026-12-08).
    const mode = `${!!ctx.saveData}|${ctx.language ?? ''}`;
    if (held?.get('mode') !== mode) { held?.clear(); held?.set('mode', mode); }
    const out = shown.map(p => {
        const kept = held && pool.find(s => s.stream.url === held.get(p.quality));
        // A held pick the connection can't carry gives way to one it can (Love Actually: a 33 GB
        // Remux tested first and held over a 10 GB copy that fits, 2026-12-08).
        // Data saver: a smaller copy that starts in time replaces it too (what the user asked for).
        const size = (s: Source) => ctx.checked?.get(s.stream.url!)?.bytes ?? s.bytes ?? Infinity;
        return kept && kept.quality === p.quality && !untrusted(kept, ctx) && startsInTime(ctx.checked?.get(kept.stream.url!))
            && fitOf(kept, ctx) <= fitOf(p, ctx) && (!ctx.saveData || size(kept) <= size(p)) ? kept : p;
    });
    out.forEach(p => held?.set(p.quality, p.stream.url!));
    return out;
}

/** A channel's feeds to try when `source` fails (8.6): the rest in list order, wrapping; none if it's the only one. */
export function nextFeed(answers: Answer[], source: Source): Source[] | undefined {
    const { play } = buildSources(done(answers));
    const at = play.findIndex(s => s.stream.url === source.stream.url);
    const rest = [...play.slice(at + 1), ...play.slice(0, Math.max(at, 0))].filter(s => s.stream.url !== source.stream.url);
    return rest.length ? rest : undefined;
}

/**
 * A film or episode's sources to fall back to (§6): first the trusted ones at the failed source's
 * quality (the user chose that quality, or the ranking did for the connection), the same file on
 * another server first (addons often list one file on several, at very different speeds), then
 * the ranked rest, best first; none if it's the only one. In each, those whose link was tried and
 * starts come first, and past the ones tried by themselves, so "switch" has some known to work.
 */
export function nextSources(answers: Answer[], source: Source, ctx: RankContext = {}): Source[] | undefined {
    const { play } = playable(answers, ctx);
    const me = play.find(s => s.stream.url === source.stream.url) ?? source;
    const rest = rankSources(play, ctx).ranked.filter(s => s.stream.url !== source.stream.url);
    const same = rest.filter(s => s.quality === me.quality && !untrusted(s, ctx));
    const twin = (s: Source) => twins(me, s);
    const tested = (s: Source) => startsInTime(ctx.checked?.get(s.stream.url!));
    const testedFirst = (list: Source[]) => [...list.filter(tested), ...list.filter(s => !tested(s))];
    const all = [...testedFirst(same.filter(twin)), ...testedFirst(same.filter(s => !twin(s))), ...rest.filter(s => !same.includes(s))];
    const out = [...all.slice(0, MAX_TRIES), ...testedFirst(all.slice(MAX_TRIES))];
    trace('play', () => `backups for ${short(source.stream.url)}: ${out.slice(0, CARRIED).map((x, i) => `\n  ${i + 1}. ${traceSource(x, ctx)}`).join('') || 'none'}`);
    return out.length ? out : undefined;
}

type PlayParams = { videoPath: string; external?: { headers?: Record<string, string> }; addon?: AddonPlayContext };

/**
 * The player's params for the next source after `why`; null when none is left or [MAX_TRIES]
 * are used. It carries the ones still untried, so each is tried once.
 */
export function fallbackParams<P extends PlayParams>(p: P, why: FailReason, skip?: (url: string) => boolean): P | null {
    // Known not to play now (`skip`): dropped without using up a try.
    const [f, ...rest] = (p.addon?.fallback ?? []).filter(x => !skip?.(x.url));
    const n = (p.addon?.tries?.n ?? 1) + 1;
    traceChange('play', 'fallback', () => `source failed (${why}) ${short(p.videoPath)}: ${!f ? 'no backup left' : n > MAX_TRIES ? `tried ${MAX_TRIES}, stopping` : `next is try ${n}: ${f.quality} ${f.addonName} ${short(f.url)}`}`);
    if (!f || !p.addon || n > MAX_TRIES) { return null; }
    const was = p.addon.quality;
    traceChange('rank', 'switch', () => `switch (${why}) from ${p.addon!.quality ?? '?'} ${p.addon!.addonName ?? '?'} ${short(p.videoPath)} to ${f.quality} ${f.addonName} ${short(f.url)}`
        + (was && LEVELS.indexOf(f.quality!) > LEVELS.indexOf(was) ? ' (lower quality)' : ''));
    const { url, headers, ...fields } = f;
    return {
        ...p,
        videoPath: url,
        external: headers ? { headers } : undefined,
        addon: {
            ...p.addon, ...fields,
            fallback: rest.length ? rest : undefined,
            tries: { n, of: p.addon.tries?.of ?? n + rest.length, why },
        },
    };
}

/**
 * In one addon's fresh answer, the file a refused link pointed at (links expire within minutes):
 * same file name, else same `bingeGroup`; the same server first; never the refused link itself.
 */
export function sameFile(streams: Stream[], was: AddonPlayContext, refused: string): Stream | undefined {
    const host = (u?: string) => u?.split('/')[2];
    return streams
        .filter(s => s.url && s.url !== refused && (was.filename ? s.filename === was.filename : !!was.bingeGroup && s.bingeGroup === was.bingeGroup))
        .sort((x, y) => +(host(y.url) === host(refused)) - +(host(x.url) === host(refused)))[0];
}

/** The same play on that fresh link: the try count and backups stay. */
export function refreshedParams<P extends PlayParams>(p: P, s: Stream): P {
    return { ...p, videoPath: s.url!, external: s.headers ? { headers: s.headers } : undefined, addon: p.addon && { ...p.addon, url: s.url } };
}

/**
 * Mid-film "Switch to a faster source" (§6). This link's speed (`bps`) against the usual one
 * (recent plays; none: [ASSUMED_SPEED]) says what is slow:
 * - under half the usual, or unknown: its server. Another server's copy of the same quality, one that
 *   fits `bps` if there is one; else the next ranked.
 * - near the usual, or a second server is slow too: the connection. The best one left that fits `bps`
 *   (size ÷ length × 1.2), else the smallest known. (A slow evening against a faster usual speed blamed
 *   server after server and offered copies as heavy, 2026-12-22.)
 * Links known dead (`checked`) are never offered; within a quality, those tried and working go before untried ones.
 * A fresh start of the try count: the user asked. Null: nothing left to switch to.
 */
export function fasterParams<P extends PlayParams>(p: P, bps: number, durationSec: number, usualBps = ASSUMED_SPEED, checked?: RankContext['checked']): P | null {
    const list = p.addon?.fallback?.filter(f => checked?.get(f.url)?.ok !== false);
    if (!list?.length || !p.addon) { return null; }
    const { quality, slowServer } = p.addon;
    const here = serverOf(p.videoPath);
    const pick = (from: FallbackSource[]): FallbackSource | undefined => from.find(f => startsInTime(checked?.get(f.url))) ?? from[0];
    const fits = (f: FallbackSource) => !!f.bytes && !tooSlow(f.bytes, durationSec, bps);
    const connection = bps > 0 && durationSec > 0 && (bps >= usualBps / 2 || (!!slowServer && slowServer !== here));
    let next: FallbackSource;
    if (connection) {
        // The sharpest quality it carries, tested or not: a tested SD copy was offered over a 1080p one that fitted.
        const fitting = list.filter(fits);
        const best = Math.min(...fitting.map(f => LEVELS.indexOf(f.quality ?? 'Source')));
        next = pick(fitting.filter(f => LEVELS.indexOf(f.quality ?? 'Source') === best)) ?? list.reduce((best, f) => (f.bytes && f.bytes < (best.bytes ?? Infinity) ? f : best), list[0]);
    } else {
        // The server is slow: another server. The same file from another addon on this one gave 0 KB
        // for 35 s (2026-12-19). Only this server left: nothing to switch to.
        const others = list.filter(f => serverOf(f.url) !== here);
        if (!others.length) { trace('play', 'faster source: every backup is on this slow server'); return null; }
        const same = others.filter(f => f.quality === quality);
        next = pick(same.filter(fits)) ?? pick(same) ?? others[0];
    }
    const fallback = [next, ...list.filter(f => f !== next)];
    trace('play', `faster source: this link ${mbps(bps)} vs usual ${mbps(usualBps)} -> ${connection ? 'the connection is slow: lighter file' : 'this server is slow: another server'}: ${next.quality} ${next.addonName} ${next.bytes ? `${(next.bytes / 1e9).toFixed(2)}GB` : ''}`);
    return fallbackParams({ ...p, addon: { ...p.addon, slowServer: here, fallback, tries: { n: 1, of: p.addon.tries?.of ?? 1 + list.length } } }, 'slow');
}

const serverOf = (url: string) => url.split('/')[2];

/** §6: the link reads slower than the video plays, with 20% to spare. Unknown size, length or speed: fine. */
export const tooSlow = (bytes: number | undefined, durationSec: number, bps: number) =>
    !!bytes && durationSec > 0 && bps > 0 && bps < (bytes / durationSec) * 1.2;

/** §6 mid-film: 2 stalls within 5 minutes (stall start times, ms). One over 10 s is the caller's timer. */
export const STALL_WINDOW_MS = 5 * 60_000;
export const keepsBuffering = (stallStarts: number[], now: number) =>
    stallStarts.filter(t => now - t < STALL_WINDOW_MS).length >= 2;

const FAILED: Record<FailReason, string> = {
    error: 'Source unavailable',
    notReady: 'Source not ready',
    noFrame: "Source didn't start",
    slow: 'Source too slow',
};

/**
 * The error card's "Try instead" (board page 2): the next source, as "1080p" with badges [HDR] [5.1]
 * and "Torrentio · WEB-DL · 1.4 GB".
 */
export function tryInsteadText(f: Pick<SourceFields, 'quality' | 'tags' | 'addonName' | 'bytes'>): { quality: string; badges: string[]; line: string } {
    const tags = f.tags ?? [];
    const pick = (list: [string, string][]) => list.find(([t]) => tags.includes(t))?.[1];
    return {
        quality: f.quality ? qualityLabel(f.quality) : 'Video',
        badges: [pick(PICTURE), pick(SOUND)].filter((b): b is string => !!b),
        line: [f.addonName, KIND.find(t => tags.includes(t)), f.bytes && formatFileSize(f.bytes)].filter(Boolean).join(' · '),
    };
}

/** "Try instead"'s Play: the next source, a fresh count of tries (the user chose it). Null: none left. */
export function insteadParams<P extends PlayParams>(p: P): P | null {
    const a = p.addon;
    if (!a?.fallback?.length) { return null; }
    return fallbackParams({ ...p, addon: { ...a, tries: { n: 1, of: 1 + a.fallback.length } } }, 'error');
}

/** A source as the switch notice names it: "1080p · Torrentio" (the board's "Loading · 1080p · Torrentio"). */
export const sourceLine = (f: Pick<SourceFields, 'quality' | 'addonName'>) =>
    [f.quality && qualityLabel(f.quality), f.addonName].filter(Boolean).join(' · ') || 'the next source';

/** A source as the list names it: "1080p · Flix-Streams Free · 12.6 GB" (the Resuming screen's question). */
export const sourceName = (f: Pick<SourceFields, 'quality' | 'addonName' | 'bytes'>) =>
    [f.quality && qualityLabel(f.quality), f.addonName, f.bytes && formatFileSize(f.bytes)].filter(Boolean).join(' · ') || 'the next source';

/**
 * The notice before the next source plays: what happened, then which source plays next.
 * `secondsLeft`: it plays by itself after that; none: it asks.
 */
export function switchText(next: AddonPlayContext, secondsLeft?: number): { title: string; detail: string } {
    const t = next.tries!;
    const count = `${t.n} of ${Math.min(t.of, MAX_TRIES)}`;
    const what = sourceLine(next);
    return {
        title: t.why ? FAILED[t.why] : 'Trying another source',
        // The board's words while counting down: "Playing the next source in 5 s · 2 of 3".
        detail: secondsLeft !== undefined ? `Playing the next source in ${secondsLeft} s · ${count}` : `Play ${what} next? · ${count}`,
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

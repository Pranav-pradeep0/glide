// "Sync from device" (docs/after-addons.md section 9): what the phone sends, and the checks on it.
// The phone builds a copy field by field, so nothing else can leave it; the TV runs the same checks
// on what arrives and refuses the whole copy if any part of it is off. Pure.
import type { AddonPlayContext, Manifest } from '@/services/addons/types';
import { parseManifest } from '@/services/addons/parse';
import { parseHistoryKey, storedContext } from '@/services/addons/play';
import { baseOf, normalizeLink } from '@/services/addons/url';
import type { AppSettings, VideoBookmark, VideoHistoryEntry } from '@/types';

/** Raise when an older TV could no longer read a copy: it then says to update Glide on the TV. */
export const SYNC_VERSION = 1;

export interface SyncAddon { url: string; enabled: boolean; manifest: Manifest }
/** A network share without its password. */
export interface SyncShare { host: string; share: string; user: string; domain: string }
export type SyncSettings = Partial<Pick<AppSettings, (typeof SETTING_KEYS)[number]>>;

/** A part is absent when it wasn't ticked. */
export interface SyncCopy {
    addons?: SyncAddon[];
    watched?: VideoHistoryEntry[];
    saved?: VideoHistoryEntry[];
    shares?: SyncShare[];
    settings?: SyncSettings;
}

/** What the TV tells the phone. `update`: this TV's Glide is too old for the copy. */
export type SyncAnswer = 'saved' | 'update' | 'failed';

const MAX_ENTRIES = 2000;

// --- Small checks --------------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const isText = (x: unknown, max = 4000): x is string => typeof x === 'string' && x.length <= max;
const isName = (x: unknown, max = 4000): x is string => isText(x, max) && x.trim() !== '';
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isCount = (x: unknown): x is number => isNum(x) && x >= 0;
const inRange = (min: number, max: number) => (x: unknown) => isNum(x) && x >= min && x <= max;

/** `keys` of `from` that are set, or null when one of them fails its check. */
function pick(from: Obj, checks: Record<string, (x: unknown) => boolean>): Obj | null {
    const out: Obj = {};
    for (const [key, ok] of Object.entries(checks)) {
        const value = from[key];
        if (value === undefined || value === null) { continue; }
        if (!ok(value)) { return null; }
        out[key] = value;
    }
    return out;
}

/** Every item through `read`, or null when the list is no list, too long, or holds one bad item. */
function all<T>(list: unknown, read: (x: unknown) => T | null, max = MAX_ENTRIES): T[] | null {
    if (!Array.isArray(list) || list.length > max) { return null; }
    const out: T[] = [];
    for (const item of list) {
        const read1 = read(item);
        if (read1 === null) { return null; }
        out.push(read1);
    }
    return out;
}

// --- History -------------------------------------------------------------------------------------

/** Entries the TV can open too: not files on the phone, nor another app's links. */
const canTravel = (path: string) =>
    /^smb:\/\/[^/\s]+\/./.test(path) || /^tg:\/\/-?\d+\/\d+$/.test(path) || parseHistoryKey(path) !== null;

const CONTEXT_CHECKS = {
    addonId: isText, addonName: isText, type: isName, metaId: isName, videoId: isName, runtime: isText,
    title: isText, poster: isText, background: isText, season: isNum, episode: isNum, episodeTitle: isText,
    bingeGroup: isText, quality: isText, releaseGroup: isText, url: (x: unknown) => isText(x, 16_384),
};

function readContext(x: unknown): AddonPlayContext | null {
    if (!isObj(x)) { return null; }
    const c = pick(x, CONTEXT_CHECKS);
    const whole = c && ['addonId', 'type', 'metaId', 'videoId', 'title'].every(k => k in c);
    return whole ? (c as unknown as AddonPlayContext) : null;
}

function readBookmark(x: unknown): VideoBookmark | null {
    if (!isObj(x) || !isName(x.id) || !isCount(x.timestamp) || !isCount(x.createdAt)) { return null; }
    if (x.label !== undefined && x.label !== null && !isText(x.label)) { return null; }
    return { id: x.id, timestamp: x.timestamp, createdAt: x.createdAt, ...(typeof x.label === 'string' && { label: x.label }) };
}

// Left out on purpose: brightness, volume leveler, colour enhancement and display mode suit the
// phone's screen and speaker, and the TV keeps its own.
const CHOICE_CHECKS = {
    stopFrameMs: isCount, fileSize: isCount,
    selectedAudioTrackId: isNum, selectedAudioFormatId: isText, selectedAudioLanguage: isText, selectedSubtitleTrackId: isNum,
    audioDelay: isNum, subtitleDelay: isNum, subtitleRatio: inRange(0.1, 10), playbackRate: inRange(0.1, 10),
};

/** One history entry with only the fields that travel, or null when it can't or isn't one. */
export function readEntry(x: unknown): VideoHistoryEntry | null {
    if (!isObj(x) || !isName(x.videoPath) || !canTravel(x.videoPath) || !isText(x.videoName) || !isText(x.videoId)
        || !isCount(x.lastWatchedTime) || !isCount(x.lastPausedPosition) || !isCount(x.duration) || !isCount(x.viewCount)) {
        return null;
    }
    const bookmarks = all(x.bookmarks ?? [], readBookmark);
    const choices = pick(x, CHOICE_CHECKS);
    const isAddon = x.videoPath.startsWith('addon://');
    const addon = isAddon ? readContext(x.addon) : undefined;
    if (!bookmarks || !choices || addon === null) { return null; }
    return {
        videoPath: x.videoPath, videoName: x.videoName, videoId: x.videoId,
        lastWatchedTime: x.lastWatchedTime, lastPausedPosition: x.lastPausedPosition, duration: x.duration, viewCount: x.viewCount,
        bookmarks, ...choices, ...(addon && { addon }),
    };
}

// --- Addons, shares, settings --------------------------------------------------------------------

function readAddon(x: unknown): SyncAddon | null {
    if (!isObj(x) || !isName(x.url, 16_384) || typeof x.enabled !== 'boolean') { return null; }
    const link = normalizeLink(x.url);
    if (!('url' in link) || link.url !== x.url) { return null; }
    const manifest = parseManifest(x.manifest, baseOf(x.url));
    return manifest?.id ? { url: x.url, enabled: x.enabled, manifest } : null;
}

function readShare(x: unknown): SyncShare | null {
    if (!isObj(x) || !isText(x.host, 255) || !/^[^\s/\\@?#]+$/.test(x.host)
        || !isName(x.share, 255) || /[/\\]/.test(x.share) || !isText(x.user, 255) || !isText(x.domain, 255)) {
        return null;
    }
    return { host: x.host, share: x.share, user: x.user, domain: x.domain };
}

/** The subtitle style (what its Reset resets) and the audio language. */
const SETTING_KEYS = [
    'subtitleFontSize', 'subtitleColor', 'subtitleFontWeight', 'subtitleOutlineWidth', 'subtitleBackgroundColor',
    'subtitleBackgroundOpacity', 'subtitleEdgeStyle', 'subtitleFontFamily', 'subtitlePositionPortrait', 'subtitlePositionLandscape',
    'defaultAudioLanguage',
] as const;
const isColour = (x: unknown) => x === 'transparent' || (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x));
const SETTING_CHECKS: Record<(typeof SETTING_KEYS)[number], (x: unknown) => boolean> = {
    subtitleFontSize: inRange(8, 80), subtitleColor: isColour, subtitleFontWeight: inRange(100, 900),
    subtitleOutlineWidth: inRange(0, 10), subtitleBackgroundColor: isColour, subtitleBackgroundOpacity: inRange(0, 1),
    subtitleEdgeStyle: x => x === 'none' || x === 'outline' || x === 'dropShadow', subtitleFontFamily: x => isName(x, 100),
    subtitlePositionPortrait: inRange(-0.45, 0.45), subtitlePositionLandscape: inRange(-0.45, 0.45),
    defaultAudioLanguage: x => isName(x, 100),
};

function readSettings(x: unknown): SyncSettings | null {
    const out = isObj(x) ? pick(x, SETTING_CHECKS) : null;
    // Null is a choice of its own: Auto.
    if (out && (x as Obj).defaultAudioLanguage === null) { out.defaultAudioLanguage = null; }
    return out as SyncSettings | null;
}

// --- Phone: what there is to send ----------------------------------------------------------------

export interface PhoneData {
    addons: { url: string; enabled: boolean; manifest: Manifest }[];
    history: VideoHistoryEntry[];
    shares: SyncShare[];
    settings: AppSettings;
}

const played = (e: VideoHistoryEntry) => e.viewCount > 0 || e.lastPausedPosition > 0;

/** An entry of the user's list alone, as if never played. */
const asSaved = (e: VideoHistoryEntry): VideoHistoryEntry => ({
    videoPath: e.videoPath, videoName: e.videoName, videoId: e.videoId, addon: e.addon,
    lastWatchedTime: e.lastWatchedTime, lastPausedPosition: 0, duration: 0, viewCount: 0, bookmarks: [],
});

/** Everything on this phone that can be copied. What fails the TV's checks is left out here, so one odd entry can't sink the copy. */
export function everything(d: PhoneData): Required<SyncCopy> {
    // The link's source file isn't kept in history, but an entry from an older Glide may still have it.
    const entries = d.history.filter(e => !e.hideFromRecents)
        .map(e => (e.addon ? { ...e, addon: storedContext(e.addon) } : e))
        .sort((a, b) => b.lastWatchedTime - a.lastWatchedTime);
    const read = (list: VideoHistoryEntry[]) => list.flatMap(e => readEntry(e) ?? []).slice(0, MAX_ENTRIES);
    return {
        addons: d.addons.map(a => ({ url: a.url, enabled: a.enabled, manifest: onWire(a.manifest) })).filter(a => readAddon(a)),
        // Marked watched on its page: at the end, with no plays.
        watched: read(entries.filter(e => played(e) || !e.saved)),
        saved: read(entries.filter(e => e.saved && e.addon).map(asSaved)),
        shares: d.shares.flatMap(s => readShare(s) ?? []),
        settings: Object.fromEntries(SETTING_KEYS.flatMap(k => {
            const v = d.settings[k];
            return v === null || (v !== undefined && SETTING_CHECKS[k](v)) ? [[k, v]] : [];
        })) as SyncSettings,
    };
}

/** A stored manifest as an addon would send it, so the TV reads it with the same parser (its flags live in `behaviorHints` there). */
function onWire(m: Manifest): Manifest {
    const { adult, configurable, configurationRequired } = m;
    return { ...m, behaviorHints: { adult, configurable, configurationRequired } } as Manifest;
}

export const toText = (copy: SyncCopy) => JSON.stringify({ v: SYNC_VERSION, ...copy });

// --- TV: reading what arrived --------------------------------------------------------------------

/** The copy, all of it checked; `update` when it comes from a newer Glide; null when anything in it is off. */
export function readCopy(text: string): SyncCopy | 'update' | null {
    let x: unknown;
    try {
        x = JSON.parse(text);
    } catch {
        return null;
    }
    if (!isObj(x) || !isNum(x.v)) { return null; }
    if (x.v > SYNC_VERSION) { return 'update'; }
    if (x.v !== SYNC_VERSION) { return null; }
    const copy: SyncCopy = {};
    const parts = {
        addons: (p: unknown) => all(p, readAddon),
        watched: (p: unknown) => all(p, readEntry),
        saved: (p: unknown) => all(p, e => { const r = readEntry(e); return r?.addon ? asSaved(r) : null; }),
        shares: (p: unknown) => all(p, readShare),
        settings: readSettings,
    };
    for (const [key, read] of Object.entries(parts)) {
        if (x[key] === undefined) { continue; }
        const part = read(x[key]);
        if (part === null) { return null; }
        Object.assign(copy, { [key]: part });
    }
    return copy;
}

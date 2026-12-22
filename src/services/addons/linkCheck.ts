// Trying a source's link before Play trusts it (docs/ux-overhaul.md §4) is native (LinkChecker.kt):
// it reads the link the way the player will, owns the queue, and sends its results in one batch at
// most once a second. This is the bridge: JS hands over ordered links and keeps a mirror of the
// results, by connection (`wifi`, `mobile` …) and URL, shared by every screen.
import { linkNative, onLinkChecks, type LinkResults } from '@/native/GlideNative';
import { qualityOfSize } from './mkv';
import { FAIL_MS, type LinkCheck } from './rank';

/** `kind`: a stream (`hls`, `dash`) whose link's name doesn't say so. */
type Link = { url: string; headers?: Record<string, string>; kind?: 'hls' | 'dash' };
/** Working results are kept this long (native's too), then asked again; refused ones [FAIL_MS]; dead ones for the session. */
const KEEP_MS = 10 * 60_000;
/** A server past a limit of its own (PixelDrain, HTTP 429): its links read refused this long; native starts no checks on it. */
const REST_MS = 60_000;

const raw = new Map<string, Map<string, { check: LinkCheck; at: number }>>();
const EMPTY: ReadonlyMap<string, LinkCheck> = new Map();
/** What `checkedLinks` hands out: the same Map objects until the next event, so identity caches keep hitting. */
const views = new Map<string, Map<string, LinkCheck>>();
const rested = new Map<string, number>();
/** Links whose server the player found can't skip: like a file with no index, for the session. */
const noSeek = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let started = false;
let nextExpiry = Infinity;

export const hostOf = (url: string) => /^[a-z]+:\/\/([^/?#]+)/i.exec(url)?.[1] ?? '';
const bareHost = (url: string) => hostOf(url).replace(/:\d+$/, '');

/** This link's server refused for a limit of its own and is left alone for now. */
export const isResting = (url: string) => Date.now() - (rested.get(bareHost(url)) ?? -Infinity) < REST_MS;

function rebuild() {
    const now = Date.now();
    nextExpiry = Infinity;
    for (const [host, t] of rested) {
        if (now - t >= REST_MS) { rested.delete(host); } else { nextExpiry = Math.min(nextExpiry, t + REST_MS); }
    }
    for (const [net, m] of raw) {
        const view = new Map<string, LinkCheck>();
        for (const [url, { check, at }] of m) {
            const ttl = check.refused ? FAIL_MS : check.ok === false ? Infinity : KEEP_MS;
            if (now - at > ttl) { m.delete(url); continue; }
            nextExpiry = Math.min(nextExpiry, at + ttl);
            view.set(url, isResting(url) || (check.media && isResting(check.media)) ? { ...check, ok: false, refused: true } : check);
        }
        for (const url of noSeek) { view.set(url, { ...view.get(url), noIndex: true }); }
        views.set(net, view);
    }
}

function changed() {
    rebuild();
    version += 1;
    listeners.forEach(l => l());
}

function onResults(results: LinkResults) {
    const now = Date.now();
    let any = false;
    for (const [net, urls] of Object.entries(results)) {
        const m = raw.get(net) ?? new Map();
        raw.set(net, m);
        for (const [url, found] of Object.entries(urls)) {
            const { width, height, ms, ...check } = found as LinkCheck & { width?: number; height?: number; ms?: number };
            if (width && height) { check.quality = qualityOfSize(width, height); }
            if (check.limited) { rested.set(check.limited, now); }
            m.set(url, { check, at: now });
            any = true;
        }
    }
    if (any) { changed(); }
}

/** Listens to native, once; the results it already holds (a reloaded JS) are read first. */
function start() {
    if (started || !linkNative) { return; }
    started = true;
    onLinkChecks(onResults);
    onResults(linkNative.linkResults());
}

/**
 * The results so far on this kind of connection, by URL. The same Map until the next event or an
 * expiry. A link on a server at rest reads refused.
 */
export function checkedLinks(net: string): ReadonlyMap<string, LinkCheck> {
    start();
    if (!raw.has(net)) { raw.set(net, new Map()); rebuild(); } else if (Date.now() >= nextExpiry) { rebuild(); }
    return views.get(net) ?? EMPTY;
}

/**
 * This link failed to play: dead on every connection for [FAIL_MS], then tested again before it can
 * be picked (owner, 2026-12-08: the instant re-pick was the harm; free servers come back). `net`:
 * the connection it failed on (other kinds tried so far are marked too). `host`: the server refused
 * for a limit of its own (PixelDrain), so all its links wait too. Shown at once, native told.
 */
export function markFailed(url: string, net: string, host?: string) {
    start();
    const now = Date.now();
    for (const n of new Set([net, ...raw.keys()])) {
        const m = raw.get(n) ?? new Map();
        raw.set(n, m);
        m.set(url, { check: { ok: false, refused: true }, at: now });
    }
    if (host) { rested.set(host, now); }
    linkNative?.markFailed(url, net, host);
    changed();
}

/** Forgets these links' results on every connection: the user asked for them to be tested again. */
export function forgetLinks(urls: string[]) {
    for (const m of raw.values()) { urls.forEach(u => m.delete(u)); }
    linkNative?.forgetLinks(urls);
    changed();
}

/** The player found this link's server sends the whole file when asked to start partway. */
export function markNoSeek(url: string) {
    noSeek.add(url);
    changed();
}

/** Hands these links to the checker on this connection, in this order (it wins over an earlier one); listeners hear the results. */
export function checkLinks(links: Link[], net: string) {
    start();
    linkNative?.checkLinks(net, links);
}

/** The page that asked is gone: checks still waiting are dropped (running ones finish). */
export function cancelWaiting() {
    linkNative?.cancelWaiting();
}

export const LinkChecks = {
    subscribe(l: () => void) { start(); listeners.add(l); return () => { listeners.delete(l); }; },
    version: () => version,
    /**
     * A video loading or playing: checks stop (those running are asked again after) until every hold
     * is released. Counted in native, as the next player opens before the last one closes.
     */
    hold() {
        linkNative?.holdChecks();
        let held = true;
        return () => { if (held) { held = false; linkNative?.releaseChecks(); } };
    },
};

// Trying a source's link before Play trusts it (docs/ux-overhaul.md §4), the way the player will:
// the same headers, and a stream's playlist followed down to its first piece of video. It measures
// how long the video takes to arrive (what "starts in seconds" means) and reads the first 64 KB for
// what the file really is ([readMkv]). A dead link, a web page or an addon's short "not available"
// clip goes last; the real size replaces the label's. Results by connection and URL, shared by every
// screen, so a link is tried once on each kind of connection.
import { mbps, short, trace } from '@/utils/trace';
import { USER_AGENT } from './http';
import { qualityOfSize, readFacts, readMp4At, type Mp4Facts } from './mkv';
import { cancelProbes, probesDry, probeLink, probeWanted } from './linkProbe';
import { FAIL_MS, type LinkCheck } from './rank';

/** A link with no video in 15 s: unknown, never recommended (the player itself waits while data comes). */
const TIMEOUT_MS = 15_000;
const READ_BYTES = 65536;
/** An MP4 track's head (its language and kind), and how many tracks past the first read are read. */
const TRACK_BYTES = 4096;
const MAX_TRACKS = 4;
/** Links tried at once, and on one server: servers refuse a crowd of requests (HTTP 429, 403). */
const AT_ONCE = 4;
const PER_SERVER = 2;
/** A refusal that may be the server's mood, not the link's: asked once more after this. */
const RETRY_MS = 2000;
/** Smaller than any film or episode: an addon's placeholder clip ("not cached", "expired"). */
// ponytail: fixed floor; a short or very compressed episode under this would read as dead.
const PLACEHOLDER_BYTES = 20e6;
const KEEP_MS = 10 * 60_000;
// Past KEEP_MS a result is still shown, marked stale, while it is tested again (back from a long
// watch, every row went back to testing at once, 2026-12-08); dropped after this.
const STALE_MS = 60 * 60_000;

type Link = { url: string; headers?: Record<string, string> };
type Job = Link & { key: string };
const results = new Map<string, LinkCheck & { at: number }>();
const pending = new Set<string>();
const queue: Job[] = [];
const busy = new Map<string, number>();
let running = 0;
/** While a video loads or plays, tests wait: on a slow line they take the video's bandwidth. */
let holds = 0;
/** Hosts past a limit (PixelDrain's 403 codes), when they were: their links wait [FAIL_MS]. */
const blocked = new Map<string, number>();
let stop = new AbortController();
const listeners = new Set<() => void>();
/** Links whose server the player found can't skip: like a file with no index, for the session. */
const noSeek = new Set<string>();
let version = 0;
/** Listeners (each re-ranks a whole title) hear changes at most this often; the last change always lands. */
const NOTIFY_MS = 1500;
let notified = 0;
let notifyTimer: ReturnType<typeof setTimeout> | undefined;
function notify() {
    if (notifyTimer) { return; }
    notifyTimer = setTimeout(() => {
        notifyTimer = undefined;
        notified = Date.now();
        version += 1;
        listeners.forEach(l => l());
    }, Math.max(0, notified + NOTIFY_MS - Date.now()));
}

export const hostOf = (url: string) => /^[a-z]+:\/\/([^/?#]+)/i.exec(url)?.[1] ?? '';
/** A playlist's line as a full link (RN's URL can't resolve relative links). */
function resolve(line: string, base: string): string {
    if (/^[a-z]+:\/\//i.test(line)) { return line; }
    const origin = /^[a-z]+:\/\/[^/?#]+/i.exec(base)![0];
    if (line.startsWith('//')) { return base.split(':')[0] + ':' + line; }
    if (line.startsWith('/')) { return origin + line; }
    return base.split(/[?#]/)[0].replace(/[^/]*$/, '') + line;
}

/** Bytes as text, a piece at a time: one call with 64 K arguments overflows the stack. */
function asText(b: Uint8Array): string {
    let out = '';
    for (let i = 0; i < b.length; i += 4096) { out += String.fromCharCode(...b.subarray(i, i + 4096)); }
    return out;
}
const PLAYLIST = /mpegurl|dash\+xml/i;
/** An HLS playlist: followed to its first piece of video. */
const isHls = (type: string, head: Uint8Array) => /mpegurl/i.test(type) || /^\s*#EXTM3U/.test(asText(head.subarray(0, 16)));
/** A DASH manifest: it plays; its pieces are named by templates, so the manifest's answer is the start. */
/** A server on this device or the home network, as native's PlayerErrorPolicy.isHomeNetwork says. */
export function homeNetwork(url: string): boolean {
    const host = (/^[a-z]+:\/\/(?:[^@/]*@)?(\[[^\]]+\]|[^/:?#]+)/i.exec(url)?.[1] ?? '').replace(/^\[|\]$/g, '').toLowerCase();
    if (!host) { return false; }
    return host === 'localhost' || host.startsWith('127.') || host === '::1' || host.endsWith('.local')
        || (!host.includes('.') && !host.includes(':'))
        || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(host)
        || (host.includes(':') && (host.startsWith('fd') || host.startsWith('fe80')));
}

/** An error or sign-in page, not video (a piece not read, too big to read: not judged): some hosts name real pieces `.html`, so the bytes decide. */
const isPage = (head: Uint8Array) => head.length > 0 && /^\s*(<!doctype|<html|<\?xml|[{[])/i.test(asText(head.subarray(0, 32)));
const isDash = (type: string, head: Uint8Array) => /dash\+xml/i.test(type) || /^\s*(<\?xml|<MPD)/.test(asText(head.subarray(0, 16)));

/**
 * An HLS master playlist: the sharpest stream's link, quality and codec (what the player ends up
 * on). A media playlist: its first piece of video.
 */
function nextInPlaylist(text: string, base: string): { url: string; quality?: string; codec?: string; bw?: number } | undefined {
    const lines = text.split(/\r?\n/).map(l => l.trim());
    const streams = lines.flatMap((l, i) => {
        if (!l.startsWith('#EXT-X-STREAM-INF')) { return []; }
        const url = lines.slice(i + 1).find(x => x && !x.startsWith('#'));
        const res = /RESOLUTION=(\d+)x(\d+)/.exec(l);
        const codecs = /CODECS="([^"]*)"/.exec(l)?.[1] ?? '';
        return url ? [{
            url: resolve(url, base),
            bw: Number(/[^-]BANDWIDTH=(\d+)/.exec(l)?.[1] ?? 0),
            quality: res ? qualityOfSize(Number(res[1]), Number(res[2])) : undefined,
            codec: /hvc1|hev1/.test(codecs) ? 'HEVC' : /avc1/.test(codecs) ? 'H.264' : /av01/.test(codecs) ? 'AV1' : undefined,
        }] : [];
    });
    if (streams.length) { return streams.reduce((a, s) => (s.bw > a.bw ? s : a)); }
    const piece = lines.find(l => l && !l.startsWith('#'));
    return piece ? { url: resolve(piece, base) } : undefined;
}

type Answer = { status: number; type: string; bytes?: number; head: Uint8Array; url: string; note?: string };

/** PixelDrain's 403 for a limit of its own (pixeldrain.net/api): the server, not the link, says no. */
export const LIMITS = /captcha_required|max_concurrent_downloads|download_limited|transfer_limit_exceeded|download_limit_exceeded|hotlink_detected/;

async function ask(url: string, headers: Record<string, string> | undefined, signal: AbortSignal, from = 0, n = READ_BYTES): Promise<Answer> {
    const t0 = Date.now();
    const r = await fetch(url, { headers: { 'User-Agent': USER_AGENT, ...headers, Range: `bytes=${from}-${from + n - 1}` }, signal });
    const type = r.headers.get('content-type') ?? '';
    const total = /\/(\d+)\s*$/.exec(r.headers.get('content-range') ?? '')?.[1];
    const bytes = total ? Number(total) : r.status === 200 ? Number(r.headers.get('content-length')) || undefined : undefined;
    // A server that ignores Range would send the whole film: headers only then (a playlist, short
    // and often of no stated length, is read).
    // Of no stated length: read only if it names itself text (a playlist or an error page); anything else
    // could be the film, read whole for 15 s (an HLS playlist named otherwise: the player opens it as one).
    // RN's fetch can't stream, so a body over READ_BYTES (a 1 MB playlist froze the TV's JS for 4 s)
    // is never read: the request is dropped by checkLink's abort, and the link stays unknown.
    const whole = r.status === 200 && (bytes ? bytes > READ_BYTES : !PLAYLIST.test(type) && !/text|json|xml/i.test(type));
    const read = (r.status === 200 || r.status === 206) && !whole;
    const head = read ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array(0);
    // A refusal's reason (short: a JSON or XML error).
    const small = Number(r.headers.get('content-length') ?? 0) <= READ_BYTES;
    const note = r.status === 403 && small ? (await r.text().catch(() => '')).slice(0, 200) : undefined;
    trace('links', () => `  http ${r.status} ${type || '-'} size=${bytes ? `${(bytes / 1e9).toFixed(2)}GB` : '?'} read=${head.length}B in ${Date.now() - t0}ms ${short(url)}${r.url && r.url !== url ? ` -> ${short(r.url)}` : ''}${note ? ` said: ${note.replace(/\s+/g, ' ')}` : ''}`);
    return { status: r.status, type, bytes, head, url: r.url || url, note };
}

/** What the link answered: video, how soon, its real size and what it holds; or not. Pure but for the requests. */
export async function checkLink(url: string, headers?: Record<string, string>, retry = true, outer?: AbortSignal): Promise<LinkCheck> {
    const abort = new AbortController();
    // Already stopped (a video started during the retry's wait): a listener added now never hears it.
    if (outer?.aborted) { abort.abort(); }
    outer?.addEventListener('abort', () => abort.abort());
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    const t0 = Date.now();
    try {
        let a = await ask(url, headers, abort.signal);
        let facts: LinkCheck = {};
        // A stream: its playlists down to the first piece of video, which is when the picture can start.
        if (a.status < 300 && isDash(a.type, a.head)) { return { ok: true, startMs: Date.now() - t0, stream: 'dash' }; }
        for (let hops = 0; a.status < 300 && isHls(a.type, a.head) && hops < 3; hops++) {
            if (!a.head.length) { return {}; } // too big to read: not judged
            const next = nextInPlaylist(asText(a.head), a.url);
            if (!next) { return { ok: false }; }
            facts = { quality: next.quality ?? facts.quality, codec: next.codec ?? facts.codec, bitrate: next.bw || facts.bitrate };
            a = await ask(next.url, headers, abort.signal);
            // The first piece must be video: an expired token's error page answered 200 too.
            if ((a.status === 200 || a.status === 206) && !isHls(a.type, a.head)) {
                return isPage(a.head) ? { ok: false } : { ok: true, startMs: Date.now() - t0, media: a.url, stream: 'hls', ...facts };
            }
        }
        // The server's own limit: asking again only lengthens it; all its links wait.
        if (a.status === 403 && LIMITS.test(a.note ?? '')) { return { ok: false, refused: true, limited: hostOf(a.url) }; }
        if (a.status === 403 || a.status === 429 || a.status >= 500) {
            if (retry) {
                clearTimeout(timer);
                await new Promise(r => setTimeout(r, RETRY_MS));
                return checkLink(url, headers, false, outer);
            }
            // Refused twice: dead for now ([FAIL_MS]), then tested again. A server down all evening
            // read as unknown and stayed in the fallbacks (2026-12-07).
            return { ok: false, refused: true };
        }
        if ((a.status !== 200 && a.status !== 206) || /text\/html|json/i.test(a.type) || (a.bytes && a.bytes < PLACEHOLDER_BYTES)) {
            return { ok: false, bytes: a.bytes };
        }
        const startMs = Date.now() - t0;
        // The whole file for a range: the server can't skip, so a resume or a jump would download all
        // before it (and the index at the end, every start). Like a file with no index.
        // Not on this device or the home network: the player lets those read on (PlayerErrorPolicy.isHomeNetwork).
        if (a.status === 200) { return { ok: true, startMs, bytes: a.bytes, media: a.url, noIndex: !homeNetwork(a.url) }; }
        return { ok: true, startMs, bytes: a.bytes, media: a.url, ...await moreTracks(a.url, headers, readFacts(a.head), abort.signal) };
    } catch (e) {
        // No video in time, or the connection dropped (mobile data blips): unknown, not dead. Only a
        // server's answer marks a link dead.
        trace('links', `  check gave nothing after ${Date.now() - t0}ms (${abort.signal.aborted ? 'timed out or paused' : String(e)}) ${short(url)}`);
        return {};
    } finally {
        clearTimeout(timer);
        abort.abort();
    }
}

/** An MP4's tracks past the first read, each from its own place (one small read each); what is known if one fails. */
async function moreTracks(url: string, headers: Record<string, string> | undefined, facts: Mp4Facts, signal: AbortSignal) {
    let f = facts;
    try {
        for (let i = 0; f.more && i < MAX_TRACKS; i++) {
            const a = await ask(url, headers, signal, f.more.at, TRACK_BYTES);
            if (a.status !== 206) { break; }
            f = readMp4At(a.head, f);
        }
    } catch { /* out of time: what was read stands */ }
    const out: Mp4Facts = { ...f };
    delete out.more;
    return out;
}

const keyOf = (net: string, url: string) => `${net} ${url}`;

/** This host's links wait [FAIL_MS]; its waiting checks run once that is over. */
function blockHost(host: string) {
    trace('links', `${host} is past its limit: its links wait ${FAIL_MS / 60_000} min`);
    blocked.set(host, Date.now());
    setTimeout(next, FAIL_MS + 100);
}

/** A host still past its limit at `now`. */
const isBlocked = (url: string, now: number) => now - (blocked.get(hostOf(url)) ?? -Infinity) < FAIL_MS;

/**
 * The results so far on this kind of connection (`wifi`, `mobile` …), by URL. Old ones dropped: links
 * expire; a refused or failed one after [FAIL_MS], so it is tested again (servers come back). A link
 * on a host past its limit reads dead until the host's wait ends.
 */
export function checkedLinks(net: string, now = Date.now()): ReadonlyMap<string, LinkCheck> {
    const out = new Map<string, LinkCheck>();
    for (const [key, c] of results) {
        const age = now - c.at;
        if (age > (c.refused ? FAIL_MS : STALE_MS)) { results.delete(key); } else if (key.startsWith(net + ' ')) {
            const url = key.slice(net.length + 1);
            const shown = age > KEEP_MS ? { ...c, stale: true } : c;
            out.set(url, isBlocked(url, now) || (c.media && isBlocked(c.media, now)) ? { ...shown, ok: false, refused: true } : shown);
        }
    }
    for (const url of noSeek) { out.set(url, { ...out.get(url), noIndex: true }); }
    return out;
}

/**
 * This link failed to play: dead on every connection for [FAIL_MS], then tested again before it can
 * be picked (owner, 2026-12-08: the instant re-pick was the harm; free servers come back). `net`:
 * the connection it failed on (other kinds tried so far are marked too). `host`: the server refused
 * for a limit of its own (PixelDrain), so all its links wait too.
 */
export function markFailed(url: string, net: string, host?: string) {
    trace('links', `failed, skipped for ${FAIL_MS / 60_000} min: ${short(url)}${host ? ` (and every link on ${host})` : ''}`);
    const now = Date.now();
    const nets = new Set([net, ...[...results.keys()].map(k => k.slice(0, k.indexOf(' ')))]);
    for (const n of nets) { results.set(keyOf(n, url), { ok: false, refused: true, at: now }); }
    if (host) { blockHost(host); }
    notify();
}

/** Forgets these links' results on every connection: the user asked for them to be tested again. */
export function forgetLinks(urls: string[]) {
    trace('links', `forget ${urls.map(short).join(', ')}`);
    const drop = new Set(urls);
    for (const key of [...results.keys()]) { if (drop.has(key.slice(key.indexOf(' ') + 1))) { results.delete(key); } }
    notify();
}

/** The player found this link's server sends the whole file when asked to start partway. */
export function markNoSeek(url: string) {
    trace('links', `can't skip: ${short(url)}`);
    noSeek.add(url);
    notify();
}

/** Tries these links on this connection (each once, in this order) in the background; listeners hear each result. */
export function checkLinks(links: Link[], net: string) {
    for (const link of links) {
        const key = keyOf(net, link.url);
        const had = results.get(key);
        if ((had && Date.now() - had.at <= (had.refused ? FAIL_MS : KEEP_MS)) || pending.has(key)) { continue; }
        pending.add(key);
        queue.push({ ...link, key });
    }
    // The newest order wins (it knows the latest results): those still waiting move to it; others
    // (another title, another connection) keep their order after them.
    const pos = new Map(links.map((l, i) => [keyOf(net, l.url), i]));
    const front = queue.filter(j => pos.has(j.key)).sort((a, b) => pos.get(a.key)! - pos.get(b.key)!);
    queue.splice(0, queue.length, ...front, ...queue.filter(j => !pos.has(j.key)));
    next();
}

function next() {
    const now = Date.now();
    while (running < AT_ONCE && !holds) {
        // A host past its limit: its links wait (each request could lengthen the limit).
        const i = queue.findIndex(l => (busy.get(hostOf(l.url)) ?? 0) < PER_SERVER && !isBlocked(l.url, now));
        if (i < 0) { return; }
        const { url, headers, key } = queue.splice(i, 1)[0];
        const host = hostOf(url);
        running += 1;
        trace('links', `check start ${short(url)} (waiting: ${queue.length})`);
        busy.set(host, (busy.get(host) ?? 0) + 1);
        const { signal } = stop;
        checkLink(url, headers, true, signal).then(c => {
            running -= 1;
            busy.set(host, busy.get(host)! - 1);
            // Cut short by a video starting: asked again after it, not a result.
            if (signal.aborted) { trace('links', `paused by a video, asked again later: ${short(url)}`); queue.unshift({ url, headers, key }); return; }
            pending.delete(key);
            if (c.limited) { blockHost(c.limited); }
            trace('links', () => `CHECK ${short(url)}: ${c.ok === undefined ? 'unknown' : c.ok ? `ok first video ${c.startMs}ms ${c.quality ?? ''} ${c.codec ?? ''}${c.hdr ? ' HDR' : ''} ${c.bytes ? `${(c.bytes / 1e9).toFixed(2)}GB` : ''} audio=${c.audio?.join(',') ?? '?'}${c.minutes ? ` ${Math.round(c.minutes)}min` : ''}${c.noIndex ? ' NO INDEX' : ''}${c.bitrate ? ` bitrate=${mbps(c.bitrate / 8)}` : ''}` : c.refused ? 'REFUSED (tested again in 2 min)' : 'DEAD'}`);
            // A new result, a new time: a re-test after a refusal starts its own wait.
            results.set(key, { ...c, at: Date.now() });
            notify();
            // Measuring trial (linkProbe.ts): holds this slot until the reader is done; never stored or shown.
            if (!holds && !c.limited && probeWanted(key)) {
                running += 1;
                busy.set(host, busy.get(host)! + 1);
                probeLink(key, url, headers, c).finally(() => {
                    running -= 1;
                    busy.set(host, busy.get(host)! - 1);
                    next();
                    if (!queue.length && !running) { probesDry(); }
                });
            }
            next();
        });
    }
}

/** The page that asked is gone: its tests still waiting are dropped (running ones finish). */
export function cancelWaiting() {
    cancelProbes();
    if (!queue.length) { return; }
    trace('links', `dropped ${queue.length} waiting checks`);
    for (const j of queue) { pending.delete(j.key); }
    queue.length = 0;
}

export const LinkChecks = {
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    version: () => version,
    /**
     * A video loading or playing: tests stop (those running are asked again after) until every
     * hold is released. A count, as the next player opens before the last one closes.
     */
    hold() {
        holds += 1;
        if (holds === 1) { trace('links', `held for a video (running ${running}, waiting ${queue.length})`); }
        if (holds === 1) { stop.abort(); stop = new AbortController(); cancelProbes(); }
        return () => { holds -= 1; if (!holds) { trace('links', `released (waiting ${queue.length})`); next(); } };
    },
    /** Tests still running or waiting. */
    busy: () => running > 0 || queue.length > 0,
};

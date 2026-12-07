// Trying a source's link before Play trusts it (docs/ux-overhaul.md §4), the way the player will:
// the same headers, and a stream's playlist followed down to its first piece of video. It measures
// how long the video takes to arrive (what "starts in seconds" means) and reads the first 64 KB for
// what the file really is ([readMkv]). A dead link, a web page or an addon's short "not available"
// clip goes last; the real size replaces the label's. Results by connection and URL, shared by every
// screen, so a link is tried once on each kind of connection.
import { mbps, short, trace } from '@/utils/trace';
import { USER_AGENT } from './http';
import { qualityOfSize, readFacts, readMp4At, type Mp4Facts } from './mkv';
import { fileOf, type LinkCheck } from './rank';

/** A link with no video in 15 s: unknown, never recommended (the player itself waits while data comes). */
const TIMEOUT_MS = 15_000;
const READ_BYTES = 65536;
/** An MP4 track's head (its language and kind), and how many tracks past the first read are read. */
const TRACK_BYTES = 4096;
const MAX_TRACKS = 4;
const SPEED_BYTES = 1 << 20;
const SPEED_TIMEOUT_MS = 15_000;
/** Links tried at once, and on one server: servers refuse a crowd of requests (HTTP 429, 403). */
const AT_ONCE = 4;
const PER_SERVER = 2;
/** A refusal that may be the server's mood, not the link's: asked once more after this. */
const RETRY_MS = 2000;
/** Smaller than any film or episode: an addon's placeholder clip ("not cached", "expired"). */
// ponytail: fixed floor; a short or very compressed episode under this would read as dead.
const PLACEHOLDER_BYTES = 20e6;
const KEEP_MS = 10 * 60_000;

type Link = { url: string; headers?: Record<string, string> };
type Job = Link & { key: string; speed?: string };
const results = new Map<string, LinkCheck & { at: number }>();
const pending = new Set<string>();
const queue: Job[] = [];
const busy = new Map<string, number>();
let running = 0;
/** While a video loads or plays, tests wait: on a slow line they take the video's bandwidth. */
let holds = 0;
/** A speed test is running (alone). */
let timing = false;
let stop = new AbortController();
const listeners = new Set<() => void>();
/** Links whose server the player found can't skip: like a file with no index, for the session. */
const noSeek = new Set<string>();
let version = 0;

const hostOf = (url: string) => /^[a-z]+:\/\/([^/?#]+)/i.exec(url)?.[1] ?? '';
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

type Answer = { status: number; type: string; bytes?: number; head: Uint8Array; url: string };

async function ask(url: string, headers: Record<string, string> | undefined, signal: AbortSignal, from = 0, n = READ_BYTES): Promise<Answer> {
    const t0 = Date.now();
    const r = await fetch(url, { headers: { 'User-Agent': USER_AGENT, ...headers, Range: `bytes=${from}-${from + n - 1}` }, signal });
    const type = r.headers.get('content-type') ?? '';
    const total = /\/(\d+)\s*$/.exec(r.headers.get('content-range') ?? '')?.[1];
    const bytes = total ? Number(total) : r.status === 200 ? Number(r.headers.get('content-length')) || undefined : undefined;
    // A server that ignores Range would send the whole film: headers only then (a playlist, short
    // and often of no stated length, is read).
    const whole = r.status === 200 && !PLAYLIST.test(type) && (bytes ? bytes > READ_BYTES : /video|octet-stream/i.test(type));
    const read = (r.status === 200 || r.status === 206) && !whole;
    const head = read ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array(0);
    trace('links', () => `  http ${r.status} ${type || '-'} size=${bytes ? `${(bytes / 1e9).toFixed(2)}GB` : '?'} read=${head.length}B in ${Date.now() - t0}ms ${short(url)}${r.url && r.url !== url ? ` -> ${short(r.url)}` : ''}`);
    return { status: r.status, type, bytes, head, url: r.url || url };
}

/** What the link answered: video, how soon, its real size and what it holds; or not. Pure but for the requests. */
export async function checkLink(url: string, headers?: Record<string, string>, retry = true, outer?: AbortSignal): Promise<LinkCheck> {
    const abort = new AbortController();
    outer?.addEventListener('abort', () => abort.abort());
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    const t0 = Date.now();
    try {
        let a = await ask(url, headers, abort.signal);
        let facts: LinkCheck = {};
        // A stream: its playlists down to the first piece of video, which is when the picture can start.
        if (a.status < 300 && isDash(a.type, a.head)) { return { ok: true, startMs: Date.now() - t0 }; }
        for (let hops = 0; a.status < 300 && isHls(a.type, a.head) && hops < 3; hops++) {
            const next = nextInPlaylist(asText(a.head), a.url);
            if (!next) { return { ok: false }; }
            facts = { quality: next.quality ?? facts.quality, codec: next.codec ?? facts.codec, bitrate: next.bw || facts.bitrate };
            a = await ask(next.url, headers, abort.signal);
            if (a.status < 300 && !isHls(a.type, a.head)) { return { ok: true, startMs: Date.now() - t0, media: a.url, ...facts }; }
        }
        if (a.status === 403 || a.status === 429 || a.status >= 500) {
            if (retry) {
                clearTimeout(timer);
                await new Promise(r => setTimeout(r, RETRY_MS));
                return checkLink(url, headers, false, outer);
            }
            // Busy twice, not dead: says nothing about the link.
            if (a.status !== 403) { return {}; }
        }
        if ((a.status !== 200 && a.status !== 206) || /text\/html|json/i.test(a.type) || (a.bytes && a.bytes < PLACEHOLDER_BYTES)) {
            return { ok: false, bytes: a.bytes };
        }
        const startMs = Date.now() - t0;
        // The whole file for a range: the server can't skip, so a resume or a jump would download all
        // before it (and the index at the end, every start). Like a file with no index.
        if (a.status === 200) { return { ok: true, startMs, bytes: a.bytes, media: a.url, noIndex: true }; }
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

/**
 * The link's real speed, bytes per second: 1 MB of its video timed from the first byte (Media3
 * trusts no estimate under 512 KB; a smaller read mostly times the connection's start-up). Pure
 * but for the request; undefined when it couldn't be read in time.
 */
export async function measureSpeed(media: string, headers?: Record<string, string>, outer?: AbortSignal): Promise<number | undefined> {
    const abort = new AbortController();
    outer?.addEventListener('abort', () => abort.abort());
    const timer = setTimeout(() => abort.abort(), SPEED_TIMEOUT_MS);
    const t0 = Date.now();
    try {
        const r = await fetch(media, { headers: { 'User-Agent': USER_AGENT, ...headers, Range: `bytes=0-${SPEED_BYTES - 1}` }, signal: abort.signal });
        if (r.status !== 206 && r.status !== 200) { trace('speed', `  http ${r.status}: not measured ${short(media)}`); return undefined; }
        // A server that ignores Range would send the whole film.
        if (r.status === 200 && Number(r.headers.get('content-length') ?? Infinity) > SPEED_BYTES * 4) { return undefined; }
        const t = Date.now();
        const got = (await r.arrayBuffer()).byteLength;
        const bps = got >= SPEED_BYTES / 4 ? got / Math.max((Date.now() - t) / 1000, 0.05) : undefined;
        trace('speed', `  ${got >> 10}KB in ${Date.now() - t}ms (first byte after ${t - t0}ms) = ${mbps(bps)} ${short(media)}`);
        return bps;
    } catch (e) {
        // Not even 1 MB in 15 s: under 0.6 Mbps, too slow for any film.
        trace('speed', `  failed after ${Date.now() - t0}ms (${abort.signal.aborted ? (outer?.aborted ? 'paused for a video' : 'too slow: counted 0') : String(e)}) ${short(media)}`);
        return abort.signal.aborted ? 0 : undefined;
    } finally {
        clearTimeout(timer);
        abort.abort();
    }
}

const keyOf = (net: string, url: string) => `${net} ${url}`;

/**
 * The results so far on this kind of connection (`wifi`, `mobile` …), by URL. Old ones dropped: links
 * expire. Links to one file share its speed test: it is tested once ([linksToMeasure]).
 */
export function checkedLinks(net: string, now = Date.now()): ReadonlyMap<string, LinkCheck> {
    const out = new Map<string, LinkCheck>();
    const speed = new Map<string, number>();
    for (const [key, c] of results) {
        if (now - c.at > KEEP_MS) { results.delete(key); } else if (key.startsWith(net + ' ')) {
            out.set(key.slice(net.length + 1), c);
            if (c.media && c.bps !== undefined) { speed.set(fileOf(c.media), c.bps); }
        }
    }
    for (const [url, c] of out) {
        const bps = c.media && c.bps === undefined ? speed.get(fileOf(c.media)) : undefined;
        if (bps !== undefined) { out.set(url, { ...c, bps }); }
    }
    for (const url of noSeek) { out.set(url, { ...out.get(url), noIndex: true }); }
    return out;
}

/** Forgets these links' results on every connection: the user asked for them to be tested again. */
export function forgetLinks(urls: string[]) {
    trace('links', `forget ${urls.map(short).join(', ')}`);
    const drop = new Set(urls);
    for (const key of [...results.keys()]) { if (drop.has(key.slice(key.indexOf(' ') + 1))) { results.delete(key); } }
    version += 1;
    listeners.forEach(l => l());
}

/** The player found this link's server sends the whole file when asked to start partway. */
export function markNoSeek(url: string) {
    trace('links', `can't skip: ${short(url)}`);
    noSeek.add(url);
    version += 1;
    listeners.forEach(l => l());
}

/** Times these links' video on this connection (each once, after its check), in the background ([measureSpeed]). */
export function measureLinks(links: Link[], net: string) {
    for (const link of links) {
        const key = keyOf(net, link.url);
        const c = results.get(key);
        if (!c?.media || c.timed || pending.has(key)) { continue; }
        pending.add(key);
        // Ahead of the link checks still waiting: Recommended needs these, and a film has 100+ links.
        queue.unshift({ ...link, key, speed: c.media });
    }
    next();
}

/** Tries these links on this connection (each once, in this order) in the background; listeners hear each result. */
export function checkLinks(links: Link[], net: string) {
    for (const link of links) {
        const key = keyOf(net, link.url);
        if (results.has(key) || pending.has(key)) { continue; }
        pending.add(key);
        queue.push({ ...link, key });
    }
    next();
}

function next() {
    while (running < AT_ONCE && !holds && !timing) {
        const i = queue.findIndex(l => (busy.get(hostOf(l.url)) ?? 0) < PER_SERVER);
        if (i < 0) { return; }
        // A speed test runs alone: tests beside it would share the line and it would read low.
        if (queue[i].speed && running > 0) { return; }
        const { url, headers, key, speed } = queue.splice(i, 1)[0];
        const host = hostOf(url);
        running += 1;
        timing = !!speed;
        trace(speed ? 'speed' : 'links', `${speed ? 'speed test' : 'check'} start ${short(url)} (waiting: ${queue.length})`);
        busy.set(host, (busy.get(host) ?? 0) + 1);
        const { signal } = stop;
        const job: Promise<LinkCheck> = speed
            ? measureSpeed(speed, headers, signal).then(bps => ({ ...results.get(key), bps, timed: true }))
            : checkLink(url, headers, true, signal);
        job.then(c => {
            running -= 1;
            if (speed) { timing = false; }
            busy.set(host, busy.get(host)! - 1);
            // Cut short by a video starting: asked again after it, not a result.
            if (signal.aborted) { trace('links', `paused by a video, asked again later: ${short(url)}`); queue.unshift({ url, headers, key, speed }); return; }
            pending.delete(key);
            trace(speed ? 'speed' : 'links', () => `${speed ? 'SPEED' : 'CHECK'} ${short(url)}: ${speed ? mbps(c.bps)
                : c.ok === undefined ? 'unknown' : c.ok ? `ok first video ${c.startMs}ms ${c.quality ?? ''} ${c.codec ?? ''}${c.hdr ? ' HDR' : ''} ${c.bytes ? `${(c.bytes / 1e9).toFixed(2)}GB` : ''} audio=${c.audio?.join(',') ?? '?'}${c.noIndex ? ' NO INDEX' : ''}${c.bitrate ? ` bitrate=${mbps(c.bitrate / 8)}` : ''}` : 'DEAD'}`);
            results.set(key, { ...c, at: results.get(key)?.at ?? Date.now() });
            version += 1;
            listeners.forEach(l => l());
            next();
        });
    }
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
        if (holds === 1) { stop.abort(); stop = new AbortController(); }
        return () => { holds -= 1; if (!holds) { trace('links', `released (waiting ${queue.length})`); next(); } };
    },
    /** Tests still running or waiting. */
    busy: () => running > 0 || queue.length > 0,
};

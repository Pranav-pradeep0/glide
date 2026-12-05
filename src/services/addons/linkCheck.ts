// Trying a source's link before Play trusts it (docs/ux-overhaul.md §4), the way the player will:
// the same headers, and a stream's playlist followed down to its first piece of video. It measures
// how long the video takes to arrive (what "starts in seconds" means) and reads the first 64 KB for
// what the file really is ([readMkv]). A dead link, a web page or an addon's short "not available"
// clip goes last; the real size replaces the label's. Results by connection and URL, shared by every
// screen, so a link is tried once on each kind of connection.
import { USER_AGENT } from './http';
import { qualityOfSize, readMkv } from './mkv';
import type { LinkCheck } from './rank';

/** The player gives up on a source with no picture after 15 s: one slower than that won't play. */
const TIMEOUT_MS = 15_000;
const READ_BYTES = 65536;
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
const results = new Map<string, LinkCheck & { at: number }>();
const pending = new Set<string>();
const queue: (Link & { key: string })[] = [];
const busy = new Map<string, number>();
let running = 0;
const listeners = new Set<() => void>();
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
function nextInPlaylist(text: string, base: string): { url: string; quality?: string; codec?: string } | undefined {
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

async function ask(url: string, headers: Record<string, string> | undefined, signal: AbortSignal): Promise<Answer> {
    const r = await fetch(url, { headers: { 'User-Agent': USER_AGENT, ...headers, Range: `bytes=0-${READ_BYTES - 1}` }, signal });
    const type = r.headers.get('content-type') ?? '';
    const total = /\/(\d+)\s*$/.exec(r.headers.get('content-range') ?? '')?.[1];
    const bytes = total ? Number(total) : r.status === 200 ? Number(r.headers.get('content-length')) || undefined : undefined;
    // A server that ignores Range would send the whole film: headers only then (a playlist, short
    // and often of no stated length, is read).
    const whole = r.status === 200 && !PLAYLIST.test(type) && (bytes ? bytes > READ_BYTES : /video|octet-stream/i.test(type));
    const read = (r.status === 200 || r.status === 206) && !whole;
    return { status: r.status, type, bytes, head: read ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array(0), url: r.url || url };
}

/** What the link answered: video, how soon, its real size and what it holds; or not. Pure but for the requests. */
export async function checkLink(url: string, headers?: Record<string, string>, retry = true): Promise<LinkCheck> {
    const abort = new AbortController();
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
            facts = { quality: next.quality ?? facts.quality, codec: next.codec ?? facts.codec };
            a = await ask(next.url, headers, abort.signal);
            if (a.status < 300 && !isHls(a.type, a.head)) { return { ok: true, startMs: Date.now() - t0, ...facts }; }
        }
        if (a.status === 403 || a.status === 429 || a.status >= 500) {
            if (retry) {
                clearTimeout(timer);
                await new Promise(r => setTimeout(r, RETRY_MS));
                return checkLink(url, headers, false);
            }
            // Busy twice, not dead: says nothing about the link.
            if (a.status !== 403) { return {}; }
        }
        if ((a.status !== 200 && a.status !== 206) || /text\/html|json/i.test(a.type) || (a.bytes && a.bytes < PLACEHOLDER_BYTES)) {
            return { ok: false, bytes: a.bytes };
        }
        return { ok: true, startMs: Date.now() - t0, bytes: a.bytes, ...readMkv(a.head) };
    } catch {
        // No video in time: it won't start before the player gives up. Unknown, not dead.
        return abort.signal.aborted ? {} : { ok: false };
    } finally {
        clearTimeout(timer);
        abort.abort();
    }
}

const keyOf = (net: string, url: string) => `${net} ${url}`;

/** The results so far on this kind of connection (`wifi`, `mobile` …), by URL. Old ones dropped: links expire. */
export function checkedLinks(net: string, now = Date.now()): ReadonlyMap<string, LinkCheck> {
    const out = new Map<string, LinkCheck>();
    for (const [key, c] of results) {
        if (now - c.at > KEEP_MS) { results.delete(key); } else if (key.startsWith(net + ' ')) { out.set(key.slice(net.length + 1), c); }
    }
    return out;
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
    while (running < AT_ONCE) {
        const i = queue.findIndex(l => (busy.get(hostOf(l.url)) ?? 0) < PER_SERVER);
        if (i < 0) { return; }
        const { url, headers, key } = queue.splice(i, 1)[0];
        const host = hostOf(url);
        running += 1;
        busy.set(host, (busy.get(host) ?? 0) + 1);
        checkLink(url, headers).then(c => {
            running -= 1;
            busy.set(host, busy.get(host)! - 1);
            pending.delete(key);
            results.set(key, { ...c, at: Date.now() });
            version += 1;
            listeners.forEach(l => l());
            next();
        });
    }
}

export const LinkChecks = {
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    version: () => version,
};

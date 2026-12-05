// Trying a source's link before Play trusts it (docs/ux-overhaul.md §4): the file's first 64 KB,
// enough to read what it really is ([readMkv]). A dead link, a web page or an addon's short "not
// available" clip goes last; the real size replaces the label's. Results by URL, shared by every
// screen, so a link is tried once.
import { USER_AGENT } from './http';
import { readMkv } from './mkv';
import type { LinkCheck } from './rank';

const TIMEOUT_MS = 6000;
const READ_BYTES = 65536;
/** Links tried at once: a film can have 80, and each is a connection. */
const AT_ONCE = 4;
/** Smaller than any film or episode: an addon's placeholder clip ("not cached", "expired"). */
// ponytail: fixed floor; a short or very compressed episode under this would read as dead.
const PLACEHOLDER_BYTES = 20e6;
const KEEP_MS = 10 * 60_000;

const results = new Map<string, LinkCheck & { at: number }>();
const pending = new Set<string>();
const queue: { url: string; headers?: Record<string, string> }[] = [];
let running = 0;
const listeners = new Set<() => void>();
let version = 0;

/** A stream's index (HLS, DASH): it plays, but its size says nothing about the video's. */
const isIndex = (type: string, head: Uint8Array) =>
    /mpegurl|dash\+xml/i.test(type) || /^\s*(#EXTM3U|<\?xml|<MPD)/.test(String.fromCharCode(...head.subarray(0, 16)));

/** What the link answered: video of a real size and what it holds, or not. Pure but for the request. */
export async function checkLink(url: string, headers?: Record<string, string>): Promise<LinkCheck> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
        const r = await fetch(url, { headers: { 'User-Agent': USER_AGENT, ...headers, Range: `bytes=0-${READ_BYTES - 1}` }, signal: abort.signal });
        // Busy, not dead: says nothing about the link.
        if (r.status === 429 || r.status === 503) { return {}; }
        const type = r.headers.get('content-type') ?? '';
        const total = /\/(\d+)\s*$/.exec(r.headers.get('content-range') ?? '')?.[1];
        const bytes = total ? Number(total) : r.status === 200 ? Number(r.headers.get('content-length')) || undefined : undefined;
        if ((r.status !== 200 && r.status !== 206) || /text\/html|json/i.test(type)) { return { ok: false, bytes }; }
        // A server that ignores Range would send the whole film: headers only then.
        if (r.status === 200 && (!bytes || bytes > READ_BYTES)) { return { ok: !(bytes && bytes < PLACEHOLDER_BYTES), bytes }; }
        const head = new Uint8Array(await r.arrayBuffer());
        if (isIndex(type, head)) { return { ok: true }; }
        if (bytes && bytes < PLACEHOLDER_BYTES) { return { ok: false, bytes }; }
        return { ok: true, bytes, ...readMkv(head) };
    } catch {
        // No answer in time says nothing: debrid links often take longer to resolve than this.
        return abort.signal.aborted ? {} : { ok: false };
    } finally {
        clearTimeout(timer);
        abort.abort();
    }
}

/** The results so far, by URL. Old ones dropped: debrid links expire. */
export function checkedLinks(now = Date.now()): ReadonlyMap<string, LinkCheck> {
    for (const [url, c] of results) { if (now - c.at > KEEP_MS) { results.delete(url); } }
    return results;
}

/** Tries these links (each once, in this order, [AT_ONCE] at a time) in the background; listeners hear each result. */
export function checkLinks(links: { url: string; headers?: Record<string, string> }[]) {
    for (const link of links) {
        if (results.has(link.url) || pending.has(link.url)) { continue; }
        pending.add(link.url);
        queue.push(link);
    }
    next();
}

function next() {
    while (running < AT_ONCE && queue.length) {
        const { url, headers } = queue.shift()!;
        running += 1;
        checkLink(url, headers).then(c => {
            running -= 1;
            pending.delete(url);
            results.set(url, { ...c, at: Date.now() });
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

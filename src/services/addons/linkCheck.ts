// Trying a source's link before Play trusts it (docs/ux-overhaul.md §4): one byte, so it costs no data.
// A dead link, a web page or an addon's short "not available" clip goes last; the real size replaces
// the label's. Results by URL, shared by every screen, so a link is tried once.
import { USER_AGENT } from './http';
import type { LinkCheck } from './rank';

const TIMEOUT_MS = 6000;
/** Smaller than any film or episode: an addon's placeholder clip ("not cached", "expired"). */
// ponytail: fixed floor; a short or very compressed episode under this would read as dead.
const PLACEHOLDER_BYTES = 20e6;
const KEEP_MS = 10 * 60_000;

const results = new Map<string, LinkCheck & { at: number }>();
const pending = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

/** What the link answered: video of a real size, or not. Pure but for the request. */
export async function checkLink(url: string, headers?: Record<string, string>): Promise<LinkCheck> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
        const r = await fetch(url, { headers: { 'User-Agent': USER_AGENT, ...headers, Range: 'bytes=0-0' }, signal: abort.signal });
        const type = r.headers.get('content-type') ?? '';
        const total = /\/(\d+)\s*$/.exec(r.headers.get('content-range') ?? '')?.[1];
        const bytes = total ? Number(total) : r.status === 200 ? Number(r.headers.get('content-length')) || undefined : undefined;
        const ok = (r.status === 200 || r.status === 206) && !/text\/html|json/i.test(type) && !(bytes && bytes < PLACEHOLDER_BYTES);
        return { ok, bytes };
    } catch {
        // No answer in time says nothing: debrid links often take longer to resolve than this.
        return abort.signal.aborted ? {} : { ok: false };
    } finally {
        clearTimeout(timer);
        // Headers are all we need: a server that ignores Range would otherwise send the whole film.
        abort.abort();
    }
}

/** The results so far, by URL. Old ones dropped: debrid links expire. */
export function checkedLinks(now = Date.now()): ReadonlyMap<string, LinkCheck> {
    for (const [url, c] of results) { if (now - c.at > KEEP_MS) { results.delete(url); } }
    return results;
}

/** Tries these links (each once) in the background; listeners hear each result. */
export function checkLinks(links: { url: string; headers?: Record<string, string> }[]) {
    for (const { url, headers } of links) {
        if (results.has(url) || pending.has(url)) { continue; }
        pending.add(url);
        checkLink(url, headers).then(c => {
            pending.delete(url);
            results.set(url, { ...c, at: Date.now() });
            version += 1;
            listeners.forEach(l => l());
        });
    }
}

export const LinkChecks = {
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    version: () => version,
};

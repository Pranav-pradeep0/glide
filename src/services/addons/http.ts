// Every addon request goes through here (docs/addons.md 5.6).
import { APP_VERSION } from '@/native/GlideNative';
import { fetchWithTimeout, isAbortError, isTimeoutError } from '@/utils/network';
import { redact } from './url';
import { short, trace, tracing } from '@/utils/trace';

export type AddonErrorKind = 'network' | 'timeout' | 'http' | 'notJson' | 'tooBig';

/** An addon "didn't answer": the screen shows it per addon/row, never as a crash. */
export class AddonError extends Error {
    constructor(readonly kind: AddonErrorKind, readonly status?: number) {
        super(`addon ${kind}${status ? ` ${status}` : ''}`);
        this.name = 'AddonError';
    }
}

/** Honest: never pretend to be Stremio (decision 7). */
export const USER_AGENT = `Glide/${APP_VERSION || '0'} (Android)`;

/** An addon's picture, asked for with Glide's name: some hosts (Wikimedia) refuse Android's default image client. */
export const imageSource = (uri: string) => ({ uri, headers: { 'User-Agent': USER_AGENT } });

export const TIMEOUTS = { manifest: 10_000, catalog: 10_000, meta: 10_000, stream: 20_000, subtitles: 10_000 };
const MAX_BYTES = 5 * 1024 * 1024;
export const RETRY_DELAY_MS = 1000;

interface Options {
    timeoutMs: number;
    signal?: AbortSignal;
    /** For logs only: the part of the URL that holds the user's settings stays out. */
    base?: string;
    maxBytes?: number;
    /**
     * Ask the addon, not the phone's web cache (React Native keeps answers as long as the addon's
     * `max-age`). A header: fetch's `cache` option adds `_=<time>` to the address.
     */
    fresh?: boolean;
}

const wait = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, ms);
        signal?.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason); }, { once: true });
    });

async function attempt(url: string, o: Options, stat: { status?: number; bytes?: number }): Promise<unknown> {
    let res: Response;
    try {
        res = await fetchWithTimeout(url, {
            headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...(o.fresh ? { 'Cache-Control': 'no-cache' } : {}) },
            signal: o.signal,
        }, o.timeoutMs);
    } catch (e) {
        if (isAbortError(e) || o.signal?.aborted) { throw e; }
        throw new AddonError(isTimeoutError(e) ? 'timeout' : 'network');
    }
    stat.status = res.status;
    if (!res.ok) { throw new AddonError('http', res.status); }
    const max = o.maxBytes ?? MAX_BYTES;
    if (Number(res.headers.get('content-length')) > max) { throw new AddonError('tooBig'); }
    const text = await res.text();
    stat.bytes = text.length;
    if (text.length > max) { throw new AddonError('tooBig'); }
    try {
        return JSON.parse(text);
    } catch {
        // Cloudflare challenges and error pages answer HTML.
        throw new AddonError('notJson');
    }
}

const retryable = (e: unknown) =>
    e instanceof AddonError && (e.kind === 'network' || (e.kind === 'http' && (e.status! >= 500 || e.status === 429)));

/** GET JSON from an addon; one retry after 1 s on a network error, 5xx or 429, never on 4xx. */
export async function getJson(url: string, o: Options): Promise<unknown> {
    const t0 = performance.now();
    const stat: { status?: number; bytes?: number } = {};
    const log = (err?: string) => {
        const ms = Math.round(performance.now() - t0);
        if (!tracing) { return; }
        const kind = /\/(manifest|catalog|meta|stream|subtitles)\b/.exec(url)?.[1] ?? '?';
        trace('addons', () => `${short(url)} ${kind} ${ms} ms ${stat.bytes ?? 0} B ${stat.status ?? '-'}${err ? ` ${err}` : ''}${ms > 2000 ? ' slow' : ''}`);
    };
    try {
        let r: unknown;
        try {
            r = await attempt(url, o, stat);
        } catch (e) {
            if (!retryable(e)) { throw e; }
            await wait(RETRY_DELAY_MS, o.signal);
            r = await attempt(url, o, stat);
        }
        log();
        return r;
    } catch (e) {
        log(e instanceof AddonError ? e.message : isAbortError(e) ? 'aborted' : String(e));
        if (e instanceof AddonError) {
            console.warn(`[Addons] ${redact(url, o.base)} ${e.message}`);
        }
        throw e;
    }
}

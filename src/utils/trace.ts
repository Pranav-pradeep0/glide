import { NativeModules } from 'react-native';

/**
 * Test-build diagnostics (Trace.kt): one timeline with the player's lines, in logcat (GlideTrace)
 * and a file on the phone. Nothing in the Play build. `area`: links, speed, rank, play, player…
 */
const native = NativeModules.GlideNative as { tracing?: boolean; trace?: (area: string, msg: string) => void; jsProfile?: (start: boolean) => void } | undefined;
export const tracing = !!native?.tracing || (__DEV__ && !(typeof process !== 'undefined' && process.env?.JEST_WORKER_ID));

export function trace(area: string, msg: string | (() => string)) {
    if (!tracing) { return; }
    const text = typeof msg === 'string' ? msg : msg();
    if (native?.trace) { native.trace(area, text); } else { console.warn(`[${area}] ${text}`); }
}

/** Hermes sampling profile of a film's start; saved by the native side on stop. */
export function jsProfile(start: boolean) { if (tracing) { native?.jsProfile?.(start); } }

/** Four characters from the whole link (FNV-1a, as Trace.kt's): tells apart links that share a host and name. */
export function tag(url: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < url.length; i++) { h = Math.imul(h ^ url.charCodeAt(i), 0x01000193) >>> 0; }
    return (h % 1679616).toString(36).padStart(4, '0');
}

/** A link as host and file name, and its [tag]: no query, no tokens. */
export function short(url?: string): string {
    if (!url) { return '-'; }
    const m = /^[a-z]+:\/\/([^/?#]+)[^?#]*?([^/?#]*)(?:[?#].*)?$/i.exec(url);
    if (!m) { return url.slice(0, 40); }
    let name = m[2];
    try { name = decodeURIComponent(name); } catch { /* as is */ }
    return `${m[1]}/${name.length > 60 ? `${name.slice(0, 60)}…` : name}#${tag(url)}`;
}

export const mbps = (bps?: number) => (bps === undefined ? '?' : `${((bps * 8) / 1e6).toFixed(2)}Mbps`);

const last = new Map<string, string>();
/** Only when it changed since the last line with this key: for things worked out on every render. */
export function traceChange(area: string, key: string, msg: () => string) {
    if (!tracing) { return; }
    const text = msg();
    if (last.get(key) === text) { return; }
    last.set(key, text);
    trace(area, text);
}

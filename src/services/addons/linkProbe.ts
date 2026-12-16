// Measuring trial, test builds only: after a link's test, the player's own reader (native LinkProbe)
// opens the same link and the two answers are logged side by side. Nothing here reaches the
// results, the ranking or the screen.
import { NativeModules } from 'react-native';
import { short, trace, tracing } from '@/utils/trace';
import { qualityOfSize } from './mkv';
import type { LinkCheck } from './rank';

export interface Probe { ms?: number; bytes?: number; opens?: number; error?: string; seekable?: boolean; durationSec?: number; video?: string; audio?: number; text?: number }
const native = NativeModules.GlideNative as { probeLink?: (url: string, headers: Record<string, string> | undefined, kind: string | undefined) => Promise<Probe>; cancelProbes?: () => void } | undefined;

/** Links probed per page, and at most this many. */
const MAX = 20;
const probed = new Set<string>();
let count = 0;
let inflight = 0;
let stats: { ok: boolean; noSkip: boolean; differs: boolean; ms: number; bytes: number }[] = [];
let first = 0;
let atOnce = 0;

/** The reader's answer next to the old test's: one line, and whether they differ (only where both know). */
export function compare(url: string, p: Probe, c: LinkCheck) {
    const works = !p.error;
    const canSkip = works ? p.seekable === true : undefined;
    const oldSkip = c.ok ? !c.noIndex : undefined;
    const m = /(\d+)x(\d+)/.exec(p.video ?? '');
    const q = m ? qualityOfSize(Number(m[1]), Number(m[2])) : undefined;
    const diff = [
        c.ok !== undefined && c.ok !== works && 'works',
        oldSkip !== undefined && canSkip !== undefined && oldSkip !== canSkip && 'skip',
        c.quality && q && c.quality !== q && 'quality',
    ].filter(Boolean);
    const yn = (b?: boolean) => (b === undefined ? '?' : b ? 'yes' : 'no');
    const line = `PROBE ${short(url)}: reader=${works ? 'works' : `FAILED ${p.error}`} can skip=${yn(canSkip)} ${p.ms}ms ${Math.round((p.bytes ?? 0) / 1024)}KB opens=${p.opens} ${p.video ?? '-'} audio=${p.audio ?? '?'} subs=${p.text ?? '?'} len=${p.durationSec ? Math.round(p.durationSec / 60) : '?'}min | old test: ${c.ok === undefined ? 'unknown' : c.ok ? 'ok' : 'dead'} ${c.startMs ?? '?'}ms noIndex=${c.ok ? yn(!!c.noIndex) : '?'} ${c.quality ?? '?'} ${c.codec ?? '?'} | ${diff.length ? `DIFFERENT: ${diff.join(' / ')}` : 'SAME'}`;
    return { line, works, noSkip: canSkip === false, differs: diff.length > 0 };
}

export function summaryLine(s: typeof stats, wallMs: number, max: number) {
    const ms = s.map(x => x.ms).sort((a, b) => a - b);
    const at = (f: number) => ms[Math.min(ms.length - 1, Math.floor(ms.length * f))];
    const works = s.filter(x => x.ok).length;
    return `PROBE SUMMARY n=${s.length} works=${works} failed=${s.length - works} no-skip=${s.filter(x => x.noSkip).length} differs=${s.filter(x => x.differs).length} median=${at(0.5)}ms p90=${at(0.9)}ms total=${(s.reduce((t, x) => t + x.bytes, 0) / 1e6).toFixed(1)}MB wall=${Math.round(wallMs / 1000)}s at-once max=${max}`;
}

function summarize() {
    if (!stats.length) { return; }
    trace('probe', summaryLine(stats, Date.now() - first, atOnce));
    stats = [];
}

/** Whether this link is to be probed now. */
export const probeWanted = (key: string) => tracing && !!native?.probeLink && count < MAX && !probed.has(key);

/** Probes one link; never rejects, never reports to anyone but the log. */
export async function probeLink(key: string, url: string, headers: Record<string, string> | undefined, c: LinkCheck) {
    probed.add(key);
    if (!count++) { first = Date.now(); atOnce = 0; }
    atOnce = Math.max(atOnce, ++inflight);
    let p: Probe;
    try { p = await native!.probeLink!(url, headers, c.stream); } catch (e) { p = { error: String(e).slice(0, 100) }; }
    inflight -= 1;
    if (p.error === 'cancelled') { probed.delete(key); trace('probe', `PROBE ${short(url)}: cancelled`); return; }
    const r = compare(url, p, c);
    trace('probe', r.line);
    stats.push({ ok: r.works, noSkip: r.noSkip, differs: r.differs, ms: p.ms ?? 0, bytes: p.bytes ?? 0 });
    if (stats.length >= MAX) { summarize(); }
}

/** A video starts or the page is left: running probes end, the page's count starts again. */
export function cancelProbes() {
    if (!native?.cancelProbes) { return; }
    native.cancelProbes();
    count = 0;
    stats = [];
}

/** The page's batch ran dry (nothing waiting or running). */
export const probesDry = summarize;

// The play record and measured speed (docs/ux-overhaul.md §5, §4.2 check 4). Local only.
import { mbps, trace, traceChange } from '@/utils/trace';
import { createMMKV } from 'react-native-mmkv';
import { network, VIDEO_CAPS, type Network } from '@/native/GlideNative';
import { useAddonStore } from '@/store/addonStore';
import { checkedLinks } from './linkCheck';
import { ASSUMED_MOBILE_SPEED, ASSUMED_SPEED, deviceProblem, type PlayedSource, type RankContext } from './rank';
import type { Source } from './streams';

export interface Outcome extends PlayedSource { at: number; worked: boolean }

const DAYS_30 = 30 * 864e5;

const PER_TITLE = 20;
const SPEEDS = 5;

/** The same source: same addon + bingeGroup, else addon + release group + quality. */
const same = (a: PlayedSource, b: PlayedSource) => a.addonId === b.addonId && (a.bingeGroup || b.bingeGroup
    ? a.bingeGroup === b.bingeGroup
    : a.releaseGroup === b.releaseGroup && a.quality === b.quality);

/** Adds one play's outcome: the newest per source wins; older than 30 days forgotten; at most 20. Pure. */
export function addOutcome(list: Outcome[], o: Outcome): Outcome[] {
    return [...list.filter(x => o.at - x.at < DAYS_30 && !same(x, o)), o].slice(-PER_TITLE);
}

/**
 * For [rankSources]: sources that worked here (§5). Pure. Failures aren't kept: free servers drop and
 * come back, so a failed link is tested again the next time the list shows (owner, 2026-12-07).
 */
export function split(list: Outcome[], now: number): { worked: PlayedSource[] } {
    return { worked: list.filter(x => x.worked && now - x.at < DAYS_30) };
}

/** The speed to rank by: the average of the last few plays' measured speeds, bytes/s. Pure. */
export const averageSpeed = (speeds: number[]) => (speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : undefined);

export const playedSource = (s: Source): PlayedSource =>
    ({ addonId: s.addonId, bingeGroup: s.stream.bingeGroup, releaseGroup: s.releaseGroup, quality: s.quality });

// v2: v1 holds false failures from the old 10 s speed check, which flagged sources that played fine.
const store = createMMKV({ id: 'glide_play_record_v2' });
const read = <T>(key: string, empty: T): T => {
    try { return JSON.parse(store.getString(key) ?? '') as T; } catch { return empty; }
};

/** `titleKey`: `${type}/${metaId}` (the whole show for an episode). */
export const PlayRecord = {
    /** It played: the "worked here before" bonus. */
    noteWorked(titleKey: string, source: PlayedSource, at = Date.now()) {
        trace('play', `WORKED (played a minute): ${titleKey} ${source.addonId} ${source.bingeGroup ?? `${source.releaseGroup ?? ''} ${source.quality}`}`);
        store.set(`t:${titleKey}`, JSON.stringify(addOutcome(read<Outcome[]>(`t:${titleKey}`, []), { ...source, at, worked: true })));
    },
    forTitle: (titleKey: string, now = Date.now()) => split(read<Outcome[]>(`t:${titleKey}`, []), now),
    /** Kept apart per kind of connection: Wi-Fi's speed says nothing about mobile data's. */
    noteSpeed(bps: number, kind: Network['kind']) {
        trace('speed', `saved this play's speed on ${kind}: ${mbps(bps)}`);
        store.set(`speeds:${kind}`, JSON.stringify([...read<number[]>(`speeds:${kind}`, []), bps].slice(-SPEEDS)));
    },
    speed: (kind: Network['kind']) => averageSpeed(read<number[]>(`speeds:${kind}`, [])),
};

/** "148 min", "2h 28min", "45" → minutes; undefined when it doesn't say. Pure. */
export function runtimeMinutes(runtime?: string): number | undefined {
    const h = Number(/(\d+)\s*h/i.exec(runtime ?? '')?.[1] ?? 0);
    const m = Number(/(\d+)\s*(m|min)?\s*$/i.exec(runtime ?? '')?.[1] ?? 0);
    return h * 60 + m || undefined;
}

/** Mobile data, or anything Android says is paid for (a phone's hotspot over Wi-Fi). */
export const onPaidData = (net: Network = network()) => net.kind === 'mobile' || net.metered;

/** Under the Data saver setting: whether it is saving data now (board, Sources page). Pure. */
export const dataSaverStatus = (on: boolean, net: Network): string | undefined =>
    !on ? undefined : onPaidData(net) ? 'In use now: mobile data' : net.kind === 'wifi' ? 'Not in use on Wi-Fi' : undefined;

/**
 * What the ranking needs for one title (§4): this device, this title's record, this connection
 * (`net`: pass [useNetwork]'s so a change re-ranks), the links tried so far.
 */
/**
 * The connection's speed: at least the fastest link measured on it just now. Never measured on this
 * kind of connection: a guess, but on mobile data two links timed replace it (a 1-2 Mbps phone
 * line read as 8 Mbps put 1080p first).
 */
export function connectionSpeed(kind: string, usual: number | undefined, measured: number[]): number {
    if (usual === undefined && kind === 'mobile' && measured.length >= 2) { return Math.max(...measured); }
    return Math.max(usual ?? (kind === 'mobile' ? ASSUMED_MOBILE_SPEED : ASSUMED_SPEED), ...measured);
}

const traced = (kind: string, usual: number | undefined, measured: number[]) => {
    const bps = connectionSpeed(kind, usual, measured);
    traceChange('rank', 'speed', () => `connection ${kind}: using ${mbps(bps)} (usual from past plays ${mbps(usual)}, ${measured.length} links measured, fastest ${mbps(measured.length ? Math.max(...measured) : undefined)})`);
    return bps;
};

export function rankContext(meta: { type: string; id: string; runtime?: string }, net: Network = network()): RankContext {
    const checked = checkedLinks(net.kind);
    return {
        ...PlayRecord.forTitle(`${meta.type}/${meta.id}`),
        // Settings › Addons › Recommended language. Any: no language rule; quality and speed decide,
        // so a film's own copies (most of its sources) come first. Not the phone's language: that put
        // English copies of a Hindi film first (owner, 2026-12-05).
        language: useAddonStore.getState().recommendLanguage ?? undefined,
        deviceProblem: s => deviceProblem(VIDEO_CAPS, s),
        hdr: VIDEO_CAPS?.hdr,
        // Unknown length: a typical one, so size still says what the connection can carry.
        runtimeMin: runtimeMinutes(meta.runtime) ?? (meta.type === 'movie' ? 120 : 45),
        speedBps: traced(net.kind, PlayRecord.speed(net.kind), [...checked.values()].flatMap(c => (c.bps ? [c.bps] : []))),
        saveData: onPaidData(net) && useAddonStore.getState().dataSaver,
        screen: VIDEO_CAPS?.screen,
        network: net.kind,
        checked,
    };
}

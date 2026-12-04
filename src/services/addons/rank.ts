// Which source plays first (docs/ux-overhaul.md §4). A fixed order of checks, not a points score,
// so the "why" line can always name the check that decided. Pure.
import type { VideoCaps } from '@/native/GlideNative';
import { SOURCE_TYPES, type Source } from './streams';

/** A source the play record knows (§5): same addon + bingeGroup, else addon + release group + quality. */
export interface PlayedSource {
    addonId: string;
    bingeGroup?: string;
    releaseGroup?: string;
    quality?: string;
}

export interface RankContext {
    /** The user's audio language, ISO 639-1 (`en`). */
    language?: string;
    /** Records for this title (§5). A failure wins over an older success of the same source. */
    worked?: PlayedSource[];
    failed?: PlayedSource[];
    /** Why this device can't play it well (§4.1), or undefined. Session 1's native query plugs in here. */
    deviceProblem?: (s: Source) => string | undefined;
    /** The display shows HDR. Unknown: SDR first. */
    hdr?: boolean;
    /** Film or episode length, minutes; with `speedBps` turns size into a bitrate check. */
    runtimeMin?: number;
    /** Measured download speed, bytes per second (average of recent plays). None: [ASSUMED_SPEED]. */
    speedBps?: number;
    /** User rules (§4.4). */
    maxBytes?: number;
    maxQuality?: string;
    hideTags?: string[];
}

/**
 * Speed assumed until one is measured: 25 Mbps, a common 4K streaming figure. Without it the
 * "larger first" tie-break picks 80-120 GB remuxes (100+ Mbps) that stall on most home links.
 */
export const ASSUMED_SPEED = 25e6 / 8;

export interface Excluded { source: Source; reason: string }

/** Quality levels, best first. These are the groups; everything else is a badge. */
export const LEVELS = ['4K', '1440p', '1080p', '720p', 'SD', 'Source'];
const level = (s: Source) => LEVELS.indexOf(s.quality);

export const matches = (s: Source, p: PlayedSource) => s.addonId === p.addonId && (
    p.bingeGroup ? s.stream.bingeGroup === p.bingeGroup
        : !!p.releaseGroup && s.releaseGroup === p.releaseGroup && s.quality === p.quality);

const HEIGHT: Record<string, number> = { '4K': 2160, '1440p': 1440, '1080p': 1080, '720p': 720, SD: 480 };

/**
 * §4.1 "device can't play it well", from what the device reports ([VideoCaps]); undefined when it
 * can or the label doesn't say. Unknown codec: the better of HEVC and H.264. AV1 also has Glide's
 * own software decoder, fine up to 1080p, never at 4K. A 720p screen or smaller: 1080p at most (owner,
 * 2026-12-04): the best such a screen shows, sharper than 720p; more is data for nothing.
 */
export function deviceProblem(caps: VideoCaps | null, s: Source): string | undefined {
    if (!caps) { return undefined; }
    if (s.tags.includes('DV') && !s.tags.includes('HDR') && !caps.dv) { return "This device can't show Dolby Vision"; }
    const need = HEIGHT[s.quality];
    if (!need) { return undefined; }
    if (caps.screen && caps.screen <= 720 && need > 1080) { return `Sharper than this screen shows (${s.quality})`; }
    const codec = s.tags.find(t => t === 'AV1' || t === 'HEVC' || t === 'H.264');
    const has = codec === 'AV1' ? Math.max(caps.av1, 1080) : codec === 'HEVC' ? caps.hevc : codec === 'H.264' ? caps.avc : Math.max(caps.hevc, caps.avc);
    return has < need ? `Too heavy for this device (${s.quality}${codec ? ` ${codec}` : ''})` : undefined;
}

/** §4.1: why this source is never picked by itself, or undefined. CAM is handled by the caller. */
function exclusion(s: Source, ctx: RankContext): string | undefined {
    if (s.ready === false) { return 'Not ready yet'; }
    const device = ctx.deviceProblem?.(s);
    if (device) { return device; }
    if (s.tags.includes('3D')) { return '3D'; }
    if (ctx.maxBytes && s.bytes && s.bytes > ctx.maxBytes) { return 'Bigger than your limit'; }
    if (ctx.maxQuality && level(s) < LEVELS.indexOf(ctx.maxQuality) && level(s) < LEVELS.indexOf('Source')) { return 'Above your quality limit'; }
    if (ctx.hideTags?.some(t => s.tags.includes(t))) { return 'Hidden by your settings'; }
    return undefined;
}

/** The ordered checks of §4.2: each one only breaks the previous one's ties. Lower sorts first. */
function keys(s: Source, ctx: RankContext, addonPos: number, posInAddon: number): number[] {
    const failed = ctx.failed?.some(p => matches(s, p));
    const worked = !failed && ctx.worked?.some(p => matches(s, p));
    const lang = !ctx.language || (!s.languages.length && !s.multi) || s.multi || s.languages.includes(ctx.language) ? 0 : 1;
    // An upscale says Blu-ray or WEB but is a stretched smaller copy: rank it as unknown.
    const type = s.tags.includes('Upscaled') ? -1 : SOURCE_TYPES.findIndex(t => s.tags.includes(t));
    const speed = ctx.speedBps ?? ASSUMED_SPEED;
    const tooFast = !!(ctx.runtimeMin && s.bytes && s.bytes / (ctx.runtimeMin * 60) > speed * 0.8);
    const hdr = s.tags.some(t => t === 'HDR' || t === 'DV' || t === 'HDR10+');
    return [
        level(s),
        worked ? 0 : failed ? 2 : 1,
        // Before language and source type: a Remux the connection can't carry only stalls.
        tooFast ? 1 : 0,
        lang,
        type < 0 ? SOURCE_TYPES.length : type,
        // Bigger is better among those that fit; unknown sizes after known ones.
        // ponytail: unknown size sorts last in this tie only; make it neutral if it hides good sources.
        -(s.bytes ?? 0),
        hdr === !!ctx.hdr ? 0 : 1,
        posInAddon,
        addonPos,
    ];
}

/**
 * Playable sources best first (by quality level, then §4.2), and those never auto-picked with
 * why. CAM copies count as playable only when nothing else is.
 */
export function rankSources(sources: Source[], ctx: RankContext = {}): { ranked: Source[]; excluded: Excluded[] } {
    const excluded: Excluded[] = [];
    let ok: Source[] = [];
    for (const s of sources) {
        const reason = exclusion(s, ctx);
        if (reason) { excluded.push({ source: s, reason }); } else { ok.push(s); }
    }
    if (ok.some(s => !s.tags.includes('CAM'))) {
        for (const s of ok) { if (s.tags.includes('CAM')) { excluded.push({ source: s, reason: 'Camera recording' }); } }
        ok = ok.filter(s => !s.tags.includes('CAM'));
    }
    const addons = [...new Set(sources.map(s => s.addonId))];
    const seen = new Map<string, number>();
    const keyed = ok.map(s => {
        const n = seen.get(s.addonId) ?? 0;
        seen.set(s.addonId, n + 1);
        return { s, k: keys(s, ctx, addons.indexOf(s.addonId), n) };
    });
    keyed.sort((a, b) => {
        for (let i = 0; i < a.k.length; i++) { if (a.k[i] !== b.k[i]) { return a.k[i] - b.k[i]; } }
        return 0;
    });
    return { ranked: keyed.map(x => x.s), excluded };
}

/**
 * §3 Recommended: the best source of each quality level, at most 3, the preferred level first.
 * Empty with only 1–2 playable sources: the plain list already plays at once.
 */
export function recommended(ranked: Source[], preferLevel?: string): Source[] {
    if (ranked.length <= 2) { return []; }
    const best = LEVELS.map(l => ranked.find(s => s.quality === l)).filter((s): s is Source => !!s && s.quality !== 'Source');
    const first = preferLevel ? best.findIndex(s => level(s) >= LEVELS.indexOf(preferLevel)) : 0;
    return (first > 0 ? [...best.slice(first), ...best.slice(0, first)] : best).slice(0, 3);
}

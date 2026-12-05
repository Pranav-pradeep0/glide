// Which source plays first (docs/ux-overhaul.md §4). A fixed order of checks, not a points score,
// so the "why" line can always name the check that decided. Pure.
import type { VideoCaps } from '@/native/GlideNative';
import { formatFileSize } from '@/utils/formatUtils';
import type { FileFacts } from './mkv';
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
    /** Film or episode length, minutes; with `speedBps` turns size into a bitrate check. None: no check. */
    runtimeMin?: number;
    /** Measured download speed on this kind of connection, bytes per second. None: [ASSUMED_SPEED]. */
    speedBps?: number;
    /** Data saver on mobile data: the smallest file first at each quality. Nothing is hidden. */
    saveData?: boolean;
    /** The panel's height in pixels: sharper than it (1080p always allowed) goes after the rest. */
    screen?: number;
    /** The connection's kind (`wifi`, `mobile` …): link checks are kept per kind. */
    network?: string;
    /** Links already tried, by URL ([checkLink]): dead ones go last, real sizes win, quick starts first. */
    checked?: ReadonlyMap<string, LinkCheck>;
    /** Size unknown counts as fitting: only for choosing which links to check ([linksToCheck]). */
    unknownFits?: boolean;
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
/** Mobile data until one is measured: 8 Mbps, a cautious 4G figure. */
export const ASSUMED_MOBILE_SPEED = 8e6 / 8;
/**
 * A source fits when the video needs at most this share of the connection's speed: the rest is
 * room for the speed to dip and for seeking. At 80% a source played fine on paper and stalled.
 */
export const HEADROOM = 0.5;

/**
 * A link tried ([checkLink]): it answered with video (unknown: no answer in time), the file's real
 * size, and what the file holds when it could be read.
 */
export interface LinkCheck extends FileFacts {
    ok?: boolean;
    bytes?: number;
    /** Milliseconds until the first video arrived: how soon the picture can start. */
    startMs?: number;
}

/** A source that brings its video within this starts "in seconds"; slower is listed, not recommended. */
export const QUICK_START_MS = 5000;
/** Tried and video arrived quickly: what Recommended is made of. */
export const startsQuickly = (c?: LinkCheck) => c?.ok === true && c.startMs !== undefined && c.startMs <= QUICK_START_MS;

const CODEC_TAGS = ['HEVC', 'H.264', 'AV1'];
const HDR_TAGS = ['HDR', 'DV', 'HDR10+'];

/**
 * The source as its file says it is: real quality, codec, size and audio languages replace the
 * label's. A label wrong about quality or codec is not trusted for its "Blu-ray" or "WEB-DL" either.
 */
export function withFacts(s: Source, c?: LinkCheck): Source {
    if (!c?.bytes && !c?.quality && !c?.audio) { return s; }
    const wrong = (!!c.quality && c.quality !== s.quality) || (!!c.codec && s.tags.some(t => CODEC_TAGS.includes(t) && t !== c.codec));
    const tags = s.tags.filter(t => !(wrong && SOURCE_TYPES.includes(t)) && !(c.codec && CODEC_TAGS.includes(t)) && !(c.hdr === false && HDR_TAGS.includes(t)));
    if (c.codec) { tags.push(c.codec); }
    if (c.hdr && !tags.some(t => HDR_TAGS.includes(t))) { tags.push('HDR'); }
    return {
        ...s,
        quality: c.quality ?? s.quality,
        tags,
        bytes: c.bytes ?? s.bytes,
        size: c.bytes ? formatFileSize(c.bytes) : s.size,
        languages: c.audio ?? s.languages,
        multi: c.audio ? c.audio.length > 1 : s.multi,
    };
}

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
 * own software decoder, fine up to 1080p, never at 4K. The words are the board's (§12.8 page 5).
 */
export function deviceProblem(caps: VideoCaps | null, s: Source): string | undefined {
    if (!caps) { return undefined; }
    if (s.tags.includes('DV') && !s.tags.includes('HDR') && !caps.dv) { return 'Dolby Vision not supported'; }
    const need = HEIGHT[s.quality];
    if (!need) { return undefined; }
    const codec = s.tags.find(t => t === 'AV1' || t === 'HEVC' || t === 'H.264');
    const has = codec === 'AV1' ? Math.max(caps.av1, 1080) : codec === 'HEVC' ? caps.hevc : codec === 'H.264' ? caps.avc : Math.max(caps.hevc, caps.avc);
    return has < need ? `${s.quality}${codec ? ` ${codec}` : ''} not supported` : undefined;
}

/**
 * Sharper than the screen: plays, but the extra is data for nothing. 1080p is always allowed (owner,
 * 2026-12-04: on a 720p TV it still looks sharper than 720p). Ranked after the rest, never dimmed.
 */
export const aboveScreen = (s: Source, screen?: number) => !!screen && (HEIGHT[s.quality] ?? 0) > Math.max(screen, 1080);

/** §4.1: why this source is never picked by itself, or undefined. CAM is handled by the caller. */
function exclusion(s: Source, ctx: RankContext): string | undefined {
    if (s.ready === false) { return 'Not ready yet'; }
    const device = ctx.deviceProblem?.(s);
    if (device) { return device; }
    if (s.tags.includes('3D')) { return '3D'; }
    if (ctx.maxBytes && s.bytes && s.bytes > ctx.maxBytes) { return 'Over size limit'; }
    if (ctx.maxQuality && level(s) < LEVELS.indexOf(ctx.maxQuality) && level(s) < LEVELS.indexOf('Source')) { return 'Over quality limit'; }
    if (ctx.hideTags?.some(t => s.tags.includes(t))) { return 'Hidden by your filters'; }
    return undefined;
}

/** The ordered checks of §4.2: each one only breaks the previous one's ties. Lower sorts first. */
function keys(s: Source, ctx: RankContext, addonPos: number, posInAddon: number): number[] {
    const check = ctx.checked?.get(s.stream.url!);
    const failed = check?.ok === false || ctx.failed?.some(p => matches(s, p));
    // How soon it starts: video within 5 s (0), not tried yet (1), slower or no video in time (2).
    const start = startsQuickly(check) ? 0 : !check ? 1 : 2;
    const bytes = check?.bytes ?? s.bytes;
    const worked = !failed && ctx.worked?.some(p => matches(s, p));
    const lang = !ctx.language || (!s.languages.length && !s.multi) || s.multi || s.languages.includes(ctx.language) ? 0 : 1;
    // An upscale says Blu-ray or WEB but is a stretched smaller copy: rank it as unknown.
    const type = s.tags.includes('Upscaled') ? -1 : SOURCE_TYPES.findIndex(t => s.tags.includes(t));
    // Fits the connection with room to spare (0), size unknown (1), too heavy (2). No length: no check.
    const need = ctx.runtimeMin && bytes ? bytes / (ctx.runtimeMin * 60) : undefined;
    const fit = !ctx.runtimeMin ? 0 : need === undefined ? (ctx.unknownFits ? 0 : 1) : need <= (ctx.speedBps ?? ASSUMED_SPEED) * HEADROOM ? 0 : 2;
    const hdr = s.tags.some(t => t === 'HDR' || t === 'DV' || t === 'HDR10+');
    return [
        // A source that failed here (or whose link is dead now), or one the connection can't carry,
        // only stalls: never first, whatever its quality. Unknown size is a guess: after known fits.
        failed ? 1 : 0,
        fit,
        aboveScreen(s, ctx.screen) ? 1 : 0,
        // A sharper copy in a language the user doesn't speak is no use: language before quality.
        lang,
        // Tried and slow to bring its video: after every source that may start in seconds.
        start === 2 ? 1 : 0,
        level(s),
        // Within a quality, one that showed it starts in seconds before one not tried yet.
        start,
        // Among those too heavy, the lighter stalls less. Data saver: the smallest at each quality.
        fit === 2 ? need! : ctx.saveData ? bytes ?? Infinity : 0,
        worked ? 0 : 1,
        // A debrid copy already on the server starts at once; an unmarked one may still be fetched.
        s.ready === true ? 0 : 1,
        type < 0 ? SOURCE_TYPES.length : type,
        hdr === !!ctx.hdr ? 0 : 1,
        // The addon's own order (its seeders, cache and quality rules), then the user's addon order.
        // Size is not a tie-break: bigger was read as better and picked copies at the connection's edge.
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
        for (const s of ok) { if (s.tags.includes('CAM')) { excluded.push({ source: s, reason: 'Theatrical print' }); } }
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

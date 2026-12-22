// Which source plays first (docs/ux-overhaul.md §4). A fixed order of checks, not a points score,
// so the "why" line can always name the check that decided. Pure.
import type { VideoCaps } from '@/native/GlideNative';
import { formatFileSize } from '@/utils/formatUtils';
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
    /** Sources that played here (§5). */
    worked?: PlayedSource[];
    /** Why this device can't play it well (§4.1), or undefined. Session 1's native query plugs in here. */
    deviceProblem?: (s: Source) => string | undefined;
    /** The display shows HDR. Unknown: SDR first. */
    hdr?: boolean;
    /** Film or episode length, minutes; with `speedBps` turns size into a bitrate check. None: no check. */
    runtimeMin?: number;
    /** A film's own length, minutes, when its page says (films only: episodes vary). None: no check. */
    filmMin?: number;
    /** The usual speed of real plays on this kind of connection, bytes per second. None: [ASSUMED_SPEED]. */
    speedBps?: number;
    /** Data saver on mobile data: the smallest file first at each quality. Nothing is hidden. */
    saveData?: boolean;
    /** The panel's height in pixels: sharper than it (1080p always allowed) goes after the rest. */
    screen?: number;
    /** Recommended's fixed rows, best first. None: a phone's ([PHONE_ROWS]). */
    rows?: string[];
    /** The connection's kind (`wifi`, `mobile` …): link checks are kept per kind. */
    network?: string;
    /** Links already tried, by URL (the link checker): dead ones go last, real sizes win, quick starts first. */
    checked?: ReadonlyMap<string, LinkCheck>;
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
 * A source fits when the video needs at most this share of the usual speed of real plays. Against
 * mid-film reads of 61 files (2026-12-08), 1.0 misjudged fewest (11; 0.7: 14; 0.5: 19): the usual
 * speed is already what servers deliver, dips included.
 */
export const HEADROOM = 1;
/** Shorter than this share of the film's length: a cut copy. Theatrical and extended cuts differ by less. */
export const CUT_SHARE = 0.8;

/** What a link's file really holds, read by the native link checker: labels can be wrong ("4K" on a 1080p file). */
export interface FileFacts {
    /** `4K`, `1080p` … from the picture's real size. */
    quality?: string;
    /** `HEVC`, `H.264` or `AV1`: the tag names the labels use. */
    codec?: string;
    hdr?: boolean;
    /** Dolby Vision with no HDR10 or HLG picture under it (profile 5): wrong colours on other screens. */
    dvOnly?: boolean;
    /** ISO 639-1 audio languages, in track order. */
    audio?: string[];
    /** Can't be skipped through or resumed (no index, or a server that sends the whole file). */
    noIndex?: boolean;
    /** The video's length, minutes: a cut copy (a TV edit) runs well short of the film. */
    minutes?: number;
}

/**
 * A link tried (the native LinkChecker): it answered with video (unknown: no answer in time), the file's real
 * size, and what the file holds when it could be read.
 */
export interface LinkCheck extends FileFacts {
    ok?: boolean;
    bytes?: number;
    /** Milliseconds until the first video arrived: how soon the picture can start. */
    startMs?: number;
    /** The video's own link (after redirects; a stream's first piece). */
    media?: string;
    /** A stream's bitrate from its playlist, bits per second. */
    bitrate?: number;
    /** A stream, not a file: the player is told, as the link's name may not say (a pengu.uk HLS link with no .m3u8). */
    stream?: 'hls' | 'dash';
    /** Dead for now, not for good: refused (403/429/5xx twice) or failed to play. Tested again after [FAIL_MS]. */
    refused?: boolean;
    /** The player's own decoders handle every video track and an audio track of it; false: this device can't play it. */
    plays?: boolean;
    /** The host refused for a limit of its own (PixelDrain): all its links wait [FAIL_MS]. */
    limited?: string;
}

/** A refused or failed link (and a host past its limit) ranks last this long, then is tested again (owner, 2026-12-08). */
export const FAIL_MS = 2 * 60_000;

/**
 * When a signed link stops working, epoch ms: S3/R2's `X-Amz-Date` + `X-Amz-Expires` (refused from
 * the second it passes, tested 2026-12-08), Google's `expire=`. Undefined: the link doesn't say. Pure.
 */
export function expiresAt(url?: string): number | undefined {
    if (!url) { return undefined; }
    // Read once per link: three regexes over a long signed URL, for every source after every result,
    // blocked the TV's title page 100-150 ms per batch (2026-12-19).
    if (expiries.has(url)) { return expiries.get(url); }
    // ponytail: one entry per link seen this session (a few hundred per title); cleared past 5000.
    if (expiries.size > 5000) { expiries.clear(); }
    const at = readExpiry(url);
    expiries.set(url, at);
    return at;
}
const expiries = new Map<string, number | undefined>();
function readExpiry(url: string): number | undefined {
    const d = /[?&]X-Amz-Date=(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/i.exec(url);
    const e = /[?&]X-Amz-Expires=(\d+)/i.exec(url);
    if (d && e) { return Date.UTC(+d[1], +d[2] - 1, +d[3], +d[4], +d[5], +d[6]) + Number(e[1]) * 1000; }
    const g = /[?&]expire=(\d{10})(?:&|$)/.exec(url);
    return g ? Number(g[1]) * 1000 : undefined;
}

// ponytail: the device's clock; phones and TVs set theirs from the network. A clock hours off would
// call live links expired: compare with an addon answer's Date header if that is ever seen.
const expired = (url: string | undefined, now: number) => (expiresAt(url) ?? Infinity) <= now;

/**
 * Every link an addon gave is past its own expiry, by the link or the file it leads to (HdHub's
 * store hands out old ones): only asking it again can help.
 */
export function allExpired(urls: string[], checked: RankContext['checked'], now = Date.now()): boolean {
    return urls.length > 0 && urls.every(u => expired(u, now) || expired(checked?.get(u)?.media, now));
}

/** Won't play now: its link is past its own expiry, or tried and dead (for now or for good). */
export function dead(s: Source, ctx: RankContext, now = Date.now()): boolean {
    const c = ctx.checked?.get(s.stream.url!);
    return c?.ok === false || expired(s.stream.url, now) || expired(c?.media, now);
}

/** The file a video link reads: the same file whatever its query (`?download`, a signature). */
export const fileOf = (media: string) => media.split(/[?#]/)[0];

/** A typical bitrate, bits per second, when neither size nor playlist says (a stream, a sizeless file). */
const TYPICAL_BITRATE: Record<string, number> = { '4K': 25e6, '1440p': 14e6, '1080p': 8e6, '720p': 4e6, SD: 1.5e6 };

/** Bytes per second the source needs: its size over the length, else its playlist's bitrate, else typical. */
export function rateOf(s: Source, check: LinkCheck | undefined, runtimeMin?: number): number | undefined {
    const bytes = check?.bytes ?? s.bytes;
    if (bytes && runtimeMin) { return bytes / (runtimeMin * 60); }
    if (check?.bitrate) { return check.bitrate / 8; }
    return TYPICAL_BITRATE[s.quality] ? TYPICAL_BITRATE[s.quality] / 8 : undefined;
}

/**
 * The player gives up on a source with no picture after 15 s and needs about 1 s of video to start
 * (Media3's default): one whose first video took longer than this won't start in time.
 */
export const START_LIMIT_MS = 10_000;
/** Tried, and its video came soon enough for the player to start: what Recommended is made of. */
export const startsInTime = (c?: LinkCheck) => c?.ok === true && c.startMs !== undefined && c.startMs <= START_LIMIT_MS;

const CODEC_TAGS = ['HEVC', 'H.264', 'AV1'];
const HDR_TAGS = ['HDR', 'DV', 'HDR10+'];

/**
 * The source as its file says it is: real quality, codec, size and audio languages replace the
 * label's. A label wrong about quality or codec is not trusted for its "Blu-ray" or "WEB-DL" either.
 */
export function withFacts(s: Source, c?: LinkCheck): Source {
    if (!c?.bytes && !c?.quality && !c?.audio && !c?.stream) { return s; }
    const wrong = (!!c.quality && c.quality !== s.quality) || (!!c.codec && s.tags.some(t => CODEC_TAGS.includes(t) && t !== c.codec));
    // Dolby Vision only (profile 5): tagged DV without HDR, so a screen without Dolby Vision rules it out.
    const tags = s.tags.filter(t => !(wrong && SOURCE_TYPES.includes(t)) && !(c.codec && CODEC_TAGS.includes(t))
        && !((c.hdr === false || c.dvOnly) && HDR_TAGS.includes(t)));
    if (c.codec) { tags.push(c.codec); }
    if (c.dvOnly) { tags.push('DV'); } else if (c.hdr && !tags.some(t => HDR_TAGS.includes(t))) { tags.push('HDR'); }
    return {
        ...s,
        quality: c.quality ?? s.quality,
        tags,
        bytes: c.bytes ?? s.bytes,
        size: c.bytes ? formatFileSize(c.bytes) : s.size,
        languages: c.audio ?? s.languages,
        // The file's own tracks are the whole list: "Multi" no longer means "may include yours".
        multi: c.audio ? false : s.multi,
        kind: c.stream ?? s.kind,
    };
}

export interface Excluded { source: Source; reason: string }

/** Dim words for a file with no index (proposed; not on the board's list yet). */
export const NO_INDEX = "Can't skip or resume";

/** Quality levels, best first. These are the groups; everything else is a badge. */
export const LEVELS = ['4K', '1440p', '1080p', '720p', 'SD', 'Source'];
/** Recommended's fixed rows (owner, 2026-12-08): a phone's or HD TV's, and a 4K TV's. */
export const PHONE_ROWS = ['1080p', '720p', 'SD'];
export const UHD_TV_ROWS = ['4K', '1080p', '720p'];
const level = (s: Source) => LEVELS.indexOf(s.quality);

export const matches = (s: Source, p: PlayedSource) => s.addonId === p.addonId && (
    p.bingeGroup ? s.stream.bingeGroup === p.bingeGroup
        : !!p.releaseGroup && s.releaseGroup === p.releaseGroup && s.quality === p.quality);

const HEIGHT: Record<string, number> = { '4K': 2160, '1440p': 1440, '1080p': 1080, '720p': 720, SD: 480 };

/**
 * §4.1 "device can't play it well", from what the device reports ([VideoCaps]); undefined when it
 * can or the label doesn't say. Unknown codec: the better of HEVC and H.264. AV1 also has Glide's
 * own software decoder, fine up to 1080p, never at 4K, and not on a low-memory device without AV1 hardware. The words are the board's (§12.8 page 5).
 */
export function deviceProblem(caps: VideoCaps | null, s: Source, lowMemory = false): string | undefined {
    if (!caps) { return undefined; }
    // Its HDR10 base helps only a screen with HDR10 (`dv8` counts that): on one with neither, a Dolby Vision
    // copy was recommended to a plain 720p TV (owner, 2026-12-22). `dv8` is missing on an older APK.
    if (s.tags.includes('DV') && (s.tags.includes('HDR') ? caps.dv8 === false : !(caps.dv5 ?? caps.dv))) { return 'Dolby Vision not supported'; }
    const need = HEIGHT[s.quality];
    if (!need) { return undefined; }
    const codec = s.tags.find(t => t === 'AV1' || t === 'HEVC' || t === 'H.264');
    // No AV1 hardware on a low-memory device: the software decoder failed even at 1080p (1 GB TV, 10-bit).
    if (codec === 'AV1' && caps.av1 === 0 && lowMemory) { return `${s.quality} AV1 not supported`; }
    const has = codec === 'AV1' ? Math.max(caps.av1, 1080) : codec === 'HEVC' ? caps.hevc : codec === 'H.264' ? caps.avc : Math.max(caps.hevc, caps.avc);
    if (has < need) { return `${s.quality}${codec ? ` ${codec}` : ''} not supported`; }
    // 10-bit (labelled, or HDR, which is 10-bit): only decoders listing that profile. Unknown codec:
    // HEVC, as 10-bit copies almost always are. H.264 High10 left to software stutters or fails.
    const tenBit = s.tags.includes('10-bit') || s.tags.some(t => t === 'HDR' || t === 'HDR10+' || t === 'DV');
    const has10 = codec === 'H.264' ? caps.avc10 : codec === 'AV1' ? (caps.av1 > 0 ? caps.av1Main10 : undefined) : caps.hevc10;
    return tenBit && has10 !== undefined && has10 < need ? '10-bit not supported by this device' : undefined;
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
    if (ctx.checked?.get(s.stream.url!)?.plays === false) {
        const codec = s.tags.find(t => t === 'AV1' || t === 'HEVC' || t === 'H.264');
        return `${s.quality}${codec ? ` ${codec}` : ''} not supported`;
    }
    if (s.tags.includes('3D')) { return '3D'; }
    // Can't seek: a resume would start over and overwrite the saved place.
    if (ctx.checked?.get(s.stream.url!)?.noIndex) { return NO_INDEX; }
    if (ctx.maxBytes && s.bytes && s.bytes > ctx.maxBytes) { return 'Over size limit'; }
    if (ctx.maxQuality && level(s) < LEVELS.indexOf(ctx.maxQuality) && level(s) < LEVELS.indexOf('Source')) { return 'Over quality limit'; }
    if (ctx.hideTags?.some(t => s.tags.includes(t))) { return 'Hidden by your filters'; }
    return undefined;
}

/**
 * Fits the usual speed of real plays (0), size unknown (1), too heavy (2). A 1 MB speed test was
 * dropped: it misjudged as often as "everything fits" (2026-12-08).
 */
export function fitOf(s: Source, ctx: RankContext): 0 | 1 | 2 {
    const n = needBps(s, ctx);
    return !ctx.runtimeMin ? 0 : n === undefined ? 1 : n <= (ctx.speedBps ?? ASSUMED_SPEED) * HEADROOM ? 0 : 2;
}

/** What it needs, bytes a second, known (size or playlist) only: a typical rate is a guess. */
function needBps(s: Source, ctx: RankContext): number | undefined {
    const check = ctx.checked?.get(s.stream.url!);
    const bytes = check?.bytes ?? s.bytes;
    return ctx.runtimeMin && bytes ? bytes / (ctx.runtimeMin * 60) : check?.bitrate ? check.bitrate / 8 : undefined;
}

/** The ordered checks of §4.2: each one only breaks the previous one's ties. Lower sorts first. */
function keys(s: Source, ctx: RankContext, addonPos: number, posInAddon: number, spoken: boolean): number[] {
    const check = ctx.checked?.get(s.stream.url!);
    const failed = dead(s, ctx);
    // Tried and no video in time: it won't start before the player gives up. How much sooner than
    // 10 s isn't ranked: the same link started in 4, 15 and 21 s within 25 s (2026-12-07).
    const late = !!check && check.ok !== false && !startsInTime(check);
    const bytes = check?.bytes ?? s.bytes;
    const fit = fitOf(s, ctx);
    const worked = !failed && ctx.worked?.some(p => matches(s, p));
    const lang = !ctx.language || (!s.languages.length && !s.multi) || s.multi || s.languages.includes(ctx.language) ? 0 : 1;
    // An upscale says Blu-ray or WEB but is a stretched smaller copy: rank it as unknown.
    const type = s.tags.includes('Upscaled') ? -1 : SOURCE_TYPES.findIndex(t => s.tags.includes(t));
    const hdr = s.tags.some(t => t === 'HDR' || t === 'DV' || t === 'HDR10+');
    // A cut copy (a TV edit, 95 of 136 min, 2026-12-08) is a different film: after every whole one.
    // ponytail: files only; an HLS copy's length (its playlist's) isn't read.
    const cut = !!ctx.filmMin && !!check?.minutes && check.minutes < ctx.filmMin * CUT_SHARE;
    return [
        // A source whose link is dead now, or one the connection can't carry,
        // only stalls: never first, whatever its quality. Unknown size is a guess: after known fits.
        failed ? 1 : 0,
        fit,
        aboveScreen(s, ctx.screen) ? 1 : 0,
        cut ? 1 : 0,
        // A sharper copy in a language the user doesn't speak is no use: language before quality,
        // when some source is known to be in the user's language ([rankSources]).
        spoken ? lang : 0,
        late ? 1 : 0,
        // Quality first, as every source picker does (AIOStreams, Torrentio, Comet): speed only rules
        // out what can't play, and breaks ties within a quality.
        level(s),
        spoken ? 0 : lang,
        // Among those too heavy, the lighter stalls less. Data saver: the smallest at each quality.
        fit === 2 ? needBps(s, ctx)! : ctx.saveData ? bytes ?? Infinity : 0,
        // A screen known to have no HDR: such a copy after every plain one, even one that worked before.
        hdr && ctx.hdr === false ? 1 : 0,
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

/** The checks of [keys], in order: what a "beat" line names. */
const CHECKS = ['link dead', 'fit', 'above screen', 'cut copy', 'language', 'starts late', 'quality', 'language', 'weight',
    'HDR on a plain screen', 'worked before', 'ready', 'source type', 'HDR', "addon's order", 'addon order'];

/**
 * Playable sources best first (by quality level, then §4.2), and those never auto-picked with
 * why. CAM copies count as playable only when nothing else is.
 */
export function rankSources(sources: Source[], ctx: RankContext = {}): { ranked: Source[]; excluded: Excluded[]; beat: string[] } {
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
    // None known to be in the user's language (an Indian film, an anime): an unlabeled copy is no
    // likelier to be, so language only breaks ties within a quality. Otherwise unlabeled 480p copies
    // went before labeled 1080p ones and took their speed tests.
    const spoken = !!ctx.language && ok.some(s => s.languages.includes(ctx.language!));
    const seen = new Map<string, number>();
    const keyed = ok.map(s => {
        const n = seen.get(s.addonId) ?? 0;
        seen.set(s.addonId, n + 1);
        return { s, k: keys(s, ctx, addons.indexOf(s.addonId), n, spoken) };
    });
    keyed.sort((a, b) => {
        for (let i = 0; i < a.k.length; i++) { if (a.k[i] !== b.k[i]) { return a.k[i] - b.k[i]; } }
        return 0;
    });
    // For the log: the check that put each of the first three ahead of the next.
    const beat = keyed.slice(0, 3).map((x, i) => {
        const n = keyed[i + 1];
        const d = n ? x.k.findIndex((v, j) => v !== n.k[j]) : -1;
        return d < 0 ? 'tie' : CHECKS[d];
    });
    return { ranked: keyed.map(x => x.s), excluded, beat };
}

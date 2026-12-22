// The sources list (docs/addons.md 5.5): what's playable, grouped by addon, with labels. Pure.
import { formatFileSize } from '@/utils/formatUtils';
import { trace } from '@/utils/trace';
import type { Stream } from './types';

export interface AddonStreams {
    addonId: string;
    addonName: string;
    streams: Stream[];
}

export interface Source {
    addonId: string;
    addonName: string;
    stream: Stream;
    /** `4K`, `1080p` … or `Source`. */
    quality: string;
    /** Up to 2 lines of the addon's own text. */
    lines: string[];
    size?: string;
    tags: string[];
    /** Size in bytes, from the addon's number or its text. */
    bytes?: number;
    /** ISO 639-1 audio languages named in the labels; `multi` for "Multi"/"Dual audio". */
    languages: string[];
    multi: boolean;
    /** Debrid marker: true cached (⚡, RD+), false still downloading, undefined no marker. */
    ready?: boolean;
    /** Release group: the filename's last `-WORD` (`FLUX`). */
    releaseGroup?: string;
    /** A stream, not a file, as its link test found ([withFacts]): its name may not say so. */
    kind?: 'hls' | 'dash';
}

const isWeb = (u?: string) => !!u && /^https?:\/\//i.test(u);

/** Labels are read once per stream object: a Source is never changed, and answers keep their streams. */
const described = new WeakMap<Stream, Source>();

/**
 * Reads an answer's labels ahead, about 16 ms at a time with a break between, so [buildSources]
 * finds them read: in one go, PenguPlay's 202 blocked the TV's title page 1.06 s (~5 ms each, 2026-12-19).
 */
export async function readLabels(addonId: string, addonName: string, streams: Stream[]): Promise<void> {
    let t = performance.now();
    for (const stream of streams) {
        if (!described.has(stream) && isWeb(stream.url ?? stream.externalUrl)) { described.set(stream, describe(addonId, addonName, stream)); }
        if (performance.now() - t > 16) { await new Promise(r => setTimeout(r, 0)); t = performance.now(); }
    }
}

/**
 * Playable sources in user order (the `results` order), each addon's own order kept, then
 * "Open in another app" ones. Torrents, Usenet, archives, YouTube and duplicates are dropped
 * silently (decision 2).
 */
export function buildSources(results: AddonStreams[]): { play: Source[]; external: Source[] } {
    const t0 = performance.now();
    let read = 0;
    let total = 0;
    const seen = new Set<string>();
    const play: Source[] = [];
    const external: Source[] = [];
    for (const { addonId, addonName, streams } of results) {
        for (const stream of streams) {
            const list = stream.kind === 'url' && isWeb(stream.url) ? play
                : stream.kind === 'external' && isWeb(stream.externalUrl) ? external
                : null;
            const key = stream.url ?? stream.externalUrl!;
            if (!list || seen.has(key)) { continue; }
            seen.add(key);
            let source = described.get(stream);
            if (!source) { source = describe(addonId, addonName, stream); described.set(stream, source); read++; }
            total++;
            list.push(source);
        }
    }
    if (read) { trace('rank', () => `labels: read ${read} new of ${total} in ${Math.round(performance.now() - t0)} ms`); }
    return { play, external };
}

// Pixel heights before words: "4K Remastered BluRay 1080p" is a 1080p copy. "TC1080P", "1080i" count.
const QUALITIES: [RegExp, string][] = [
    [/(?<!\d)(4320|2160)[pi]\b/i, '4K'],
    [/(?<!\d)1440[pi]\b/i, '1440p'],
    [/(?<!\d)1080[pi]\b/i, '1080p'],
    [/(?<!\d)720[pi]\b/i, '720p'],
    [/(?<!\d)(576|480|360)[pi]\b/i, 'SD'],
    [/\b(8k|4k|uhd)\b/i, '4K'],
    // Case matters: "QHD" is 1440p (AIOStreams), "qHD" in a release name is 540p.
    [/\bQHD\b/, '1440p'],
    [/\bfhd\b/i, '1080p'],
    [/\bsd\b/i, 'SD'],
];

/** `4K` … `SD` from labels; `1920x800` by width; odd heights (`960p`) by size; DVD copies are SD. */
function qualityOf(text: string): string | undefined {
    const known = QUALITIES.find(([re]) => re.test(text))?.[1];
    if (known) { return known; }
    const w = Number(/\b(\d{3,4})x\d{3,4}\b/i.exec(text)?.[1] ?? 0);
    if (w) { return w >= 3200 ? '4K' : w >= 2400 ? '1440p' : w >= 1800 ? '1080p' : w >= 1200 ? '720p' : 'SD'; }
    // Above 4320 it's a typo ("7200p"), not a size.
    const h = Number(/\b(\d{3,4}) ?px?\b/i.exec(text)?.[1] ?? 0);
    if (h && h <= 4320) { return h >= 2000 ? '4K' : h >= 1300 ? '1440p' : h >= 1000 ? '1080p' : h >= 700 ? '720p' : 'SD'; }
    return /\bdvd(rip|r|5|9)?\b/i.test(text) ? 'SD' : undefined;
}

const TAGS: [RegExp, string][] = [
    [/\b(hevc|[xh][ .]?265)\b/i, 'HEVC'],
    [/\b(avc|[xh][ .]?264)\b/i, 'H.264'],
    [/\bav1\b/i, 'AV1'],
    [/\b(dv|dovi|dolby ?vision)\b/i, 'DV'],
    [/\bhdr(10\+?)?\b/i, 'HDR'],
    [/\batmos\b/i, 'Atmos'],
    // 5.1/7.1 audio ("DDP5.1" too), not a "7.1 GB" size nor "15.1".
    [/(?<!\d)7\.1\b(?!\s?[gmk]i?b)/i, '7.1'],
    [/(?<!\d)5\.1\b(?!\s?[gmk]i?b)/i, '5.1'],
];

// Source type and release flags (docs/ux-overhaul.md §4.3). Badges, never groups.
const KINDS: [RegExp, string][] = [
    [/\b(4k)?(bd|uhd)?-?remux\b/i, 'Remux'],
    [/\b(blu-?ray|bd|bd-?rm|bd ?-?rip|br-?rip|bdmux)\b/i, 'Blu-ray'],
    // Plain "WEB" is how scene releases name a WEB-DL; "WEB-Rip" is not one, nor "Madame Web ... WEBRip".
    [/\bweb(-?dl|-?mux)?\b(?![-. ]?rip)(?![\s\S]*\bweb-?rip\b)/i, 'WEB-DL'],
    [/\bweb-?rip\b/i, 'WEBRip'],
    [/\b(hdtv(rip)?|pdtv|tv-?rip|sat-?rip|dvb)\b/i, 'HDTV'],
];
/** Best first; the ranking compares positions. */
export const SOURCE_TYPES = KINDS.map(([, t]) => t);

const FLAGS: [RegExp, string][] = [
    // Cinema recordings and pre-release copies: cam, telesync/ts, telecine/tc, screener, R5, and
    // the Indian "S-Print", "PreDVD", "Pre-HDRip". A `.ts` file extension is stripped before this.
    [/\b(hd-?|hq)?(cam(rip|hd)?|telesync|ts(rip)?|telecine|tc(rip)?)(\b|(?=\d{3,4}p))|\b(dvd|bd|br|hd|web)?-?(scr|screener)\b|\br5\b|\bs[- ]print\b|\bp(re)?-?dvd(rip)?\b|\bpre-?hd-?rip\b/i, 'CAM'],
    [/\bimax\b/i, 'IMAX'],
    [/\b10-?bit\b/i, '10-bit'],
    [/\b(3d|h-?sbs|h-?ou)\b/i, '3D'],
    [/\bhdr10(\+|plus)/i, 'HDR10+'],
    // Stretched from a smaller copy ("2160p AI Upscaled"): not real 4K, whatever the source says.
    [/\b(ai[ ._-]?)?upscaled?\b/i, 'Upscaled'],
];

// ponytail: common audio languages only (words, flags, ISO 639-1); add a row when one is missing.
const LANG_ROWS: [string, string, string][] = [
    ['eng|english|ingles|inglés', '🇬🇧|🇺🇸', 'en'],
    ['spa|spanish|castellano|latino|español', '🇪🇸|🇲🇽', 'es'],
    ['fre|fra|french|vff|vf|français', '🇫🇷', 'fr'],
    ['ger|deu|german|deutsch', '🇩🇪', 'de'],
    ['ita|italian|italiano', '🇮🇹', 'it'],
    ['portuguese|dublado|português', '🇵🇹|🇧🇷', 'pt'],
    ['rus|russian', '🇷🇺', 'ru'],
    ['ukr|ukrainian', '🇺🇦', 'uk'],
    ['hin|hindi', '🇮🇳', 'hi'],
    ['tam|tamil', '', 'ta'],
    ['tel|telugu', '', 'te'],
    ['mal|malayalam', '', 'ml'],
    ['kan|kannada', '', 'kn'],
    ['bengali', '', 'bn'],
    ['jpn|japanese', '🇯🇵', 'ja'],
    ['kor|korean', '🇰🇷', 'ko'],
    ['chi|chinese|mandarin', '🇨🇳', 'zh'],
    ['ara|arabic', '🇦🇪|🇸🇦', 'ar'],
    ['tur|turkish', '🇹🇷', 'tr'],
    ['pol|polish', '🇵🇱', 'pl'],
    ['swe|swedish', '🇸🇪', 'sv'],
    ['dut|nld|dutch', '🇳🇱', 'nl'],
];
const LANGS = LANG_ROWS.map(([w, flags, code]) => [new RegExp(`\\b(${w})\\b`, 'i'), flags ? new RegExp(flags, 'u') : undefined, code] as const);
const LANG_WORDS = LANG_ROWS.map(([w]) => w).join('|');
// Subtitle languages aren't audio: "Sub Eng-Arabic", "ESub", "PLSUB", "Eng.Subs", "NAPISY-PL", and
// AIOStreams' "🇬🇧 Subs / 🇫🇷" and "📝 🇫🇷". Torrentio's "Multi Subs / 🇬🇧" is a list item, not a heading.
const SEP = '[ \\t,+&/|•._\\-]*';
const SUBS = new RegExp(
    `(📝|(?<!multi[ .-]?)\\b(soft-?)?(sub(s|bed|titles?)?|napisy|legendado)\\b)[ \\t:._\\-[(/]*((${LANG_WORDS})\\b${SEP}|\\p{RI}{2}${SEP})*`
    + `|\\b(${LANG_WORDS})[ ._-]subs?\\b|\\b[a-z]{1,3}subs?\\b`, 'giu');
// Not languages: the film's own title ("The Italian Job 1969", "Shang-Chi (2021)"), up to its year,
// or episode; and site names ("www.TamilBlasters.tel").
// It stops at the first bracket: "[DTS Castellano English][2009]" is release detail.
const TITLE = /^[^[\]\n]*?(?=[ \t.([]((19|20)\d\d|S\d{1,2}E\d+)\b)/gim;
// Torrentio flags every language a release names, subtitles too. A release that mentions subtitles
// ("mSubs", "Sub Arabic"; not AIOStreams' "🇬🇧 Subs / 🇫🇷") counts only languages named in words.
const SUB_WORD = /(?<!\p{RI}\s?)\b([a-z]{1,3}|multi[ .-]?|soft-?)?sub(s|bed|titles?)?\b|\b(napisy|legendado)\b/iu;
const SITE = /\bwww\d?[ .]\S+[ .][a-z]{2,4}\b/gi;
// "Multi Subs" is subtitles. Comet's 🌎 means dubbed; AIOStreams' "🌎 English" is only a heading,
// and MediaFusion's 🌐 marks web links and its language line.
const MULTI = /\b(multi(?![ .-]?subs?\b)|dual[ .-]?audio)\b|🌎(?!\s*\p{L})/iu;

// Debrid markers (fixtures: __tests__/addons/referenceLabels.test.ts). Torrentio and AIOStreams:
// "[RD+]" cached, "[RD download]" not, for any service ("[Putio+]", "[P.IO+]", "[PKP download]");
// Comet, MediaFusion, AIOStreams: ⚡ vs ⬇️/⏳; AIOStreams also 🎫 vs 🎟️, "Instant", "❌ Not Ready".
// The bare word "download" is not a marker: release names use it.
const NOT_READY = /⬇|⏳|🎟|\buncached\b|\bnot ready\b|\[[a-z][a-z.]{0,5}\s+download\]/iu;
const READY = /⚡|🎫|\[[a-z][a-z.]{0,5}\+\]|\b(rd|ad|pm|tb|dl|ed|oc)\+|\bcached\b|\binstant\b/iu;

const UNITS: Record<string, number> = { KB: 1e3, KIB: 2 ** 10, MB: 1e6, MIB: 2 ** 20, GB: 1e9, GIB: 2 ** 30, TB: 1e12, TIB: 2 ** 40 };

const SIZE_RE = '(\\d+(?:[.,]\\d+)?)\\s?([KMGT]i?B)\\b';
// Torrentio's 💾 is the file's own size; a pack's title can name another ("[... - 3GB]").
const SIZE_ANY = new RegExp(SIZE_RE, 'gi');
const SIZES = [new RegExp(`💾\\s*${SIZE_RE}`, 'iu'), new RegExp(`\\b${SIZE_RE}`, 'i')];

// Not release groups: the tail of "WEB-DL", "Dual-Lat", "ESub" and the like.
// Nor an anime CRC ("[4CB16872]"), a year, a resolution ("[1080P]") or an episode ("- Ep13").
const NOT_GROUP = /^([0-9a-f]{8}|(19|20)\d\d|\d{3,4}[pi]|ep?\d+|dl|rip|mux|sub|subs|esub|esubs|hd|sd|uhd|dual|lat|audio|multi|x264|x265|h264|h265|hevc|avc|aac|ac3|dts|eng|ita|hindi)$/i;

/** The release group: `-FLUX` at the end of the file or release name, else a trailing `[RAV1NE]`. */
function releaseGroupOf(name: string): string | undefined {
    let s = name.trim().replace(/\.[a-z0-9]{2,4}$/i, '');
    const bracket = /\[([A-Za-z0-9]+)\]\s*$/.exec(s)?.[1];
    s = s.replace(/(\s*\[[^\]]*\])+\s*$/, '');
    // "S01E01 - Pilot", "[S01.E01] Show - Pilot", "1x01 - Pilot": after an episode number a spaced dash starts the episode's title.
    const dash = (/S\d+[ ._-]?E\d+|\b\d+x\d+\b|\bepisode ?\d+|^\d+ -/i.test(s) ? /\S-([A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*)$/ : /\S\s?-\s?([A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*)$/).exec(s)?.[1];
    return [dash, bracket].find(g => g && !NOT_GROUP.test(g));
}

/** A grey line without addon tags: no "[FSL]", no emoji, no size (the row shows it at the right). */
export function cleanLine(line: string): string {
    return line
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\p{Extended_Pictographic}️?/gu, ' ')
        .replace(SIZE_ANY, ' ')
        .replace(/\s*[|·•]\s*(?=[|·•]|$)/g, ' ')
        .replace(/^\s*[|·•,-]\s*/, '')
        .replace(/\s+/g, ' ')
        .trim();
}

export function describe(addonId: string, addonName: string, stream: Stream): Source {
    const name = stream.name ?? '';
    // "[1080p_bd-rip]": underscores separate words in anime and older release names.
    const text = [name, stream.description ?? '', stream.filename ?? ''].join('\n').replace(/_/g, ' ');
    const quality = qualityOf(name) ?? qualityOf(text) ?? 'Source';
    const lines = (stream.description ?? '').split('\n').map(cleanLine).filter(Boolean);
    if (stream.filename && !lines.some(l => l.includes(stream.filename!))) { lines.push(stream.filename); }
    const sizeMatch = SIZES.map(re => re.exec(text)).find(Boolean);
    const sizeNum = sizeMatch ? parseFloat(sizeMatch[1].replace(',', '.')) : 0;
    const flagsText = text.replace(/\.(m2)?ts$/gim, '');
    const audioText = text.replace(SITE, ' ').replace(TITLE, '').replace(SUBS, ' ');
    return {
        addonId,
        addonName,
        stream,
        quality,
        lines: lines.slice(0, 2),
        size: stream.videoSize ? formatFileSize(stream.videoSize) : sizeMatch ? `${sizeMatch[1]} ${sizeMatch[2].toUpperCase()}` : undefined,
        tags: [
            ...KINDS.filter(([re]) => re.test(text)).slice(0, 1).map(([, t]) => t),
            ...TAGS.filter(([re]) => re.test(text)).map(([, tag]) => tag),
            ...FLAGS.filter(([re]) => re.test(flagsText)).map(([, t]) => t),
        ],
        bytes: stream.videoSize ?? (sizeMatch ? sizeNum * UNITS[sizeMatch[2].toUpperCase()] : undefined),
        languages: LANGS.filter(([word, flag]) => word.test(audioText) || (flag?.test(audioText) && !SUB_WORD.test(text))).map(([, , l]) => l),
        multi: MULTI.test(text),
        ready: NOT_READY.test(text) ? false : READY.test(text) ? true : undefined,
        releaseGroup: releaseGroupOf(stream.filename || (stream.description ?? '').split('\n')[0]),
    };
}

export interface LastUsed {
    addonId: string;
    bingeGroup?: string;
    quality?: string;
    url?: string;
}

/** Index of last time's source: the same link, else same addon and `bingeGroup`, else same addon and quality; -1 if none. */
export function lastUsedIndex(sources: Source[], last?: LastUsed): number {
    if (!last) { return -1; }
    const same = last.url ? sources.findIndex(s => s.stream.url === last.url) : -1;
    if (same >= 0) { return same; }
    const byGroup = last.bingeGroup
        ? sources.findIndex(s => s.addonId === last.addonId && s.stream.bingeGroup === last.bingeGroup)
        : -1;
    return byGroup >= 0 ? byGroup
        : sources.findIndex(s => s.addonId === last.addonId && !!last.quality && s.quality === last.quality);
}

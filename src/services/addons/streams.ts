// The sources list (docs/addons.md 5.5): what's playable, grouped by addon, with labels. Pure.
import { formatFileSize } from '@/utils/formatUtils';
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
}

const isWeb = (u?: string) => !!u && /^https?:\/\//i.test(u);

/**
 * Playable sources in user order (the `results` order), each addon's own order kept, then
 * "Open in another app" ones. Torrents, Usenet, archives, YouTube and duplicates are dropped
 * silently (decision 2).
 */
export function buildSources(results: AddonStreams[]): { play: Source[]; external: Source[] } {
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
            list.push(describe(addonId, addonName, stream));
        }
    }
    return { play, external };
}

const QUALITIES: [RegExp, string][] = [
    [/\b(4320p|8k|2160p|4k|uhd)\b/i, '4K'],
    [/\b1440p\b/i, '1440p'],
    [/\b(1080p|fhd)\b/i, '1080p'],
    [/\b720p\b/i, '720p'],
    [/\b(576p|480p|360p|sd)\b/i, 'SD'],
];

/** `4K` … `SD` from labels; odd heights (`960p`, `400p`) by size; DVD copies are SD. */
function qualityOf(text: string): string | undefined {
    const known = QUALITIES.find(([re]) => re.test(text))?.[1];
    if (known) { return known; }
    const h = Number(/\b(\d{3,4}) ?px?\b/i.exec(text)?.[1] ?? 0);
    if (h) { return h >= 2000 ? '4K' : h >= 1300 ? '1440p' : h >= 1000 ? '1080p' : h >= 700 ? '720p' : 'SD'; }
    return /\bdvd(rip|r|5|9)?\b/i.test(text) ? 'SD' : undefined;
}

const TAGS: [RegExp, string][] = [
    [/\b(hevc|[xh][ .]?265)\b/i, 'HEVC'],
    [/\b(avc|[xh][ .]?264)\b/i, 'H.264'],
    [/\bav1\b/i, 'AV1'],
    [/\b(dv|dovi|dolby ?vision)\b/i, 'DV'],
    [/\bhdr(10\+?)?\b/i, 'HDR'],
    [/\batmos\b/i, 'Atmos'],
    // 5.1/7.1 audio, not a "7.1 GB" size.
    [/\b7\.1\b(?!\s?[gmk]i?b)/i, '7.1'],
    [/\b5\.1\b(?!\s?[gmk]i?b)/i, '5.1'],
];

// Source type and release flags (docs/ux-overhaul.md §4.3). Badges, never groups.
const KINDS: [RegExp, string][] = [
    [/\b(bd|uhd)?-?remux\b/i, 'Remux'],
    [/\b(blu-?ray|bdrip|brrip|bdmux)\b/i, 'Blu-ray'],
    // Plain "WEB" is how scene releases name a WEB-DL; "WEB-Rip" is not one.
    [/\bweb(-?dl|-?mux)?\b(?![-. ]?rip)/i, 'WEB-DL'],
    [/\bweb-?rip\b/i, 'WEBRip'],
    [/\b(hdtv|pdtv|tvrip|satrip)\b/i, 'HDTV'],
];
/** Best first; the ranking compares positions. */
export const SOURCE_TYPES = KINDS.map(([, t]) => t);

const FLAGS: [RegExp, string][] = [
    // Cinema recordings and pre-release copies: cam, telesync/ts, telecine/tc, screener, R5.
    // A `.ts` file extension is stripped before this.
    [/\b(hd-?)?(cam(rip)?|telesync|ts(rip)?|telecine|tc)\b|\b(dvd-?)?(scr|screener)\b|\br5\b/i, 'CAM'],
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
    ['ara|arabic', '', 'ar'],
    ['tur|turkish', '🇹🇷', 'tr'],
    ['pol|polish', '🇵🇱', 'pl'],
    ['swe|swedish', '🇸🇪', 'sv'],
    ['dut|nld|dutch', '🇳🇱', 'nl'],
];
const LANGS = LANG_ROWS.map(([w, flags, code]) => [new RegExp(`\\b(${w})\\b${flags ? `|${flags}` : ''}`, 'iu'), code] as const);
const LANG_WORDS = LANG_ROWS.map(([w]) => w).join('|');
// Subtitle languages aren't audio: "Sub Eng-Arabic", "ESub", "PLSUB", "Eng.Subs", "NAPISY-PL".
const SUBS = new RegExp(
    `\\b(soft-?)?(sub(s|bed|titles?)?|napisy|legendado)\\b[ \\t:._\\-[(]*((${LANG_WORDS})\\b[ \\t,+&/._\\-]*)*`
    + `|\\b(${LANG_WORDS})[ ._-]subs?\\b|\\b[a-z]{1,3}subs?\\b`, 'giu');
const MULTI = /\b(multi|dual[ .-]?audio)\b|🌐/iu;

// Debrid markers. Torrentio: "[RD+]" cached, "[RD download]" not; Comet/MediaFusion: ⚡ vs ⬇️/⏳.
// The bare word "download" is not a marker: release names use it.
const NOT_READY = /⬇|⏳|\buncached\b|\[(rd|ad|pm|tb|dl|ed|oc)\s+download\]/iu;
const READY = /⚡|\b(rd|ad|pm|tb|dl|ed|oc)\+|\bcached\b|\binstant\b/iu;

const UNITS: Record<string, number> = { KB: 1e3, KIB: 2 ** 10, MB: 1e6, MIB: 2 ** 20, GB: 1e9, GIB: 2 ** 30, TB: 1e12, TIB: 2 ** 40 };

const SIZE_RE = '(\\d+(?:[.,]\\d+)?)\\s?([KMGT]i?B)\\b';
// Torrentio's 💾 is the file's own size; a pack's title can name another ("[... - 3GB]").
const SIZES = [new RegExp(`💾\\s*${SIZE_RE}`, 'iu'), new RegExp(`\\b${SIZE_RE}`, 'i')];

// Not release groups: the tail of "WEB-DL", "Dual-Lat", "ESub" and the like.
const NOT_GROUP = /^(dl|rip|mux|sub|subs|esub|esubs|hd|sd|uhd|dual|lat|audio|multi|x264|x265|h264|h265|hevc|avc|aac|ac3|dts|eng|ita|hindi)$/i;

/** The release group: `-FLUX` at the end of the file or release name, else a trailing `[RAV1NE]`. */
function releaseGroupOf(name: string): string | undefined {
    let s = name.trim().replace(/\.[a-z0-9]{2,4}$/i, '');
    const bracket = /\[([A-Za-z0-9]+)\]\s*$/.exec(s)?.[1];
    s = s.replace(/(\s*\[[^\]]*\])+\s*$/, '');
    // "S01E01 - Pilot", "[S01.E01] Show - Pilot", "1x01 - Pilot": after an episode number a spaced dash starts the episode's title.
    const dash = (/S\d+[ ._-]?E\d+|\b\d+x\d+\b|\bepisode ?\d+|^\d+ -/i.test(s) ? /\S-([A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*)$/ : /\S\s?-\s?([A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*)$/).exec(s)?.[1];
    return [dash, bracket].find(g => g && !NOT_GROUP.test(g));
}

export function describe(addonId: string, addonName: string, stream: Stream): Source {
    const name = stream.name ?? '';
    const text = [name, stream.description ?? '', stream.filename ?? ''].join('\n');
    const quality = qualityOf(name) ?? qualityOf(text) ?? 'Source';
    const lines = (stream.description ?? '').split('\n').map(l => l.trim()).filter(Boolean);
    if (stream.filename && !lines.some(l => l.includes(stream.filename!))) { lines.push(stream.filename); }
    const sizeMatch = SIZES.map(re => re.exec(text)).find(Boolean);
    const sizeNum = sizeMatch ? parseFloat(sizeMatch[1].replace(',', '.')) : 0;
    const flagsText = text.replace(/\.(m2)?ts$/gim, '');
    const audioText = text.replace(SUBS, ' ');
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
        languages: LANGS.filter(([re]) => re.test(audioText)).map(([, l]) => l),
        multi: MULTI.test(text),
        ready: NOT_READY.test(text) ? false : READY.test(text) ? true : undefined,
        releaseGroup: releaseGroupOf(stream.filename || (stream.description ?? '').split('\n')[0]),
    };
}

export interface LastUsed {
    addonId: string;
    bingeGroup?: string;
    quality?: string;
}

/** Index of last time's source: same addon and `bingeGroup`, else same addon and quality; -1 if none. */
export function lastUsedIndex(sources: Source[], last?: LastUsed): number {
    if (!last) { return -1; }
    const byGroup = last.bingeGroup
        ? sources.findIndex(s => s.addonId === last.addonId && s.stream.bingeGroup === last.bingeGroup)
        : -1;
    return byGroup >= 0 ? byGroup
        : sources.findIndex(s => s.addonId === last.addonId && !!last.quality && s.quality === last.quality);
}

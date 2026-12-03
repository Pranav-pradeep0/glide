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
    [/\b(2160p|4k|uhd)\b/i, '4K'],
    [/\b1440p\b/i, '1440p'],
    [/\b(1080p|fhd)\b/i, '1080p'],
    [/\b720p\b/i, '720p'],
    [/\b(576p|480p|360p|sd)\b/i, 'SD'],
];

const TAGS: [RegExp, string][] = [
    [/\b(hevc|[xh]\.?265)\b/i, 'HEVC'],
    [/\b(avc|[xh]\.?264)\b/i, 'H.264'],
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
    [/\bremux\b/i, 'Remux'],
    [/\b(blu-?ray|bdrip|brrip|bdremux)\b/i, 'Blu-ray'],
    [/\bweb-?dl\b/i, 'WEB-DL'],
    [/\bweb-?rip\b/i, 'WEBRip'],
    [/\bhdtv\b/i, 'HDTV'],
];
/** Best first; the ranking compares positions. */
export const SOURCE_TYPES = KINDS.map(([, t]) => t);

const FLAGS: [RegExp, string][] = [
    // Camera copies: cam, hdcam, telesync, ts. A `.ts` file extension is stripped before this.
    [/\b(hd-?)?(cam(rip)?|telesync|ts(rip)?)\b/i, 'CAM'],
    [/\bimax\b/i, 'IMAX'],
    [/\b10-?bit\b/i, '10-bit'],
    [/\b(3d|h-?sbs|h-?ou)\b/i, '3D'],
    [/\bhdr10(\+|plus)/i, 'HDR10+'],
];

// ponytail: the common audio languages only; add a row when a user's language is missing.
const LANGS: [RegExp, string][] = [
    [/\b(eng|english)\b|🇬🇧|🇺🇸/iu, 'en'],
    [/\b(spa|spanish|castellano|latino)\b|español|🇪🇸|🇲🇽/iu, 'es'],
    [/\b(fre|fra|french|vff|vf)\b|français|🇫🇷/iu, 'fr'],
    [/\b(ger|deu|german|deutsch)\b|🇩🇪/iu, 'de'],
    [/\b(ita|italian|italiano)\b|🇮🇹/iu, 'it'],
    [/\b(portuguese|dublado)\b|português|🇵🇹|🇧🇷/iu, 'pt'],
    [/\b(rus|russian)\b|🇷🇺/iu, 'ru'],
    [/\b(hin|hindi)\b|🇮🇳/iu, 'hi'],
    [/\b(tam|tamil)\b/i, 'ta'],
    [/\b(tel|telugu)\b/i, 'te'],
    [/\b(mal|malayalam)\b/i, 'ml'],
    [/\b(jpn|japanese)\b|🇯🇵/iu, 'ja'],
    [/\b(kor|korean)\b|🇰🇷/iu, 'ko'],
    [/\b(chi|chinese|mandarin)\b|🇨🇳/iu, 'zh'],
    [/\b(ara|arabic)\b/i, 'ar'],
    [/\b(tur|turkish)\b|🇹🇷/iu, 'tr'],
    [/\b(pol|polish)\b|🇵🇱/iu, 'pl'],
];
const MULTI = /\b(multi|dual[ .-]?audio)\b|🌐/iu;

// "[RD download]" / "⬇️" / "Uncached" first: "Uncached" must not read as "cached".
const NOT_READY = /⬇|\buncached\b|\bdownload\b|⏳/iu;
const READY = /⚡|\b(rd|ad|pm|tb|dl|ed|oc)\+|\bcached\b|\binstant\b/iu;

const UNITS: Record<string, number> = { GB: 1e9, GIB: 2 ** 30, MB: 1e6, MIB: 2 ** 20 };

const SIZE = /\b(\d+(?:\.\d+)?)\s?(GB|MB|GiB|MiB)\b/i;

export function describe(addonId: string, addonName: string, stream: Stream): Source {
    const name = stream.name ?? '';
    const text = [name, stream.description ?? '', stream.filename ?? ''].join('\n');
    const quality = QUALITIES.find(([re]) => re.test(name))?.[1]
        ?? QUALITIES.find(([re]) => re.test(text))?.[1]
        ?? 'Source';
    const lines = (stream.description ?? '').split('\n').map(l => l.trim()).filter(Boolean);
    if (stream.filename && !lines.some(l => l.includes(stream.filename!))) { lines.push(stream.filename); }
    const sizeMatch = SIZE.exec(text);
    const flagsText = text.replace(/\.(m2)?ts$/gim, '');
    const languages = LANGS.filter(([re]) => re.test(text)).map(([, l]) => l);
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
        bytes: stream.videoSize ?? (sizeMatch ? parseFloat(sizeMatch[1]) * UNITS[sizeMatch[2].toUpperCase()] : undefined),
        languages,
        multi: MULTI.test(text),
        ready: NOT_READY.test(text) ? false : READY.test(text) ? true : undefined,
        releaseGroup: /-([A-Za-z0-9]+)(?:\.[A-Za-z0-9]{2,4})?$/.exec(stream.filename ?? '')?.[1],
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

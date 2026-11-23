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
    return {
        addonId,
        addonName,
        stream,
        quality,
        lines: lines.slice(0, 2),
        size: stream.videoSize ? formatFileSize(stream.videoSize) : sizeMatch ? `${sizeMatch[1]} ${sizeMatch[2].toUpperCase()}` : undefined,
        tags: TAGS.filter(([re]) => re.test(text)).map(([, tag]) => tag),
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

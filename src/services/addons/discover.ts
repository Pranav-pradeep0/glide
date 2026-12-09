// Rules the Discover screens follow (docs/addons.md S4, S4b, S4c, 8.6, decision 11). Pure.
import { typeLabel } from './parse';
import { discoverRows } from './route';
import type { Manifest, MetaPreview, PosterShape, Row } from './types';

/**
 * Whether a switched-on, allowed addon whose link opens offers a row (TV Search then finds addon
 * titles too). Known without opening any link: `broken` fills in once they are opened.
 */
export function discoverShown(s: {
    addons: { id: string; enabled: boolean; manifest: Manifest; hiddenRows: string[] }[];
    allowAdult: boolean;
    broken: string[];
}): boolean {
    const usable = s.addons.filter(a => a.enabled && !s.broken.includes(a.id) && (s.allowAdult || !a.manifest.adult));
    return discoverRows(usable.map(a => ({ id: a.id, base: '', manifest: a.manifest, hiddenRows: a.hiddenRows }))).length > 0;
}

/** Type chips: All + each row type in order of first appearance; none when there's only one type. */
export function typeChips(rows: Row[]): { key: string | null; label: string }[] {
    const types = [...new Set(rows.map(r => r.catalog.type))];
    return types.length < 2 ? [] : [{ key: null, label: 'All' }, ...types.map(t => ({ key: t, label: typeLabel(t) }))];
}

/** A list key for a row: catalogue keys repeat across addons. */
export const rowId = (r: Row) => `${r.addonId}/${r.key}`;

/** Tiles of one row share a shape: live TV channels are square (8.6), else the first item's shape. */
export function tileShape(type: string, items: MetaPreview[]): PosterShape {
    return type === 'tv' ? 'square' : items[0]?.posterShape ?? 'poster';
}

/** Height over width of a tile. */
export const TILE_RATIO: Record<PosterShape, number> = { poster: 3 / 2, square: 1, landscape: 9 / 16 };

export const SEARCH_MIN = 2;
export const SEARCH_DEBOUNCE_MS = 400;

/** What gets searched for: the trimmed words, or null under 2 characters (S4c). */
export function searchTerm(text: string): string | null {
    const t = text.trim();
    return t.length >= SEARCH_MIN ? t : null;
}

/** Calls `fn` with the last value once `ms` passed without a new one. */
export function debounced<T>(fn: (value: T) => void, ms: number) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return {
        push(value: T) {
            clearTimeout(timer);
            timer = setTimeout(() => fn(value), ms);
        },
        cancel: () => clearTimeout(timer),
    };
}

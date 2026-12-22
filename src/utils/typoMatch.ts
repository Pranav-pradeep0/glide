// Finds names in spite of a small typo: "intersteller" finds "Interstellar.2014.1080p.mkv".
// For when nothing matches exactly. No words are cut out of the names (memory, small TVs).

/** Lower case, no accents or apostrophes, words apart by one space, and a space in front. */
export function foldName(name: string): string {
    const s = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u2019']/g, '');
    return ' ' + s.replace(/[\s._\-–—()[\]{},:;!?"&+/\\]+/g, ' ').trim();
}

/** Typos let through: none in short words, or in ones with a digit (a year, S01E02). */
const allowed = (word: string) => (word.length < 4 || /\d/.test(word) ? 0 : word.length < 8 ? 1 : 2);

// Three rows of the edit distance table, used again for every word.
let before: number[] = [];
let last: number[] = [];
let row: number[] = [];

/**
 * Edits from `word` to the word of `name` starting at `start`, or to its beginning when `word` has
 * 5 letters or more (still being typed). A swap of two letters is one edit. Over `max`: max + 1.
 */
function edits(word: string, name: string, start: number, max: number): number {
    const space = name.indexOf(' ', start);
    const length = (space < 0 ? name.length : space) - start;
    if (length < word.length - max) { return max + 1; }
    const partial = word.length >= 5;
    if (!partial && length > word.length + max) { return max + 1; }
    const width = Math.min(length, word.length + max);
    for (let x = 0; x <= width; x++) { last[x] = x; }
    for (let y = 1; y <= word.length; y++) {
        row[0] = y;
        let best = y;
        const a = word.charCodeAt(y - 1);
        for (let x = 1; x <= width; x++) {
            const b = name.charCodeAt(start + x - 1);
            let d = Math.min(last[x] + 1, row[x - 1] + 1, last[x - 1] + (a === b ? 0 : 1));
            if (x > 1 && y > 1 && a === name.charCodeAt(start + x - 2) && b === word.charCodeAt(y - 2)) {
                d = Math.min(d, before[x - 2] + 1);
            }
            row[x] = d;
            if (d < best) { best = d; }
        }
        if (best > max) { return max + 1; }
        const spare = before;
        before = last;
        last = row;
        row = spare;
    }
    let result = last[width];
    if (partial) { for (let x = 0; x < width; x++) { if (last[x] < result) { result = last[x]; } } }
    return result;
}

/**
 * Indexes into `folded` (names through `foldName`) that have every word of `query`, closest first.
 * ponytail: a word's first letter has to be right. It keeps this fast and free of odd matches; to
 * lift it, compare every word, not only those starting with the letter.
 */
export function typoMatches(folded: readonly string[], query: string): number[] {
    const words = foldName(query).trim().split(' ').filter(Boolean).map(word => ({ word, max: allowed(word), at: ' ' + word[0] }));
    if (words.length === 0) { return []; }
    const found: { index: number; off: number }[] = [];
    for (let index = 0; index < folded.length; index++) {
        const name = folded[index];
        let off = 0;
        for (const { word, max, at } of words) {
            let best = max + 1;
            if (name.includes(' ' + word)) {
                best = 0;
            } else if (max > 0) {
                for (let p = name.indexOf(at); p >= 0 && best > 1; p = name.indexOf(at, p + 1)) {
                    best = Math.min(best, edits(word, name, p + 1, max));
                }
            }
            if (best > max) { off = -1; break; }
            off += best;
        }
        if (off >= 0) { found.push({ index, off }); }
    }
    return found.sort((a, b) => a.off - b.off || a.index - b.index).map(f => f.index);
}

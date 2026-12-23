/**
 * The first-run story's sums, ported from the approved mock-up (mount.js). `page` runs 0 to 3, 4 is
 * leaving; `leave` 0 to 1 is Skip opening the film from wherever it is.
 */

export const clamp = (x: number, lo: number, hi: number) => {
    'worklet';
    return x < lo ? lo : x > hi ? hi : x;
};

export const smooth = (x: number) => {
    'worklet';
    const t = clamp(x, 0, 1);
    return t * t * (3 - 2 * t);
};

/** 1 until the exit starts, gone a fifth of the way into it. */
export const staying = (page: number, leave: number) => {
    'worklet';
    return 1 - smooth(Math.max(page - 3, leave) * 5);
};

export const wordsOpacity = (i: number, page: number, leave: number) => {
    'worklet';
    // The last page's words don't fade by distance on the way out; `staying` takes them.
    const d = i === 3 ? Math.min(page - i, 0) : page - i;
    return Math.max(0, 1 - Math.abs(d) * 2.4) * staying(page, leave);
};

/** How much dot `i` is the current one, 0 to 1. */
export const dotShare = (i: number, page: number) => {
    'worklet';
    return Math.max(0, 1 - Math.abs(clamp(page, 0, 3) - i));
};

/** Where a released swipe goes: `moved` dp towards the next page, from the page it began on. */
export const swipeTarget = (start: number, moved: number) => {
    'worklet';
    const at = Math.round(start);
    return clamp(Math.abs(moved) > 50 ? at + Math.sign(moved) : at, 0, 3);
};

/** How long a move takes. One that starts between pages (after a drag) is short and eases out. */
export const moveOf = (from: number, to: number) => {
    const between = from % 1 !== 0;
    return { ms: to === 4 ? 2100 : between ? 700 : 1500, easeOut: between };
};

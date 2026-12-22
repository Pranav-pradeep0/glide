/** Posters drawn before and after the anchor: the half screen on each side, and one or two past its edge (1 GB TVs). */
const BEFORE = 4;
const AFTER = 8;
/** The anchor moves in steps, so a held Left / Right redraws the row once every few posters. */
const STEP = 3;

/** Which posters of a TV row are drawn, around the focused one (Posters' TvPosters). */
export const rowWindow = {
    anchor: (index: number) => Math.floor(index / STEP) * STEP,
    around: (anchor: number, count: number) => {
        const to = Math.min(count, anchor + AFTER);
        return { from: Math.min(Math.max(0, anchor - BEFORE), to), to, nearEnd: count > 0 && to === count };
    },
};

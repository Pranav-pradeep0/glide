/** Posters drawn before and after the focused one: the half screen on each side, and one or two past its edge (1 GB TVs). */
const BEFORE = 4;
const AFTER = 7;
/** The next page is asked for this many posters before the end: about 3 s of a held Right. */
const AHEAD = 24;

/** Which posters of a TV row are drawn, around the focused one (Posters' TvPosters), and when the row needs more. */
export const rowWindow = {
    around: (index: number, count: number) => {
        const to = Math.min(count, index + AFTER);
        return { from: Math.min(Math.max(0, index - BEFORE), to), to };
    },
    nearEnd: (index: number, count: number) => index + AHEAD >= count,
};

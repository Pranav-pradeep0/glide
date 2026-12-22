// Pure geometry of the Discover wheel (board tv-discover-wheel-level), unit-tested.
/**
 * The wheel screen top to bottom, in dp (owner, 2026-12-22): 26 to the type bar (40 high), 24 to the
 * words (at most 143 high: a two-line name, the info line and one line of story), 24 to the card.
 */
export const BAR_TOP = 26;
export const WORDS = { top: BAR_TOP + 40 + 24, height: 143 };
/** Less the 80 dp side menu: the wheel's centre, radius, card size, angles (degrees). The selected card is drawn at (257, 257). */
export const CENTRE = { x: 64, y: 666 };
const RADIUS = 400;
export const CARD = { w: 120, h: 180 };
const SELECTED_DEG = -50;
const STEP_DEG = 13;
/** Cards already passed tuck in behind the selected one: further round the wheel they covered the row names and the words. */
const PASSED_DEG = 4;

/** Where a card `d` steps from the selected one (fractional while turning) sits and how it looks. */
export function wheelCard(d: number) {
    'worklet';
    const a = Math.abs(d);
    const rad = ((SELECTED_DEG + (d < 0 ? PASSED_DEG * Math.max(d, -1) : STEP_DEG * d)) * Math.PI) / 180;
    return {
        x: CENTRE.x + RADIUS * Math.cos(rad) - CARD.w / 2,
        y: CENTRE.y + RADIUS * Math.sin(rad) - CARD.h / 2 - 6 * Math.max(0, 1 - a),
        // Selected 7% larger; then 9% smaller per step, down to 62%.
        scale: a < 1 ? 1.07 - 0.16 * a : Math.max(0.62, 1 - 0.09 * a),
        // A black layer over the picture: none on the selected card, .58 next to it, at most .85.
        dim: a < 1 ? 0.58 * a : Math.min(0.45 + 0.13 * a, 0.85),
        z: Math.round(100 - a * 10),
    };
}

/** Up / Down: the new row's cards turn in from this many cards away. */
export const SWING = 0.6;
/** The cards seen as a row turns in, before and after its selected one: the others are off the screen or behind a larger card. */
export const ARRIVING = { before: 1, after: 3 };

/** The row names' column: left edge and the most a name may take, 24 short of the card (dp, less the side menu). */
export const NAMES = { left: 48, width: 185, above: 3, below: 4 };
const NAME_INDENT = 14;
const FADE_UP = [1, 0.55, 0.36, 0.22, 0];
const FADE_DOWN = [1, 0.55, 0.36, 0.22, 0.12, 0];

/**
 * A row's name `d` rows from the current one: like a drawn bowstring, the current one is pulled towards the
 * card, bright and large, and each step away falls back 11 to the left and fades (owner, 2026-12-22).
 * `y` is from the card's middle.
 */
export function wheelName(d: number) {
    'worklet';
    const a = Math.abs(d);
    const fade = d < 0 ? FADE_UP : FADE_DOWN;
    const k = Math.min(Math.floor(a), fade.length - 1);
    const next = Math.min(k + 1, fade.length - 1);
    return {
        x: NAME_INDENT - 11 * a,
        y: 30 * d + 4 * Math.max(-1, Math.min(1, d)),
        scale: 1 - (1 - 16 / 20) * Math.min(1, a),
        opacity: fade[k] + (fade[next] - fade[k]) * (a - k > 1 ? 1 : a - k),
    };
}

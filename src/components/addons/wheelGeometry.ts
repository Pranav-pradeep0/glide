// Pure geometry of the Discover wheel (board tv-discover-wheel-level), unit-tested.
/** Board 960x540 less the 80 dp side menu: the wheel's centre, radius, card size, angles (degrees). */
export const CENTRE = { x: 120 - 80, y: 640 };
const RADIUS = 400;
export const CARD = { w: 120, h: 180 };
const SELECTED_DEG = -50;
const STEP_DEG = 13;

/** Where a card `d` steps from the selected one (fractional while turning) sits and how it looks. */
export function wheelCard(d: number) {
    'worklet';
    const a = Math.abs(d);
    const rad = ((SELECTED_DEG + STEP_DEG * d) * Math.PI) / 180;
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


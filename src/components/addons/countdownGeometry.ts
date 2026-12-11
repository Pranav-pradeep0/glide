/**
 * Pure geometry for the countdown dots (docs/ux-overhaul.md §12.9 part 2). Everything here is a
 * 'worklet' so the dots can call it on the UI thread every frame; no React, no Reanimated import.
 * Time is in ms since the count restarted. A "piece" is a dash on one long path that runs over
 * every dot (the top one over the tops, the bottom one under); `d` is where the dash starts along it.
 */

export type DotsGeom = {
    n: number;
    /** Dot diameter, slot width, path radius. */
    dot: number; slot: number; r: number;
    /** Piece length (3/4 r), half circle length, path length from one arc start to the next. */
    L: number; arc: number; S: number;
    /** Path position of the last arc's end, how far the gather line travels, the whole path. */
    E: number; D: number; T: number;
    /** ms after the wrap starts when the gather line is at each dot's centre. */
    splitMs: number[];
};

export const HAND_MS = 450;
export const WRAP_MS = 900;
const GATHER_MS = 450;
const SETTLE_MS = 150;
/** Longest any dot animation runs from a restart (the wrap's last dot, bounce included). */
export const DOT_MS = 1100;

export function bez(x1: number, y1: number, x2: number, y2: number, x: number) {
    'worklet';
    if (x <= 0) { return 0; }
    if (x >= 1) { return 1; }
    let lo = 0, hi = 1, s = x;
    for (let i = 0; i < 14; i++) {
        s = (lo + hi) / 2;
        const bx = 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s;
        if (bx < x) { lo = s; } else { hi = s; }
    }
    return 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
}

const clamp01 = (v: number) => { 'worklet'; return v < 0 ? 0 : v > 1 ? 1 : v; };

export function dotsGeom(n: number, size: 'tv' | 'phone'): DotsGeom {
    const [dot, slot, r] = size === 'tv' ? [6, 22, 8] : [6, 22, 8].map(v => v * 5 / 6); // phone: the TV dots at 5/6, same proportions
    const arc = Math.PI * r;
    const S = arc + slot - 2 * r;
    const E = (n - 1) * S + arc;
    const D = (n - 1) * slot + 2 * r;
    const splitMs: number[] = [];
    for (let k = 0; k < n; k++) {
        const p = ((n - 1 - k) * slot + r) / D;
        let lo = 0, hi = 1;
        for (let i = 0; i < 20; i++) {
            const m = (lo + hi) / 2;
            if (bez(0.5, 0, 0.75, 0.5, m) < p) { lo = m; } else { hi = m; }
        }
        splitMs.push(((lo + hi) / 2) * GATHER_MS);
    }
    return { n, dot, slot, r, L: 0.75 * r, arc, S, E, D, T: E + D + 3.2 * r, splitMs };
}

/** The pieces' path (top: over every dot; bottom: under), with `pad` room on the left for the overshoot. */
export function piecesPath(g: DotsGeom, top: boolean, pad: number) {
    const cy = (g.slot + 1) / 2, sweep = top ? 1 : 0;
    const left = (k: number) => pad + k * g.slot + g.slot / 2 - g.r;
    let d = `M${left(0)},${cy}`;
    for (let k = 0; k < g.n; k++) {
        d += `${k ? `L${left(k)},${cy}` : ''}A${g.r},${g.r} 0 0 ${sweep} ${left(k) + 2 * g.r},${cy}`;
    }
    return `${d}L${left(0) - 1.6 * g.r},${cy}L${left(0)},${cy}`;
}

/**
 * Where the piece starts along the path and how long it is.
 * `H`: 0 for a jump (no hand-over), HAND_MS for a step, WRAP_MS after the last dot. The piece
 * then goes round dot `to` so that the halves meet at `total`.
 */
export function pieceAt(g: DotsGeom, from: number, to: number, H: number, total: number, t: number): [number, number] {
    'worklet';
    const { L, arc, S, E, D, r } = g;
    if (t < H) {
        if (H === WRAP_MS) {
            if (t < GATHER_MS) {
                const p = bez(0.5, 0, 0.75, 0.5, t / GATHER_MS);
                const len = L + 2 * L * p;
                return [E + D * p - len, len];
            }
            const a = E + D - 3 * L, b = E + D + 1.6 * r - L;
            if (t < GATHER_MS + SETTLE_MS) {
                const q = bez(0.1, 0.542, 0.4, 1, (t - GATHER_MS) / SETTLE_MS);
                return [a + (b - a) * q, 3 * L - 2 * L * q];
            }
            const q = bez(0.45, 0, 0.55, 1, (t - GATHER_MS - SETTLE_MS) / (WRAP_MS - GATHER_MS - SETTLE_MS));
            return [b + (g.T - L - b) * q, L];
        }
        const q = bez(0.45, 0, 0.25, 1, t / H);
        if (to < from) {
            // Back one title: the piece runs left along the straight line through the middle of the
            // dots (the path's last stretch, which starts at the last dot's right, x = xE).
            const xE = (g.n - 1) * g.slot + 2 * r;
            const a = E + xE - from * g.slot, b = E + xE - to * g.slot - L;
            return [a + (b - a) * q, L];
        }
        const a = from * S + arc - L;
        return [a + (to * S - a) * q, L];
    }
    const e = bez(0.45, 0, 0.55, 1, clamp01((t - H) / (total - H)));
    return [to * S + (arc - L) * e, L];
}

/** How far a dot's halves are apart (y), their inner corner radius (ci), ms after its split. Resting: 0, 0. */
export function halves(g: DotsGeom, s: number): [number, number] {
    'worklet';
    const k = g.dot;
    if (s <= 0 || s >= 432) { return [0, 0]; }
    if (s < 62) { const e = bez(0.2, 0.8, 0.4, 1, s / 62); return [0.35 * k * e, 0.22 * k * e]; }
    if (s < 312) { const e = 1 - bez(0.55, 0, 0.75, 0.4, (s - 62) / 250); return [0.35 * k * e, 0.22 * k * e]; }
    if (s < 372) { return [-0.052 * k * bez(0.2, 0.8, 0.4, 1, (s - 312) / 60), 0]; }
    return [-0.052 * k * (1 - bez(0.42, 0, 0.58, 1, (s - 372) / 60)), 0];
}

/** One dot as two halves in a single path (no seam when closed). */
export function dotPath(cx: number, cy: number, R: number, y: number, ci: number) {
    'worklet';
    const c = ci < 0.01 ? 0.01 : ci, x0 = cx - R, x1 = cx + R;
    const t0 = cy - R - y, t1 = t0 + R + c;
    const b1 = cy + R + y, b0 = b1 - R - c;
    return `M${x0},${t0 + R}A${R},${R} 0 0 1 ${x1},${t0 + R}V${t1 - c}A${c},${c} 0 0 1 ${x1 - c},${t1}H${x0 + c}A${c},${c} 0 0 1 ${x0},${t1 - c}Z`
        + `M${x1},${b1 - R}A${R},${R} 0 0 1 ${x0},${b1 - R}V${b0 + c}A${c},${c} 0 0 1 ${x0 + c},${b0}H${x1 - c}A${c},${c} 0 0 1 ${x1},${b0 + c}Z`;
}

/** The dot's light, 0.4 to 1, at ms `u` after a restart. `isNew`/`isOld`: the dot just lit / just left. */
export function dotLight(isNew: boolean, isOld: boolean, H: number, u: number) {
    'worklet';
    if (isNew) { return 0.4 + 0.6 * clamp01(H ? (u - H) / 150 : u / 200); }
    if (isOld) { return 1 - 0.6 * clamp01(H ? (u - 100) / (HAND_MS - 100) : u / 200); }
    return 0.4;
}

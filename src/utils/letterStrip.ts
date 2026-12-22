import { motion } from '@/theme/theme';
import { indexLetter } from '@/utils/alphabetIndex';

/**
 * How the phone's A–Z strip moves (design board, "Music letters"). Plain worklets with no views, so
 * they can be tested: `components/LetterStrip.tsx` draws what `stripView` returns. Distances are dp.
 */

export const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];
const N = LETTERS.length;

/** Marker sizes: on the letter at rest, and beside a finger. */
const REST = 20;
export const DISC = 56;
/** How far left of the strip the marker goes under a finger. */
const OUT = 82;

/** Where each letter starts in a list sorted by `keyOf`. */
export interface LetterIndex {
    /** First item at or after the letter; the last item when there is none. */
    first: number[];
    /** Whether an item really starts with it. */
    has: boolean[];
}

export function letterIndex<T>(items: T[], keyOf: (item: T) => string): LetterIndex {
    const first: number[] = [];
    const has = LETTERS.map(() => false);
    items.forEach((item, i) => {
        const at = LETTERS.indexOf(indexLetter(keyOf(item)));
        if (at >= first.length) { has[at] = true; }
        while (first.length <= at) { first.push(i); }
    });
    while (first.length < N) { first.push(items.length - 1); }
    return { first, has };
}

/** The list and strip as measured. */
export interface StripLayout {
    /** Strip height, which is also the list's. */
    height: number;
    /** The furthest the list scrolls. */
    max: number;
    /** Scroll offset of each letter's first song. */
    starts: number[];
    has: boolean[];
    /** End of the last song. */
    end: number;
}

export function stripLayout(index: LetterIndex, count: number, height: number, contentHeight: number, bottomPadding: number): StripLayout {
    const end = Math.max(0, contentHeight - bottomPadding);
    // Every song row is the same height, so the content height gives it.
    const row = count > 0 ? end / count : 0;
    return { height, max: Math.max(0, contentHeight - height), starts: index.first.map((i) => i * row), has: index.has, end };
}

export interface StripState {
    /** Marker position in letters, with decimals, and its speed. */
    at: number;
    vAt: number;
    /** 0 on the letter, 1 out beside the finger. */
    out: number;
    vOut: number;
    /** List offset and speed. */
    scroll: number;
    vScroll: number;
    /** Gap between marker and finger at first touch, closing. */
    gap: number;
    vGap: number;
    finger: number;
    fingerEased: number;
    touch: boolean;
    /** The letter let go on, kept until the list moves; -1 while the list leads. */
    held: number;
    /** The letter written in the marker, and its small settle after a change. */
    shown: number;
    settle: number;
    vSettle: number;
    dir: number;
    /** Stretch from the marker's own speed. */
    stretch: number;
}

export const stripAtRest = (): StripState => ({
    at: 0, vAt: 0, out: 0, vOut: 0, scroll: 0, vScroll: 0, gap: 0, vGap: 0, finger: 0, fingerEased: 0,
    touch: false, held: -1, shown: 0, settle: 0, vSettle: 0, dir: 1, stretch: 0,
});

export function clamp(x: number, lo = 0, hi = 1): number {
    'worklet';
    return Math.min(hi, Math.max(lo, x));
}

function mix(a: number, b: number, t: number): number {
    'worklet';
    return a + (b - a) * t;
}

/** Speed after `h` seconds on a spring towards `to`. */
function pull(x: number, v: number, to: number, spring: { stiffness: number; damping: number }, h: number): number {
    'worklet';
    return v + (spring.stiffness * (to - x) - spring.damping * v) * h;
}

/** The finger's place in letters, not rounded. */
export function fingerAt(y: number, height: number): number {
    'worklet';
    return height > 0 ? clamp((y / height) * N - 0.5, 0, N - 1) : 0;
}

/** List offset for a place on the strip: slowest at each letter's first song. */
export function scrollFor(at: number, list: StripLayout): number {
    'worklet';
    const i = Math.min(N - 2, Math.floor(at));
    const t = at - i;
    return Math.min(list.max, mix(list.starts[i], list.starts[i + 1], t * t * (3 - 2 * t)));
}

/** The letter being read at a list offset, and the marker's exact place between letters. */
export function letterFor(scroll: number, list: StripLayout): [number, number] {
    'worklet';
    // On the last screenful the reading line moves down it, so the last letters are reached.
    const last = Math.max(1, Math.min(list.height, list.max));
    let line = clamp(scroll, 0, list.max);
    line += clamp((line - (list.max - last)) / last) * Math.max(0, list.end - list.max - 6);
    let before = -1;
    let i = -1;
    let next = -1;
    for (let k = 0; k < N; k++) {
        if (!list.has[k]) { continue; }
        if (i < 0 || line >= list.starts[k]) { before = i; i = k; next = -1; }
        else { next = k; break; }
    }
    if (i < 0) { return [0, 0]; }
    const from = list.starts[i];
    const to = next < 0 ? list.end : list.starts[next];
    const t = to > from ? clamp((line - from) / (to - from)) : 0;
    const lo = before < 0 ? i : (before + i) / 2;
    const hi = next < 0 ? i : (i + next) / 2;
    return [i, t < 0.5 ? mix(lo, i, t * 2) : mix(i, hi, t * 2 - 1)];
}

/** The nearest letter with songs, looking down the strip first. */
export function nearestWithSongs(at: number, has: boolean[]): number {
    'worklet';
    const from = Math.round(at);
    for (let i = from; i < N; i++) { if (has[i]) { return i; } }
    for (let i = from; i >= 0; i--) { if (has[i]) { return i; } }
    return from;
}

export function grabStrip(s: StripState, y: number, list: StripLayout) {
    'worklet';
    s.touch = true;
    s.finger = s.fingerEased = fingerAt(y, list.height);
    s.gap = s.at - s.finger;
    s.vGap = s.vAt;
}

export function letGo(s: StripState, at: number, list: StripLayout) {
    'worklet';
    s.touch = false;
    s.held = nearestWithSongs(at, list.has);
}

/**
 * Moves everything on by `dt` seconds. While `s.touch` or `s.held` leads, `s.scroll` is where the
 * list should go; otherwise the caller keeps `s.scroll` and `s.vScroll` up to date from the list.
 * Returns whether anything is still moving.
 */
export function stepStrip(s: StripState, dt: number, list: StripLayout, less: boolean): boolean {
    'worklet';
    const soft = motion.soft;
    const tight = motion.spatial;
    const slot = Math.max(1, list.height / N);
    const wasAt = s.at;
    const wasOut = s.out;

    if (less) {
        s.at = s.touch ? Math.round(s.finger) : s.held >= 0 ? s.held : letterFor(s.scroll, list)[0];
        s.fingerEased = s.finger;
        s.out = s.touch ? 1 : 0;
        s.vAt = s.vOut = s.gap = s.vGap = s.settle = s.vSettle = s.stretch = 0;
        if (s.touch || s.held >= 0) { s.scroll = Math.min(list.max, list.starts[s.at]); s.vScroll = 0; }
        s.shown = s.at;
        return false;
    }

    // Small steps keep the springs steady through a slow frame.
    const steps = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / steps;
    for (let j = 0; j < steps; j++) {
        if (s.touch) {
            s.fingerEased += (s.finger - s.fingerEased) * (1 - Math.exp(-h / 0.012));
            s.vGap = pull(s.gap, s.vGap, 0, soft, h);
            s.gap += s.vGap * h;
            s.vScroll = pull(s.scroll, s.vScroll, scrollFor(s.fingerEased, list), tight, h);
            s.scroll += s.vScroll * h;
            s.at = clamp(s.fingerEased + s.gap, -0.4, N - 0.6);
        } else {
            let to = s.held;
            if (s.held >= 0) {
                s.vScroll = pull(s.scroll, s.vScroll, Math.min(list.max, list.starts[s.held]), tight, h);
                s.scroll += s.vScroll * h;
            } else {
                const [letter, exact] = letterFor(s.scroll, list);
                // Between letters while the list moves; onto the letter as it slows.
                to = mix(letter, exact, clamp(Math.abs(s.vScroll) / 260));
            }
            s.vAt = pull(s.at, s.vAt, to, s.held >= 0 ? soft : tight, h);
            s.at += s.vAt * h;
        }
        const outTo = s.touch ? 1 : s.held >= 0 ? 0 : 0.34 * clamp((Math.abs(s.vScroll) - 150) / 2600);
        s.vOut = pull(s.out, s.vOut, outTo, soft, h);
        s.out += s.vOut * h;
        s.vSettle = pull(s.settle, s.vSettle, 0, tight, h);
        s.settle += s.vSettle * h;
    }

    const speed = (s.at - wasAt) / dt;
    if (s.touch) { s.vAt += (speed - s.vAt) * (1 - Math.exp(-dt / 0.03)); }
    // Taller when it moves along the strip, wider when it pops out.
    const stretchTo = clamp((Math.abs(speed) * slot) / 1100) * 0.22
        - clamp((Math.abs((s.out - wasOut) / dt) * OUT) / 1100) * 0.2;
    s.stretch += (stretchTo - s.stretch) * (1 - Math.exp(-dt / 0.045));

    // A little past halfway, so a marker resting between two letters doesn't flicker.
    if (Math.abs(s.at - s.shown) > 0.56) {
        const letter = clamp(Math.round(s.at), 0, N - 1);
        if (letter !== s.shown) {
            s.dir = letter > s.shown ? 1 : -1;
            s.shown = letter;
            s.settle = Math.min(1, s.settle + 0.7);
        }
    }
    return s.touch || Math.abs(s.vOut) + Math.abs(s.vAt) + Math.abs(s.vScroll) * 0.02 + Math.abs(s.stretch) + Math.abs(s.settle) > 0.004;
}

/** What to draw. */
export interface StripView {
    at: number;
    out: number;
    shown: number;
    /** Marker: offset from the strip's centre line, centre height, scale of the full-size disc. */
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    /** The letter inside it. */
    glyph: number;
    glyphY: number;
    /** 0..1: the page colour behind the wave. */
    shade: number;
    slot: number;
}

export function stripView(s: StripState, height: number): StripView {
    'worklet';
    const slot = height / N;
    const size = REST + (DISC - REST) * s.out;
    const r = size / 2;
    // Kept inside the strip, easing into both ends rather than stopping dead.
    const round = (9 * clamp(s.out)) ** 2;
    let y = (s.at + 0.5) * slot;
    y = (y + r + Math.sqrt((y - r) ** 2 + round)) / 2;
    const low = height - r;
    y = (y + low - Math.sqrt((y - low) ** 2 + round)) / 2;
    const scale = size / DISC;
    return {
        at: s.at, out: s.out, shown: s.shown, slot, y,
        x: -OUT * s.out,
        scaleX: scale * (1 - 0.75 * s.stretch),
        scaleY: scale * (1 + s.stretch),
        glyph: (0.4 + 0.6 * s.out) * (1 - 0.16 * s.settle),
        glyphY: s.dir * s.settle * r * 0.16,
        shade: clamp((s.out - 0.35) / 0.55),
    };
}

/** Letter `i` in the wave: its offset, size and how visible it is. */
export function letterView(i: number, v: StripView, less: boolean) {
    'worklet';
    const d = i - v.at;
    const near = Math.exp((-d * d) / 7.2);
    const wave = less ? 0 : v.out * near;
    // Hidden where the marker covers it: by distance at rest, by letter when the marker is out.
    const away = Math.abs(d) * v.slot * (1 + 0.38 * wave);
    const r = (REST + (DISC - REST) * v.out) / 2;
    const soft = clamp((Math.abs(d) - 0.2) / 0.75);
    const clear = less && v.out > 0
        ? 1
        : mix(clamp((away - r - 0.5) / 7), soft * soft * soft * (soft * (soft * 6 - 15) + 10), v.shade);
    return {
        x: -44 * wave,
        y: 0.38 * v.slot * wave * d,
        scale: 1 + 0.75 * wave,
        opacity: clear,
        /** How much a letter without songs shows as itself rather than as a dot. */
        named: clamp((wave * 1.6 - 0.24) / 0.16),
    };
}

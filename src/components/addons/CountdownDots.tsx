import React, { useEffect, useMemo, useRef } from 'react';
import { View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedProps, useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { useAskedLessMotion } from '@/hooks/useLessMotion';
import { IS_TV } from '@/utils/tv';
import { DOT_MS, HAND_MS, WRAP_MS, dotLight, dotPath, dotsGeom, halves, pieceAt, piecesPath, type DotsGeom } from './countdownGeometry';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const LINEAR = { easing: Easing.linear };
/** TV: the slow pieces move about 1 px in this time, so drawing them on every frame only costs (2026-12-22: 61 slow frames a second). */
const TV_STEP_MS = 100;

/**
 * The page dots with the countdown (docs/ux-overhaul.md §12.9 part 2). Two pieces leave the lit
 * dot's left, go over and under it and meet at its right as the count ends; the joined piece then
 * runs through to the next dot (after the last dot: gathers back through all of them).
 * The dots own no timer: `cycle` changes whenever the hero restarts its count, and the pieces start
 * again from `index`'s left. All motion runs on the UI thread from shared values.
 */
/** The dots row's height: one slot, plus a pixel for the stroke. */
export const dotsHeight = (size: 'tv' | 'phone') => dotsGeom(1, size).slot + 1;

export function CountdownDots({ count, index, cycle, size, running, period }: {
    count: number;
    /** The title being shown. */
    index: number;
    /** Changes each time the count restarts. */
    cycle: number;
    size: 'tv' | 'phone';
    /** False while the hero's timer is stopped: nothing moves, no pieces. */
    running: boolean;
    /** The count, ms. */
    period: number;
}) {
    const g = useMemo(() => dotsGeom(count, size), [count, size]);
    // On low-memory TVs too (owner, 2026-12-22): they show when the next title comes.
    const less = useAskedLessMotion();
    const pad = Math.ceil(1.6 * g.r + 2);
    const w = count * g.slot, h = g.slot + 1;
    return (
        <View style={{ width: w, height: h }} pointerEvents="none" importantForAccessibility="no-hide-descendants">
            <Svg width={w + 2 * pad} height={h} style={{ position: 'absolute', left: -pad, top: 0 }}>
                {less
                    ? Array.from({ length: count }, (_, k) => (
                        <Circle key={k} cx={pad + k * g.slot + g.slot / 2} cy={h / 2} r={g.dot / 2} fill="#fff" fillOpacity={k === index ? 1 : 0.4} />
                    ))
                    : <Moving g={g} index={index} cycle={cycle} running={running} period={period} pad={pad} h={h} />}
            </Svg>
        </View>
    );
}

function Moving({ g, index, cycle, running, period, pad, h }: {
    g: DotsGeom; index: number; cycle: number; running: boolean; period: number; pad: number; h: number;
}) {
    const t = useSharedValue(0);
    const u = useSharedValue(DOT_MS);
    const vis = useSharedValue(0);
    const from = useSharedValue(-1);
    const to = useSharedValue(index);
    const hand = useSharedValue(0);
    const prev = useRef(-1);
    useEffect(() => {
        if (!running) {
            // Stopped: freeze where they are (a finger on the picture), or hide when the dot changed.
            cancelAnimation(t); cancelAnimation(u);
            if (index !== prev.current) { vis.value = 0; u.value = DOT_MS; from.value = -1; to.value = index; prev.current = -1; }
            return;
        }
        const p = prev.current;
        const wrap = p === g.n - 1 && index === 0 && g.n > 1;
        const step = p >= 0 && Math.abs(index - p) === 1;
        from.value = p >= 0 && p !== index ? p : -1;
        to.value = index;
        hand.value = wrap ? WRAP_MS : step ? HAND_MS : 0;
        prev.current = index;
        t.value = 0; u.value = 0; vis.value = 1;
        t.value = withTiming(period, { duration: period, ...LINEAR });
        u.value = withTiming(DOT_MS, { duration: DOT_MS, ...LINEAR });
    }, [cycle, running, index]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => () => { cancelAnimation(t); cancelAnimation(u); }, [t, u]);

    // The quick hand-over runs on every frame; an unchanged value here redraws nothing.
    const at = useDerivedValue(() => (IS_TV && t.value >= hand.value && t.value < period
        ? Math.max(hand.value, Math.floor(t.value / TV_STEP_MS) * TV_STEP_MS) : t.value));
    const pieces = useAnimatedProps(() => {
        const [d, len] = pieceAt(g, from.value, to.value, hand.value, period, at.value);
        return { strokeDasharray: [len, 99999], strokeDashoffset: -d, strokeOpacity: vis.value };
    });
    const cy = h / 2;
    return (
        <>
            <AnimatedPath d={piecesPath(g, true, pad)} animatedProps={pieces} fill="none" stroke="#fff" strokeWidth={1.5} strokeLinecap="round" />
            <AnimatedPath d={piecesPath(g, false, pad)} animatedProps={pieces} fill="none" stroke="#fff" strokeWidth={1.5} strokeLinecap="round" />
            {Array.from({ length: g.n }, (_, k) => (
                <Dot key={k} g={g} k={k} cx={pad + k * g.slot + g.slot / 2} cy={cy} u={u} from={from} to={to} hand={hand} />
            ))}
        </>
    );
}

function Dot({ g, k, cx, cy, u, from, to, hand }: {
    g: DotsGeom; k: number; cx: number; cy: number;
    u: SharedValue<number>; from: SharedValue<number>; to: SharedValue<number>; hand: SharedValue<number>;
}) {
    const props = useAnimatedProps(() => {
        const [y, ci] = hand.value === WRAP_MS ? halves(g, u.value - g.splitMs[k]) : [0, 0];
        return {
            d: dotPath(cx, cy, g.dot / 2, y, ci),
            opacity: dotLight(k === to.value, k === from.value, hand.value, u.value),
        };
    });
    return <AnimatedPath d={dotPath(cx, cy, g.dot / 2, 0, 0)} animatedProps={props} fill="#fff" />;
}

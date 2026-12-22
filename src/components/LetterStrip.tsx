import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
    runOnJS,
    runOnUI,
    scrollTo,
    SharedValue,
    useAnimatedReaction,
    useAnimatedRef,
    useAnimatedStyle,
    useDerivedValue,
    useScrollOffset,
    useSharedValue,
} from 'react-native-reanimated';
import { FlashListRef } from '@shopify/flash-list';
import { Gradient } from '@/components/ui';
import { useLessMotion } from '@/hooks/useLessMotion';
import { useTheme } from '@/hooks/useTheme';
import { haptic } from '@/native/HapticModule';
import {
    DISC, fingerAt, grabStrip, letGo, LetterIndex, LETTERS, letterView, stepStrip, stripAtRest, StripLayout,
    stripLayout, StripView, stripView,
} from '@/utils/letterStrip';

const WIDTH = 32;
const NO_LAYOUT: StripLayout = { height: 0, max: 0, starts: LETTERS.map(() => 0), has: LETTERS.map(() => false), end: 0 };

interface LetterProps {
    index: number;
    view: SharedValue<StripView>;
    /** No songs: a dot that turns into its letter as the wave reaches it. */
    empty: boolean;
    less: boolean;
    onPick: (index: number) => void;
}

const Letter = React.memo(function LetterComponent({ index, view, empty, less, onPick }: LetterProps) {
    const { colors } = useTheme();
    const place = useAnimatedStyle(() => {
        const l = letterView(index, view.value, less);
        return { opacity: l.opacity, transform: [{ translateX: l.x }, { translateY: l.y }, { scale: l.scale }] };
    });
    const name = useAnimatedStyle(() => ({ opacity: empty ? letterView(index, view.value, less).named : 1 }));
    const dot = useAnimatedStyle(() => ({ opacity: 1 - letterView(index, view.value, less).named }));
    return (
        <View
            style={styles.slot}
            accessible
            accessibilityRole="button"
            accessibilityLabel={LETTERS[index]}
            onAccessibilityTap={() => onPick(index)}
        >
            <Animated.View style={[styles.centre, place]}>
                <Animated.Text style={[styles.letter, { color: colors.textSecondary }, name]} maxFontSizeMultiplier={1.2}>
                    {LETTERS[index]}
                </Animated.Text>
                {empty && <Animated.View style={[styles.dot, { backgroundColor: colors.textTertiary }, dot]} />}
            </Animated.View>
        </View>
    );
});

/** One of the letters stacked in the marker; only the current one is visible. */
const MarkerLetter = React.memo(function MarkerLetterComponent({ index, shown, color }: { index: number; shown: SharedValue<number>; color: string }) {
    const style = useAnimatedStyle(() => ({ opacity: shown.value === index ? 1 : 0 }));
    return (
        <Animated.View style={[styles.stacked, style]}>
            <Text style={[styles.glyph, { color }]} allowFontScaling={false}>{LETTERS[index]}</Text>
        </Animated.View>
    );
});

interface LetterStripProps {
    /** The song list beside the strip. Mounted before it, with rows of one height. */
    list: () => FlashListRef<any> | null | undefined;
    index: LetterIndex;
    count: number;
    /** The list's content height, bottom padding included. */
    contentHeight: number;
    bottomPadding: number;
}

/**
 * The phone's A–Z strip. The marker follows the list; under a finger it pops out, nearby letters
 * bend round it and the list glides along. Runs on the UI thread, and only while something moves.
 */
export function LetterStrip({ list, index, count, contentHeight, bottomPadding }: LetterStripProps) {
    const { colors } = useTheme();
    const less = useLessMotion();
    const [height, setHeight] = useState(0);

    const scroller = useAnimatedRef<any>();
    // Before useScrollOffset's own effect, which needs the list attached.
    useLayoutEffect(() => { scroller(list() as any); }, [scroller, list]);
    const offset = useScrollOffset(scroller);

    const layout = useSharedValue(NO_LAYOUT);
    const state = useSharedValue(stripAtRest());
    const view = useSharedValue(stripView(stripAtRest(), 0));
    const loop = useSharedValue({ running: false, last: 0, sent: 0, seen: 0, stopped: false });
    const tick = useSharedValue(-1);
    const shown = useDerivedValue(() => view.value.shown);

    const wake = useCallback(() => {
        'worklet';
        const run = loop.value;
        if (run.running || run.stopped) { return; }
        run.running = true;
        run.last = 0;
        const frame = (now: number) => {
            const s = state.value;
            const measured = layout.value;
            if (run.stopped || measured.height <= 0) { run.running = false; return; }
            const dt = run.last > 0 ? Math.min(0.034, Math.max(0.001, (now - run.last) / 1000)) : 1 / 60;
            run.last = now;

            const leads = s.touch || s.held >= 0;
            if (!leads) {
                const speed = (offset.value - run.seen) / dt;
                s.vScroll += (speed - s.vScroll) * (1 - Math.exp(-dt / 0.03));
                s.scroll = offset.value;
            }
            run.seen = offset.value;

            const moving = stepStrip(s, dt, measured, less);
            if (leads && Math.abs(s.scroll - run.sent) > 0.25) {
                scrollTo(scroller, 0, s.scroll, false);
                run.sent = s.scroll;
            }
            view.value = stripView(s, measured.height);
            if (moving) { requestAnimationFrame(frame); } else { run.running = false; }
        };
        requestAnimationFrame(frame);
    }, [layout, less, loop, offset, scroller, state, view]);

    // The list moved: by a swipe, or because this strip moved it.
    useAnimatedReaction(() => offset.value, (now, before) => {
        if (now === before) { return; }
        const s = state.value;
        // Settled on a letter and the list has gone elsewhere, so the list leads again.
        if (!s.touch && s.held >= 0 && !loop.value.running && Math.abs(now - s.scroll) > 4) {
            s.held = -1;
            s.vScroll = 0;
        }
        wake();
    }, [wake]);

    useEffect(() => {
        const next = stripLayout(index, count, height, contentHeight, bottomPadding);
        const from = list()?.getAbsoluteLastScrollOffset() ?? 0;
        runOnUI(() => {
            const first = layout.value.height === 0;
            layout.value = next;
            if (first) { offset.value = from; loop.value.seen = from; }
            wake();
        })();
    }, [index, count, height, contentHeight, bottomPadding, list, layout, loop, offset, state, wake]);

    // A new order: the letter let go on is somewhere else now.
    useEffect(() => { runOnUI(() => { state.value.held = -1; wake(); })(); }, [index, state, wake]);

    useEffect(() => () => { runOnUI(() => { loop.value.stopped = true; })(); }, [loop]);

    const pick = useCallback((at: number) => {
        runOnUI(() => {
            state.value.scroll = loop.value.sent = offset.value;
            letGo(state.value, at, layout.value);
            wake();
        })();
    }, [layout, loop, offset, state, wake]);

    const drag = useMemo(() => {
        const feel = (y: number) => {
            'worklet';
            const letter = Math.round(fingerAt(y, layout.value.height));
            if (letter === tick.value) { return; }
            tick.value = letter;
            runOnJS(haptic)('segmentTick');
        };
        // Starts on touch down, so a tap counts and the pager never takes the drag.
        return Gesture.Pan()
            .minDistance(0)
            .hitSlop({ left: 8 })
            .onBegin((e) => {
                state.value.scroll = offset.value;
                // Always sent: the first one also stops a list still gliding from a swipe.
                loop.value.sent = -1;
                grabStrip(state.value, e.y, layout.value);
                tick.value = -1;
                feel(e.y);
                wake();
            })
            .onUpdate((e) => {
                state.value.finger = fingerAt(e.y, layout.value.height);
                feel(e.y);
                // With less motion nothing runs between moves.
                wake();
            })
            .onFinalize(() => {
                if (!state.value.touch) { return; }
                letGo(state.value, state.value.finger, layout.value);
                wake();
            });
    }, [layout, loop, offset, state, tick, wake]);

    const shade = useAnimatedStyle(() => ({ opacity: view.value.shade }));
    const marker = useAnimatedStyle(() => ({ transform: [{ translateX: view.value.x }, { translateY: view.value.y }] }));
    const disc = useAnimatedStyle(() => ({ transform: [{ scaleX: view.value.scaleX }, { scaleY: view.value.scaleY }] }));
    const glyph = useAnimatedStyle(() => ({ transform: [{ translateY: view.value.glyphY }, { scale: view.value.glyph }] }));

    return (
        <GestureDetector gesture={drag}>
            <View style={styles.strip} collapsable={false} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
                <Animated.View style={[styles.shade, shade]} pointerEvents="none">
                    <Gradient
                        colors={[`${colors.background}00`, colors.background]}
                        locations={[0, 0.62]}
                        horizontal
                        style={StyleSheet.absoluteFill}
                    />
                </Animated.View>
                {LETTERS.map((letter, i) => (
                    <Letter key={letter} index={i} view={view} empty={!index.has[i]} less={less} onPick={pick} />
                ))}
                {height > 0 && (
                    <Animated.View
                        style={[styles.marker, marker]}
                        pointerEvents="none"
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                    >
                        <Animated.View style={[styles.disc, { backgroundColor: colors.primary }, disc]} />
                        <Animated.View style={[styles.stacked, glyph]}>
                            {LETTERS.map((letter, i) => (
                                <MarkerLetter key={letter} index={i} shown={shown} color={colors.onPrimary} />
                            ))}
                        </Animated.View>
                    </Animated.View>
                )}
            </View>
        </GestureDetector>
    );
}

const styles = StyleSheet.create({
    strip: { width: WIDTH },
    shade: { position: 'absolute', top: 0, bottom: 0, right: 0, width: 150 },
    // The whole height, shared by the letters, so each is as tall a target as fits.
    slot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    centre: { alignItems: 'center', justifyContent: 'center' },
    letter: { fontSize: 12, lineHeight: 15, fontWeight: '600' },
    dot: { position: 'absolute', width: 3, height: 3, borderRadius: 2 },
    // Centred on the strip's top middle; the transform moves it from there.
    marker: { position: 'absolute', left: (WIDTH - DISC) / 2, top: -DISC / 2, width: DISC, height: DISC },
    disc: { width: DISC, height: DISC, borderRadius: DISC / 2 },
    stacked: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
    glyph: { fontSize: 30, lineHeight: 40, fontWeight: '700' },
});

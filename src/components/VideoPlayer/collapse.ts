import { useCallback } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { Easing, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

const ease = Easing.bezier(0.4, 0, 0.2, 1);
const NARROW_MS = 300;
const VANISH_MS = 180;

/**
 * ✕ on a player prompt (board, 2026-12-09): the prompt's body narrows into the ✕ (the card is
 * pinned on the right, so it shrinks towards it), then the ✕ shrinks away; `onDone` after.
 */
export function useCollapse(onDone?: () => void) {
    const measured = useSharedValue(0);
    const width = useSharedValue(0);
    const closing = useSharedValue(false);
    const shown = useSharedValue(1);

    const onLayout = useCallback((e: LayoutChangeEvent) => {
        if (!closing.value) { measured.value = e.nativeEvent.layout.width; }
    }, [closing, measured]);

    const collapse = useCallback(() => {
        if (!onDone || closing.value) { return; }
        const done = onDone;
        width.value = measured.value;
        closing.value = true;
        width.value = withTiming(0, { duration: NARROW_MS, easing: ease });
        shown.value = withDelay(NARROW_MS, withTiming(0, { duration: VANISH_MS, easing: ease }, ok => {
            if (ok) { runOnJS(done)(); }
        }));
    }, [onDone, closing, measured, width, shown]);

    // Its own width until ✕; then pinned and narrowed (the parent clips it).
    const bodyStyle = useAnimatedStyle(() => (closing.value
        ? { width: width.value, opacity: Math.min(1, width.value / 40) }
        : {}));
    const closeStyle = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ scale: 0.4 + 0.6 * shown.value }] }));
    return { onLayout, collapse, bodyStyle, closeStyle };
}

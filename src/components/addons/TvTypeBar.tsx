// TV Discover's Search and types over the picture (board "Glide TV polish", owner 2026-12-22).
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Feather from '@react-native-vector-icons/feather';
import { LINE, MOVE } from '@/components/LineTabs';
import { Touchable } from '@/components/ui';
import { useAskedLessMotion } from '@/hooks/useLessMotion';
import { useTheme } from '@/hooks/useTheme';
import { useTvFocusGroup } from '@/hooks/video-player/useTvRemote';
import type { typeChips } from '@/services/addons/discover';
import { metrics } from '@/theme/theme';

/** The rest before the type the remote is on is shown: passing over one doesn't load its page. */
const PICK_MS = 250;
const SEARCH = 'search';
const H = 40;
const PAD = 14;
const PILL_W = 52;

type ViewRef = React.ComponentRef<typeof View>;

/**
 * Plain words and one mark. On a type it is a short line, never a fill: a little longer while the remote is on it. Only on Search does it grow into a pill behind the icon. The type under
 * the line is shown after a short rest (or OK). Coming in lands on the type shown, so passing through changes nothing.
 */
export function TvTypeBar({ types, value, onPick, onSearch, onFocus }: {
    types: ReturnType<typeof typeChips>; value: string | null; onPick: (type: string | null) => void; onSearch: () => void; onFocus: () => void;
}) {
    const { colors } = useTheme();
    const less = useAskedLessMotion();
    // The type the line is under: ahead of `value` while the remote moves.
    const [at, setAt] = useState(value);
    // What the remote is on: a type's label, SEARCH, or nothing here.
    const [on, setOn] = useState<string | null>(null);
    // As another screen covers this page, Android gives Search the focus for a moment and its loss is never
    // reported: Search stayed a pill on return. Nothing here has the remote while the page isn't in front.
    const inFront = useIsFocused();
    if (!inFront && on !== null) { setOn(null); }
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => setAt(value), [value]);
    useEffect(() => () => clearTimeout(timer.current), []);

    const waiting = useRef<{ key: string | null } | null>(null);
    const bar = useRef<ViewRef>(null);
    // Each type keeps its own ref for good: Touchable's animated view forwards only the one it mounted with.
    const tabs = useRef(new Map<string | null, ViewRef | null>());
    const shown = useRef<ViewRef>(null);
    useLayoutEffect(() => { shown.current = tabs.current.get(value) ?? null; }, [value, types]);
    useTvFocusGroup(bar, shown, { enterFrom: ['up', 'left', 'right'], trap: [] }, `${value} ${types.length}`);

    // The mark: its middle, the line's width, and how far it is a pill. Transforms and opacity only, so a move lays nothing out.
    const [places, setPlaces] = useState<Record<string, { x: number; w: number }>>({});
    const place = (key: string, x: number, w: number) => setPlaces(p => (p[key]?.x === x && p[key].w === w ? p : { ...p, [key]: { x, w } }));
    const mid = useSharedValue(0);
    const wide = useSharedValue(0);
    const pill = useSharedValue(0);
    const drawn = useRef(false);
    const under = places[types.find(t => t.key === at)?.label ?? ''];
    const search = places[SEARCH];
    const onSearchNow = on === SEARCH;
    useEffect(() => {
        const to = onSearchNow ? search : under;
        if (!to) { return; }
        const go = (v: number) => (drawn.current && !less ? withTiming(v, MOVE) : v);
        mid.value = go(to.x + to.w / 2);
        wide.value = go(on === null || onSearchNow ? LINE.short : LINE.on);
        pill.value = go(onSearchNow ? 1 : 0);
        drawn.current = true;
    }, [on, onSearchNow, search, under, less, mid, wide, pill]);
    const lineStyle = useAnimatedStyle(() => ({
        opacity: wide.value > 0 && pill.value < 0.05 ? 1 : 0,
        transform: [{ translateX: mid.value - LINE.drawn / 2 }, { scaleX: wide.value / LINE.drawn }],
    }));
    const pillStyle = useAnimatedStyle(() => ({
        opacity: pill.value < 0.05 ? 0 : 1,
        transform: [
            { translateX: mid.value - PILL_W / 2 },
            { translateY: (1 - pill.value) * (H - LINE.h) / 2 },
            { scaleX: interpolate(pill.value, [0, 1], [wide.value / PILL_W, 1]) },
            { scaleY: interpolate(pill.value, [0, 1], [LINE.h / H, 1]) },
        ],
    }));
    const iconStyle = useAnimatedStyle(() => ({ opacity: 1 - pill.value }));
    const iconOnStyle = useAnimatedStyle(() => ({ opacity: pill.value }));

    const go = (to: string | null, wait: number) => {
        clearTimeout(timer.current);
        waiting.current = null;
        setAt(to);
        if (to === value) { return; }
        waiting.current = { key: to };
        timer.current = setTimeout(() => { waiting.current = null; onPick(to); }, wait);
    };
    // Focus and blur arrive in either order: a blur only clears its own.
    const left = (key: string) => () => setOn(o => (o === key ? null : o));
    // Left before it was chosen (a quick Down): the type shown stays, or its rows would go from under the remote.
    const leave = (key: string | null) => {
        if (waiting.current?.key !== key) { return; }
        clearTimeout(timer.current);
        waiting.current = null;
        setAt(value);
    };
    return (
        <View ref={bar} collapsable={false} style={styles.bar}>
            <Animated.View pointerEvents="none" style={[styles.line, { backgroundColor: colors.primary }, lineStyle]} />
            <Animated.View pointerEvents="none" style={[styles.pill, { backgroundColor: colors.primary }, pillStyle]} />
            <Touchable
                tvFocus="none" scaleTo={0.94} style={styles.tab} accessibilityLabel="Search films and shows" onPress={onSearch}
                onFocus={() => { if (!inFront) { return; } onFocus(); clearTimeout(timer.current); waiting.current = null; setAt(value); setOn(SEARCH); }} onBlur={left(SEARCH)}
                onLayout={e => place(SEARCH, e.nativeEvent.layout.x, e.nativeEvent.layout.width)}
            >
                <Animated.View style={iconStyle}><Feather name="search" size={20} color={colors.textSecondary} /></Animated.View>
                <Animated.View style={[styles.iconOn, iconOnStyle]}><Feather name="search" size={20} color={colors.onPrimary} /></Animated.View>
            </Touchable>
            {types.map(t => (
                <Touchable
                    key={t.label} ref={v => { tabs.current.set(t.key, v); }} tvFocus="none" scaleTo={0.94} style={styles.tab}
                    accessibilityLabel={t.label} accessibilityState={{ selected: t.key === value }}
                    onPress={() => go(t.key, 0)} onFocus={() => { if (!inFront) { return; } onFocus(); setOn(t.label); go(t.key, PICK_MS); }} onBlur={() => { left(t.label)(); leave(t.key); }}
                    onLayout={e => place(t.label, e.nativeEvent.layout.x, e.nativeEvent.layout.width)}
                >
                    <Text style={[styles.text, { color: t.key === at ? colors.text : colors.textSecondary }]} numberOfLines={1}>{t.label}</Text>
                </Touchable>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    bar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingLeft: metrics.gutter - PAD },
    tab: { height: H, paddingHorizontal: PAD, justifyContent: 'center' },
    // One weight for all: bold for the chosen one moved its neighbours.
    text: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
    line: { position: 'absolute', left: 0, top: 4 + H - LINE.h, width: LINE.drawn, height: LINE.h, borderRadius: 2 },
    pill: { position: 'absolute', left: 0, top: 4, width: PILL_W, height: H, borderRadius: H / 2 },
    iconOn: { position: 'absolute', left: PAD },
});

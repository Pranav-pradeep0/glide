// Names side by side with one short line under the chosen one (board "Glide TV polish", sections 6, 7 and 9,
// owner 2026-12-22): for tabs that change what is below. Things to press stay buttons and chips.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ScrollView, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import Animated, {
    Easing, interpolate, interpolateColor, SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { Touchable } from '@/components/ui';
import { useAskedLessMotion } from '@/hooks/useLessMotion';
import { useTheme } from '@/hooks/useTheme';
import { useTvFocusGroup, useTvRow } from '@/hooks/video-player/useTvRemote';
import { playerColors } from '@/theme/colors';
import { metrics, type } from '@/theme/theme';
import { IS_TV } from '@/utils/tv';

export const MOVE = { duration: 240, easing: Easing.bezier(0.2, 0, 0, 1) };
/** Always short, a little longer under the remote: as wide as the word looked heavy (owner, 2026-12-22). */
export const LINE = { h: 3, short: 18, on: 28, drawn: 28 };

type ViewRef = React.ComponentRef<typeof View>;
type Place = { x: number; w: number };

interface Props<K extends string | null> {
    /** `n`: a count after the name, quieter ("1080p 7"). */
    options: { key: K; label: string; n?: number }[];
    value: K;
    onChange: (key: K) => void;
    /** TV: the remote rests this many ms on a name before it is chosen, for tabs that load; the line goes at once. */
    rest?: number;
    /** Phone: the page under the finger (a Pager's), for the line to follow. */
    position?: SharedValue<number>;
    /**
     * TV, how the remote comes in. `row`: a scrolling line of its own on a page. `names`: the names of
     * the sections of a row, above its cards. `panel`: in a sheet or the player, where the native
     * rows and groups don't reach; the caller wraps it in a TVFocusGuideView.
     */
    place?: 'row' | 'names' | 'panel';
    onPlayer?: boolean;
    /** TV: the page starts on the first name. */
    preferFocus?: boolean;
    centred?: boolean;
    /** Before the names, scrolling with them. */
    lead?: React.ReactNode;
    /** From the screen's or panel's edge to the first name. */
    inset?: number;
    style?: StyleProp<ViewStyle>;
}

export function LineTabs<K extends string | null>({
    options, value, onChange, rest = 0, position, place = 'row', onPlayer, preferFocus, centred, lead, inset = metrics.gutter, style,
}: Props<K>) {
    const { colors: themed } = useTheme();
    const colors = onPlayer ? playerColors : themed;
    const less = useAskedLessMotion();
    const names = place === 'names';

    // TV: what the remote is on, and the name the line is under: ahead of `value` while it rests.
    const [on, setOn] = useState<{ key: K } | null>(null);
    const [ahead, setAhead] = useState<K>(value);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => setAhead(value), [value]);
    useEffect(() => () => clearTimeout(timer.current), []);
    const at = IS_TV && rest > 0 ? ahead : value;
    const resting = useRef<{ key: K } | null>(null);
    // The last one asked for: `value` can be a redraw behind when two moves come at once.
    const asked = useRef(value);
    useLayoutEffect(() => { asked.current = value; }, [value]);
    const choose = (key: K, wait: number) => {
        clearTimeout(timer.current);
        resting.current = wait > 0 ? { key } : null;
        setAhead(key);
        if (key === asked.current) { resting.current = null; return; }
        const ask = () => { resting.current = null; asked.current = key; onChange(key); };
        if (wait > 0) { timer.current = setTimeout(ask, wait); } else { ask(); }
    };

    // Left before it was chosen (a quick Down): stay on the page shown, as the remote is now on it.
    const leave = (key: K) => {
        if (resting.current?.key !== key) { return; }
        clearTimeout(timer.current);
        resting.current = null;
        setAhead(value);
    };

    const bar = useRef<ViewRef>(null);
    // Each name keeps its own ref for good: Touchable's animated view forwards only the one it mounted with.
    const tabs = useRef(new Map<K, ViewRef | null>());
    const chosen = useRef<ViewRef>(null);
    useLayoutEffect(() => { chosen.current = tabs.current.get(value) ?? null; }, [value, options]);
    const none = useRef<ViewRef>(null);
    useTvFocusGroup(names ? bar : none, chosen, { enterFrom: ['up', 'down', 'left', 'right'], trap: [] }, value);
    // The remote comes back to the name it left, which is the chosen one, and the row scrolls natively.
    useTvRow(place === 'row' ? bar : none, options.length);

    // Transforms only, so a move lays nothing out.
    const [places, setPlaces] = useState<Map<K, Place>>(() => new Map());
    const mid = useSharedValue(0);
    const wide = useSharedValue(0);
    const drawn = useRef(false);
    const under = places.get(at);
    const held = on !== null;
    useEffect(() => {
        if (!under) { return; }
        const go = (v: number) => (drawn.current && !less ? withTiming(v, MOVE) : v);
        // Following a finger, the reaction below moves it.
        if (!position || !drawn.current) { mid.value = go(under.x + under.w / 2); }
        wide.value = go(held ? LINE.on : LINE.short);
        drawn.current = true;
    }, [held, under, less, position, mid, wide]);
    const mids = useSharedValue<number[]>([]);
    const midsNow = useRef('');
    useEffect(() => {
        const all = options.map(o => places.get(o.key));
        const next = all.every(p => p) ? all.map(p => p!.x + p!.w / 2) : [];
        // Only when they moved: a new list would cut a slide short.
        if (next.join() !== midsNow.current) { midsNow.current = next.join(); mids.value = next; }
    }, [options, places, mids]);
    useAnimatedReaction(
        () => (position && mids.value.length > 1 ? { p: position.value, mids: mids.value } : null),
        (now, before) => {
            if (!now) { return; }
            const to = interpolate(now.p, now.mids.map((_, i) => i), now.mids, 'clamp');
            // A tab further off is jumped to, not swiped to: the line still slides there.
            const jumped = !!before && before.mids === now.mids && Math.abs(now.p - before.p) >= 1;
            mid.value = jumped && !less ? withTiming(to, MOVE) : to;
        },
        [position, less],
    );
    const lineStyle = useAnimatedStyle(() => ({
        opacity: wide.value > 0 ? 1 : 0,
        transform: [{ translateX: mid.value - LINE.drawn / 2 }, { scaleX: wide.value / LINE.drawn }],
    }));

    // The chosen name goes to the middle once it or a neighbour is out of sight. A TV `row` scrolls itself, natively.
    const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
    const seen = useRef(0);
    const scrolled = useRef(0);
    const placed = useRef(false);
    const beside = useRef<{ from?: Place; to?: Place }>({});
    useLayoutEffect(() => {
        const i = options.findIndex(o => o.key === at);
        beside.current = { from: places.get(options[i - 1]?.key), to: places.get(options[i + 1]?.key) };
    });
    useEffect(() => {
        if (!under || (IS_TV && place === 'row')) { return; }
        const { from = under, to = under } = beside.current;
        if (from.x >= scrolled.current && to.x + to.w <= scrolled.current + seen.current) { return; }
        scroller.current?.scrollTo({ x: Math.max(0, under.x + under.w / 2 - seen.current / 2), animated: placed.current && !less });
        placed.current = true;
    }, [under, less, place]);

    // One object for good, so a step along the names redraws only the two that change.
    const does = useRef<TabActions<K>>(null!);
    does.current = {
        ref: (key, v) => { tabs.current.set(key, v); },
        press: key => choose(key, 0),
        focus: key => { setOn({ key }); choose(key, rest); },
        // Focus and blur arrive in either order: a blur only clears its own.
        blur: key => { setOn(k => (k?.key === key ? null : k)); leave(key); },
        place: (key, x, w) => setPlaces(p => { const old = p.get(key); return old?.x === x && old.w === w ? p : new Map(p).set(key, { x, w }); }),
    };

    const row = (
        <>
            {lead}
            {options.map((o, i) => (
                <Tab
                    key={o.key ?? ''} id={o.key} label={o.label} n={o.n} index={i} chosen={o.key === at} selected={o.key === value}
                    names={names} onPlayer={onPlayer} preferFocus={preferFocus && i === 0} position={position} does={does}
                    colour={colors.text} quiet={colors.textSecondary}
                />
            ))}
            {/* After the names, so the first one keeps being the row's first view. */}
            <Animated.View pointerEvents="none" style={[styles.line, names ? styles.lineNames : styles.lineTab, { backgroundColor: colors.primary }, lineStyle]} />
        </>
    );
    return names
        ? <View ref={bar} collapsable={false} accessibilityRole="tablist" style={[styles.names, style]}>{row}</View>
        : (
            <View ref={bar} collapsable={false} accessibilityRole="tablist" style={[{ marginHorizontal: Math.min(0, inset - PAD) }, style]}>
                <ScrollView
                    ref={scroller} horizontal showsHorizontalScrollIndicator={false} scrollsChildToFocus={!IS_TV} nativeID="tv-own-scroll" keyboardShouldPersistTaps="handled"
                    onScroll={e => { scrolled.current = e.nativeEvent.contentOffset.x; }} scrollEventThrottle={32}
                    onLayout={e => { seen.current = e.nativeEvent.layout.width; }}
                    contentContainerStyle={[styles.row, centred && styles.centred, { paddingLeft: Math.max(0, lead ? inset : inset - PAD), paddingRight: Math.max(0, inset - PAD) }]}
                >
                    {row}
                </ScrollView>
            </View>
        );
}

/**
 * TV: the same line for names in a column: upright, at their left. `chosen`: the name it is beside.
 * Put `line` first in the column; each name reports its place and when the remote is on it. No
 * re-render on a move.
 */
export function useSideLine<K>(chosen: K) {
    const { colors } = useTheme();
    const less = useAskedLessMotion();
    const spots = useRef(new Map<K, number>());
    const at = useRef(chosen);
    const on = useRef<K | null>(null);
    const drawnAt = useRef<number | undefined>(undefined);
    const mid = useSharedValue(0);
    const tall = useSharedValue(0);
    const move = useCallback(() => {
        const to = spots.current.get(at.current);
        if (to === undefined) { return; }
        const go = (v: number, slide: boolean) => (slide && !less ? withTiming(v, MOVE) : v);
        const slide = drawnAt.current !== undefined;
        mid.value = go(to, slide);
        tall.value = go(on.current === null ? LINE.short : LINE.on, slide);
        drawnAt.current = to;
    }, [less, mid, tall]);
    useEffect(() => { at.current = chosen; move(); }, [chosen, move]);
    const place = useCallback((key: K, y: number, h: number) => {
        spots.current.set(key, y + h / 2);
        if (key === at.current) { move(); }
    }, [move]);
    // Focus and blur arrive in either order: a blur only clears its own.
    const held = useCallback((key: K, yes: boolean) => {
        if (yes) { on.current = key; } else if (on.current === key) { on.current = null; }
        move();
    }, [move]);
    const style = useAnimatedStyle(() => ({
        opacity: tall.value > 0 ? 1 : 0,
        transform: [{ translateY: mid.value - LINE.drawn / 2 }, { scaleY: tall.value / LINE.drawn }],
    }));
    const line = <Animated.View pointerEvents="none" style={[styles.side, { backgroundColor: colors.primary }, style]} />;
    return { line, place, held };
}

type TabActions<K> = {
    ref: (key: K, view: ViewRef | null) => void;
    press: (key: K) => void;
    focus: (key: K) => void;
    blur: (key: K) => void;
    place: (key: K, x: number, w: number) => void;
};

function TabBase<K extends string | null>({ id, label, n, index, chosen, selected, names, onPlayer, preferFocus, position, does, colour, quiet }: {
    id: K; label: string; n?: number; index: number; chosen: boolean; selected: boolean; names: boolean; onPlayer?: boolean; preferFocus?: boolean;
    position?: SharedValue<number>; does: React.RefObject<TabActions<K>>; colour: string; quiet: string;
}) {
    return (
        <Touchable
            ref={v => { does.current.ref(id, v); }} tvFocus="none" scaleTo={1} onPlayer={onPlayer}
            preferFocus={preferFocus} style={!names && styles.tab}
            accessibilityRole="tab" accessibilityLabel={n === undefined ? label : `${label}, ${n}`} accessibilityState={{ selected }}
            onPress={() => does.current.press(id)}
            onFocus={IS_TV ? () => does.current.focus(id) : undefined}
            onBlur={IS_TV ? () => does.current.blur(id) : undefined}
            onLayout={e => does.current.place(id, e.nativeEvent.layout.x, e.nativeEvent.layout.width)}
        >
            <Name
                style={names ? type.section : styles.text} label={label} n={n} index={index} position={position} chosen={chosen}
                colour={colour} quiet={quiet}
            />
        </Touchable>
    );
}
const Tab = React.memo(TabBase) as typeof TabBase;

/** One weight for all: bold for the chosen one would move its neighbours. */
function Name({ label, n, index, position, chosen, colour, quiet, style }: {
    label: string; n?: number; index: number; position?: SharedValue<number>; chosen: boolean; colour: string; quiet: string; style: object;
}) {
    const swiped = useAnimatedStyle(() => (position
        ? { color: interpolateColor(Math.max(0, 1 - Math.abs(position.value - index)), [0, 1], [quiet, colour]) }
        : {}), [position, index, quiet, colour]);
    const count = n !== undefined && <Text style={[styles.count, { color: quiet }]}>{` ${n}`}</Text>;
    return position
        ? <Animated.Text style={[style, swiped]} numberOfLines={1}>{label}{count}</Animated.Text>
        : <Text style={[style, { color: chosen ? colour : quiet }]} numberOfLines={1}>{label}{count}</Text>;
}

const H = IS_TV ? 40 : 48;
const PAD = IS_TV ? 15 : 12;
const NAMES_FOOT = 6;

const styles = StyleSheet.create({
    // Left to right whatever the language: the line is placed from the left.
    row: { alignItems: 'center', direction: 'ltr' },
    centred: { flexGrow: 1, justifyContent: 'center' },
    tab: { height: H, paddingHorizontal: PAD, justifyContent: 'center' },
    text: IS_TV ? { fontSize: 18, lineHeight: 24, fontWeight: '600' } : { fontSize: 16, lineHeight: 22, fontWeight: '600' },
    count: { fontWeight: '400' },
    line: { position: 'absolute', left: 0, width: LINE.drawn, height: LINE.h, borderRadius: 2 },
    side: { position: 'absolute', left: 0, top: 0, width: LINE.h, height: LINE.drawn, borderRadius: 2 },
    lineTab: { bottom: IS_TV ? 0 : 3 },
    // The line sits under the names, and the focused card below grows up towards it.
    names: { flexDirection: 'row', direction: 'ltr', gap: 32, marginHorizontal: metrics.gutter, paddingBottom: 4 + LINE.h + NAMES_FOOT, zIndex: 1 },
    lineNames: { bottom: NAMES_FOOT },
});

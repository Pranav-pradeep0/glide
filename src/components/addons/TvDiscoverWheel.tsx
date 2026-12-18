// TV Discover, wheel layout (docs/ux-overhaul.md 12.9 part 3, board tv-discover-wheel-level): the
// selected title's backdrop fills the screen and its poster cards sit on a wheel at the lower left.
// Left / Right turns the wheel one card, Up / Down changes row.
//
// Remote: the D-pad only reaches JS in the player (useTvRemote), so focus does the work. One focusable
// view (the selected card, always at the same place, no frame) holds focus; four invisible targets sit
// against its edges. A press moves focus onto one of them, which turns the wheel and sends focus
// straight back. OK on the card opens the title.
//
// Smooth (12.10): the turn is one shared value read by ~9 cards' animated styles on the UI thread; a
// press re-renders this component once, and only cards that enter or leave the window mount.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View, type DimensionValue } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { Touchable } from '@/components/ui';
import { TvSelectedTop, selectedOf, type TvSelected } from '@/components/addons/DiscoverHero';
import { useLessMotion } from '@/hooks/useLessMotion';
import { imageSource } from '@/services/addons/http';
import { rowId } from '@/services/addons/discover';
import type { MetaPreview, Row } from '@/services/addons/types';
import { CARD, CENTRE, wheelCard } from '@/components/addons/wheelGeometry';
import { tvFocus } from '@/hooks/video-player/useTvRemote';
import { useIsFocused } from '@react-navigation/native';

/** Cards drawn each side of the selected one. */
const REACH = 4;
const TURN = { duration: 600, easing: Easing.bezier(0.45, 0, 0.2, 1) };

const WheelCard = React.memo(function WheelCard({ item, index, pos }: { item: MetaPreview; index: number; pos: SharedValue<number> }) {
    const place = useAnimatedStyle(() => {
        const c = wheelCard(index - pos.value);
        return { zIndex: c.z, transform: [{ translateX: c.x }, { translateY: c.y }, { scale: c.scale }] };
    }, [index]);
    const dim = useAnimatedStyle(() => ({ opacity: wheelCard(index - pos.value).dim }), [index]);
    const edge = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - Math.abs(index - pos.value)) }), [index]);
    return (
        <Animated.View style={[styles.card, place]}>
            {/* The wrapper clips the poster to the tile's corners; the decode stays small. */}
            <View style={styles.clip}>
                {!!item.poster && <Image source={imageSource(item.poster)} resizeMethod="resize" resizeMode="cover" fadeDuration={0} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
                <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dim, dim]} />
            </View>
            <Animated.View pointerEvents="none" style={[styles.edge, edge]} />
        </Animated.View>
    );
});

const Top = React.memo(TvSelectedTop);

export function TvDiscoverWheel({ rows, type, itemsOf, nameOf, onOpen, onEnd, chips }: {
    rows: Row[];
    /** The type chip: a change restarts the wheel (not the first row, which a late empty answer can drop). */
    type: string | null;
    /** Search and the type chips, as the other views have; Up from the first row reaches them. */
    chips?: React.ReactNode;
    /** A row's loaded titles (empty while loading or failed). */
    itemsOf: (row: Row) => MetaPreview[];
    nameOf: (row: Row) => string;
    onOpen: (item: MetaPreview) => void;
    /** The wheel is near the end of a row: more of it. */
    onEnd: (row: Row) => void;
}) {
    const lessMotion = useLessMotion();
    const pos = useSharedValue(0);
    const [nav, setNav] = useState({ row: 0, col: 0 });
    const cols = useRef(new Map<string, number>());
    const navRef = useRef(nav);
    navRef.current = nav;
    const row = rows[Math.min(nav.row, rows.length - 1)];
    const items = itemsOf(row);
    const itemsRef = useRef(items);
    itemsRef.current = items;
    const rowsRef = useRef(rows);
    rowsRef.current = rows;

    const turn = useCallback((dRow: number, dCol: number) => {
        const { row: r, col: c } = navRef.current;
        const list = rowsRef.current;
        if (dRow) {
            const next = r + dRow;
            if (next < 0 || next >= list.length) { return; }
            cols.current.set(rowId(list[r]), c);
            const col = cols.current.get(rowId(list[next])) ?? 0;
            cancelAnimation(pos);
            pos.value = col;
            setNav({ row: next, col });
        } else {
            const col = c + dCol;
            if (col < 0 || col >= itemsRef.current.length) { return; }
            pos.value = lessMotion ? col : withTiming(col, TURN);
            setNav({ row: r, col });
        }
    }, [pos, lessMotion]);

    // A type chip changed the rows: start the new first row from its first title.
    useEffect(() => { cancelAnimation(pos); pos.value = 0; setNav({ row: 0, col: 0 }); }, [type, pos]);

    const here = useRef<React.ComponentRef<typeof View>>(null);
    // A target took focus: turn, and give focus back to the card.
    const push = (dRow: number, dCol: number) => () => { turn(dRow, dCol); tvFocus(here); };
    // Focus the card when the wheel appears on the visible screen. Picking Wheel on the first-time
    // card unmounts the rows, so the card's scope hands focus back to a button that is gone and
    // nothing would hold focus; `preferFocus` alone fired while that card still trapped focus.
    const shown = useIsFocused();
    useEffect(() => { if (shown) { tvFocus(here); } }, [shown]);

    // The still-top rules (700 ms rest, prefetch, fade out the old one) live in TvSelectedTop.
    const setTop = useRef<(s: TvSelected) => void>(() => {});
    const bind = useCallback((set: (s: TvSelected) => void) => { setTop.current = set; }, []);
    const item = items[nav.col];
    useEffect(() => { if (item) { setTop.current(selectedOf(item)); } }, [item]);
    useEffect(() => { if (nav.col >= items.length - 6) { onEnd(row); } }, [nav.col, items.length, row, onEnd]);

    const cards = useMemo(() => {
        const out: React.ReactNode[] = [];
        for (let i = Math.max(0, nav.col - REACH); i <= Math.min(items.length - 1, nav.col + REACH); i++) {
            out.push(<WheelCard key={`${rowId(row)}/${items[i].type}/${items[i].id}`} item={items[i]} index={i} pos={pos} />);
        }
        return out;
    }, [items, nav.col, row, pos]);

    const names = [rows[nav.row - 1], row, rows[nav.row + 1]];
    const at = wheelCard(0);
    return (
        <View style={StyleSheet.absoluteFill}>
            <Top bind={bind} wheel />
            {!!chips && <View style={styles.chips}>{chips}</View>}
            {/* One static soft shadow under the selected card's place (a boxShadow, drawn once). */}
            <View pointerEvents="none" style={[styles.shadow, { left: at.x, top: at.y, zIndex: 95 }]} />
            {cards}
            <View pointerEvents="none" style={styles.names}>
                {names.map((r, k) => (
                    <Text key={r ? rowId(r) : `none${k}`} numberOfLines={1} style={k === 1 ? styles.nameNow : styles.nameNear}>{r ? nameOf(r) : ' '}</Text>
                ))}
            </View>
            {/* Focus: the card (OK opens it), and a target on each side that turns the wheel. Not
                accessible={false}: on Android that makes a view unfocusable, so the targets never took focus. */}
            <Touchable ref={here} preferFocus tvFocus="none" scaleTo={1} onPress={() => item && onOpen(item)} accessibilityLabel={item?.name} style={[styles.focus, { left: at.x, top: at.y }]} />
            <Touchable tvFocus="none" scaleTo={1} onFocus={push(0, -1)} importantForAccessibility="no" style={[styles.target, { left: at.x - 24, top: at.y + CARD.h / 2 - 12, width: 24, height: 24 }]} />
            <Touchable tvFocus="none" scaleTo={1} onFocus={push(0, 1)} importantForAccessibility="no" style={[styles.target, { left: at.x + CARD.w, top: at.y + CARD.h / 2 - 12, width: 24, height: 24 }]} />
            {/* First row: no target above, so Up goes on to the chips. */}
            {nav.row > 0 && <Touchable tvFocus="none" scaleTo={1} onFocus={push(-1, 0)} importantForAccessibility="no" style={[styles.target, { left: at.x, top: at.y - 24, width: CARD.w, height: 24 }]} />}
            <Touchable tvFocus="none" scaleTo={1} onFocus={push(1, 0)} importantForAccessibility="no" style={[styles.target, { left: at.x, top: at.y + CARD.h, width: CARD.w, height: 24 }]} />
        </View>
    );
}

const R = 12;
const styles = StyleSheet.create({
    card: { position: 'absolute', left: 0, top: 0, width: CARD.w, height: CARD.h },
    clip: { flex: 1, borderRadius: R, overflow: 'hidden', backgroundColor: '#2a2a2e' },
    dim: { backgroundColor: '#000' },
    edge: { ...StyleSheet.absoluteFill, borderRadius: R, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
    shadow: {
        position: 'absolute', width: CARD.w, height: CARD.h, borderRadius: R, transform: [{ scale: 1.07 }],
        boxShadow: '0 26 44 rgba(0,0,0,0.7), 0 6 14 rgba(0,0,0,0.5)',
    },
    focus: { position: 'absolute', width: CARD.w, height: CARD.h, zIndex: 200 },
    target: { position: 'absolute', zIndex: 200 },
    chips: { position: 'absolute', left: 0, right: 0, top: 0, zIndex: 200 },
    // Board: row names at (104, 352) = (24, 352) here.
    names: { position: 'absolute', left: 24, top: 352, gap: 6, width: 220, zIndex: 150 } as { position: 'absolute'; left: number; top: number; gap: number; width: DimensionValue; zIndex: number },
    nameNow: { fontSize: 24, lineHeight: 28, fontWeight: '700', color: '#fff', textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 10 },
    nameNear: { fontSize: 16, lineHeight: 20, fontWeight: '600', color: 'rgba(255,255,255,0.35)', textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 10 },
});

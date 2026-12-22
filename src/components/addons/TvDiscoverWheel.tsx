// TV Discover, wheel layout (docs/ux-overhaul.md 12.9 part 3, board tv-discover-wheel-level): the
// selected title's backdrop fills the screen and its poster cards sit on a wheel at the lower left.
// Left / Right turns the wheel one card, Up / Down changes row. Continue watching and Saved for later
// are its first rows (owner, 2026-12-22).
//
// Remote: the D-pad only reaches JS in the player (useTvRemote), so focus does the work. One focusable
// view (the selected card, always at the same place, no frame) holds focus; four invisible targets sit
// against its edges. A press moves focus onto one of them, which turns the wheel and sends focus
// straight back. OK on the card opens the title.
//
// Smooth (12.10): the turn is one shared value read by up to 7 cards' animated styles on the UI thread; a
// press re-renders this component once, and only cards that enter or leave the window mount.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { Touchable } from '@/components/ui';
import { TvSelectedTop, type TvSelected } from '@/components/addons/DiscoverHero';
import { useAskedLessMotion } from '@/hooks/useLessMotion';
import { imageSource } from '@/services/addons/http';
import type { ContinueItem } from '@/components/ContinueRow';
import type { MetaPreview, Row } from '@/services/addons/types';
import { ARRIVING, BAR_TOP, CARD, NAMES, SWING, wheelCard, wheelName } from '@/components/addons/wheelGeometry';
import { tvFocus } from '@/hooks/video-player/useTvRemote';
import { useIsFocused } from '@react-navigation/native';

export type WheelRow = {
    id: string;
    name: string;
    /** Its loaded titles (empty while loading or failed). */
    items: MetaPreview[];
    /** An addon's row. */
    row?: Row;
    /** Continue watching or Saved for later: the card of each title. */
    cards?: ContinueItem[];
};
const keyOf = (i?: MetaPreview) => i && `${i.type}/${i.id}`;

/**
 * Cards drawn before and after the selected one: those that can be seen, and one more for a held key. Each
 * costs about 0.6 ms a frame per animated style on a low-memory TV, more than all the drawing.
 */
const BEFORE = 2;
const AFTER = 4;
// A spring that never overshoots (damping 2√stiffness): about 0.4 s for a press. A new step carries on at the
// speed the wheel already has, so a held key turns it evenly; a timed curve started slowly again on each one.
const TURN = { stiffness: 200, damping: 28.3, mass: 1, overshootClamping: true };
/** The remote rests this long before the next rows' pictures load: the turn (TURN) is over by then. */
const AHEAD_MS = 400;
const pictureOf = (item: MetaPreview) => item.poster ?? item.background;

/** A card's picture, small in memory. RowsAhead's must be asked for exactly alike (address, size, method) for a card to find it decoded. */
const CardPicture = React.memo(function CardPicture({ uri }: { uri: string }) {
    return <Image source={imageSource(uri)} resizeMethod="resize" resizeMode="cover" fadeDuration={0} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />;
});

/**
 * The pictures the row above and the row below open with, decoded and held, never drawn (opacity 0). A row's cards
 * mount only on the press, so their pictures were asked for only then: grey tiles until they were read and decoded.
 * `Image.prefetch` wouldn't do: it fills the disk only. At most 10 small pictures; a held key loads none.
 */
const RowsAhead = React.memo(function RowsAhead({ rows, rowAt, col, arriveAt }: { rows: WheelRow[]; rowAt: number; /** Only to wait again when it changes. */ col: number; arriveAt: (row: WheelRow) => number }) {
    const [pictures, setPictures] = useState<string[]>([]);
    useEffect(() => {
        const t = setTimeout(() => {
            const next = [rows[rowAt + 1], rows[rowAt - 1]].flatMap(r => {
                if (!r) { return []; }
                const at = arriveAt(r);
                return r.items.slice(Math.max(0, at - ARRIVING.before), at + ARRIVING.after + 1).map(pictureOf);
            });
            setPictures([...new Set(next.filter(u => !!u) as string[])]);
        }, AHEAD_MS);
        return () => clearTimeout(t);
    }, [rows, rowAt, col, arriveAt]);
    return (
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={[styles.card, styles.unseen]}>
            {pictures.map(u => <CardPicture key={u} uri={u} />)}
        </View>
    );
});

const WheelCard = React.memo(function WheelCard({ item, index, progress, pos }: { item: MetaPreview; index: number; /** Continue watching: how far in, 0 to 1. */ progress?: number; pos: SharedValue<number> }) {
    const place = useAnimatedStyle(() => {
        const c = wheelCard(index - pos.value);
        return { zIndex: c.z, transform: [{ translateX: c.x }, { translateY: c.y }, { scale: c.scale }] };
    }, [index]);
    const dim = useAnimatedStyle(() => ({ opacity: wheelCard(index - pos.value).dim }), [index]);
    const picture = pictureOf(item);
    return (
        <Animated.View style={[styles.card, place]}>
            {/* The wrapper clips the poster to the tile's corners; the decode stays small. */}
            <View style={styles.clip}>
                {!!picture && <CardPicture uri={picture} />}
                {progress !== undefined && <View style={styles.track}><View style={[styles.done, { width: `${Math.min(1, progress) * 100}%` }]} /></View>}
                {/* Under the shade, so it goes as the card darkens. */}
                <View pointerEvents="none" style={styles.edge} />
                <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dim, dim]} />
            </View>
        </Animated.View>
    );
});

const Name = React.memo(function Name({ name, index, pos }: { name: string; index: number; pos: SharedValue<number> }) {
    const place = useAnimatedStyle(() => {
        const n = wheelName(index - pos.value);
        return { opacity: n.opacity, transform: [{ translateX: n.x }, { translateY: n.y }, { scale: n.scale }] };
    }, [index]);
    return <Animated.Text numberOfLines={1} style={[styles.name, place]}>{name}</Animated.Text>;
});

const Top = React.memo(TvSelectedTop);

export function TvDiscoverWheel({ rows, type, bind, onSelect, onOpen, onMore, onEnd, chips }: {
    /** At least one. */
    rows: WheelRow[];
    /** The type chip: a change restarts the wheel (not the first row, which a late empty answer can drop). */
    type: string | null;
    /** Search and the type chips, as the other views have; Up from the first row reaches them. */
    chips?: React.ReactNode;
    /** Hands over the words and picture's setter (TvSelectedTop). */
    bind: (set: (s: TvSelected) => void) => void;
    /** The title in front changed: the words follow, once a held key rests. */
    onSelect: (row: WheelRow, at: number) => void;
    onOpen: (row: WheelRow, at: number) => void;
    /** Hold OK on a Continue watching or Saved for later card. */
    onMore: (card: ContinueItem) => void;
    /** The wheel is near the end of a row: more of it. */
    onEnd: (row: Row) => void;
}) {
    // Also on a low-memory TV: only a few cards slide, and without it the wheel jumped from card to card.
    const lessMotion = useAskedLessMotion();
    const pos = useSharedValue(0);
    // Where the remote is, by row and title as well as by number: the rows change under it (a film just
    // watched moves to the front, Continue watching appears, a removed card goes). No id: not moved yet.
    const [nav, setNav] = useState<{ id?: string; row: number; col: number; key?: string }>({ row: 0, col: 0 });
    const cols = useRef(new Map<string, number>());
    const found = nav.id === undefined ? 0 : rows.findIndex(r => r.id === nav.id);
    const rowAt = found >= 0 ? found : Math.min(nav.row, rows.length - 1);
    const row = rows[rowAt];
    const { items } = row;
    const col = useMemo(() => {
        if (found < 0) { return 0; }
        if (!nav.key || keyOf(items[nav.col]) === nav.key) { return nav.col; }
        const moved = items.findIndex(i => keyOf(i) === nav.key);
        return moved >= 0 ? moved : Math.max(0, Math.min(nav.col, items.length - 1));
    }, [found, items, nav]);
    const now = useRef({ rows, rowAt, col });
    now.current = { rows, rowAt, col };
    // The wheel stands at its card; only a turn (below) moves there over time.
    const heading = useRef(0);
    useEffect(() => {
        if (heading.current !== col) { heading.current = col; cancelAnimation(pos); pos.value = col; }
    }, [col, pos]);

    // Up / Down: with the new row's cards in place, they turn in from the way the remote went, and the
    // names move a step along the bow. Rows that changed by themselves: the names are just there.
    const rowPos = useSharedValue(0);
    const swing = useRef(0);
    useLayoutEffect(() => {
        const from = swing.current;
        swing.current = 0;
        if (!from || lessMotion) { cancelAnimation(rowPos); rowPos.value = rowAt; } else { rowPos.value = withSpring(rowAt, TURN); }
        if (!from) { return; }
        cancelAnimation(pos);
        pos.value = lessMotion ? heading.current : heading.current - from * SWING;
        if (!lessMotion) { pos.value = withSpring(heading.current, TURN); }
    }, [row.id, rowAt, pos, rowPos, lessMotion]);

    const go = useCallback((r: number, c: number) => {
        const to = now.current.rows[r];
        setNav({ id: to.id, row: r, col: c, key: keyOf(to.items[c]) });
    }, []);
    /** The card a row opens at: where the remote left it. */
    const arriveAt = useCallback((r: WheelRow) => Math.max(0, Math.min(cols.current.get(r.id) ?? 0, r.items.length - 1)), []);
    const turn = useCallback((dRow: number, dCol: number) => {
        const { rows: list, rowAt: r, col: c } = now.current;
        if (dRow) {
            const next = list[r + dRow];
            if (!next) { return; }
            cols.current.set(list[r].id, c);
            const to = arriveAt(next);
            heading.current = to;
            swing.current = dRow;
            go(r + dRow, to);
        } else {
            const to = c + dCol;
            if (to < 0 || to >= list[r].items.length) { return; }
            heading.current = to;
            pos.value = lessMotion ? to : withSpring(to, TURN);
            go(r, to);
        }
    }, [pos, lessMotion, go, arriveAt]);

    // A type chip changed the rows: start the new first row from its first title.
    useEffect(() => { setNav({ row: 0, col: 0 }); }, [type]);

    const here = useRef<React.ComponentRef<typeof View>>(null);
    // A target took focus: turn, and give focus back to the card.
    const push = (dRow: number, dCol: number) => () => { turn(dRow, dCol); tvFocus(here); };
    // Focus the card when the wheel appears on the visible screen. Picking Wheel on the first-time
    // card unmounts the rows, so the card's scope hands focus back to a button that is gone and
    // nothing would hold focus; `preferFocus` alone fired while that card still trapped focus.
    const shown = useIsFocused();
    useEffect(() => { if (shown) { tvFocus(here); } }, [shown]);

    // The still-top rules (700 ms rest, prefetch, fade out the old one) live in TvSelectedTop.
    const item = items[col];
    useEffect(() => { if (item) { onSelect(row, col); } }, [item, row, col, onSelect]);
    const source = row.row;
    useEffect(() => { if (source && col >= items.length - 6) { onEnd(source); } }, [col, items.length, source, onEnd]);

    const watching = row.cards;
    const cards = useMemo(() => {
        const out: React.ReactNode[] = [];
        for (let i = Math.max(0, col - BEFORE); i <= Math.min(items.length - 1, col + AFTER); i++) {
            const c = watching?.[i];
            out.push(<WheelCard key={`${row.id}/${keyOf(items[i])}`} item={items[i]} index={i} progress={c && !c.saved ? c.progress : undefined} pos={pos} />);
        }
        return out;
    }, [items, col, row.id, watching, pos]);

    const firstName = Math.max(0, rowAt - NAMES.above - 1);
    const names = rows.slice(firstName, rowAt + NAMES.below + 2);
    const card = watching?.[col];
    const at = wheelCard(0);
    return (
        <View style={StyleSheet.absoluteFill}>
            <Top bind={bind} wheel />
            {!!chips && <View style={styles.chips}>{chips}</View>}
            {/* One static soft shadow under the selected card's place (a boxShadow, drawn once). */}
            <View pointerEvents="none" style={[styles.shadow, { left: at.x, top: at.y, zIndex: 95 }]} />
            {/* Gone while another page covers this one: a film gets the memory, and clears the picture cache anyway. */}
            {shown && <RowsAhead rows={rows} rowAt={rowAt} col={col} arriveAt={arriveAt} />}
            {cards}
            <View pointerEvents="none" style={styles.names}>
                {names.map((r, k) => <Name key={r.id} name={r.name} index={firstName + k} pos={rowPos} />)}
            </View>
            {/* Focus: the card (OK opens it), and a target on each side that turns the wheel. Not
                accessible={false}: on Android that makes a view unfocusable, so the targets never took focus. */}
            <Touchable ref={here} preferFocus tvFocus="none" scaleTo={1} onPress={() => { if (item) { go(rowAt, col); onOpen(row, col); } }} onLongPress={card ? () => onMore(card) : undefined} accessibilityLabel={card?.line ? `${item.name}, ${card.line}` : item?.name} style={[styles.focus, { left: at.x, top: at.y }]} />
            <Touchable tvFocus="none" scaleTo={1} onFocus={push(0, -1)} importantForAccessibility="no" style={[styles.target, { left: at.x - 24, top: at.y + CARD.h / 2 - 12, width: 24, height: 24 }]} />
            <Touchable tvFocus="none" scaleTo={1} onFocus={push(0, 1)} importantForAccessibility="no" style={[styles.target, { left: at.x + CARD.w, top: at.y + CARD.h / 2 - 12, width: 24, height: 24 }]} />
            {/* First row: no target above, so Up goes on to the chips. */}
            {rowAt > 0 && <Touchable tvFocus="none" scaleTo={1} onFocus={push(-1, 0)} importantForAccessibility="no" style={[styles.target, { left: at.x, top: at.y - 24, width: CARD.w, height: 24 }]} />}
            <Touchable tvFocus="none" scaleTo={1} onFocus={push(1, 0)} importantForAccessibility="no" style={[styles.target, { left: at.x, top: at.y + CARD.h, width: CARD.w, height: 24 }]} />
        </View>
    );
}

const R = 12;
const styles = StyleSheet.create({
    card: { position: 'absolute', left: 0, top: 0, width: CARD.w, height: CARD.h },
    unseen: { opacity: 0 },
    clip: { flex: 1, borderRadius: R, overflow: 'hidden', backgroundColor: '#2a2a2e' },
    dim: { backgroundColor: '#000' },
    edge: { ...StyleSheet.absoluteFill, borderRadius: R, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
    shadow: {
        position: 'absolute', width: CARD.w, height: CARD.h, borderRadius: R, transform: [{ scale: 1.07 }],
        boxShadow: '0 26 44 rgba(0,0,0,0.7), 0 6 14 rgba(0,0,0,0.5)',
    },
    focus: { position: 'absolute', width: CARD.w, height: CARD.h, zIndex: 200 },
    target: { position: 'absolute', zIndex: 200 },
    // The bar's own 4 above its tabs.
    chips: { position: 'absolute', left: 0, right: 0, top: BAR_TOP - 4, zIndex: 200 },
    track: { position: 'absolute', left: 10, right: 10, bottom: 10, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
    done: { height: 4, backgroundColor: '#fff' },
    // Each name sits on this line, level with the card's middle, and is moved from it.
    names: { position: 'absolute', left: NAMES.left, top: wheelCard(0).y + CARD.h / 2 - 13, width: NAMES.width, height: 26, zIndex: 150 },
    name: {
        position: 'absolute', left: 0, top: 0, maxWidth: NAMES.width - 9, transformOrigin: 'left center',
        fontSize: 20, lineHeight: 26, fontWeight: '700', color: '#fff', textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 10,
    },
});

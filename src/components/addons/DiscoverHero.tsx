// Phone Discover's top (board page 3 phone-discover): a large featured title over its picture with
// Play and Details and page dots, "Discover" and the search button over it (the type chips sit under it:
// over the picture they covered faces, owner 2026-12-09); then
// Continue watching as wide cards, each with a small Resume pill.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import Feather from '@react-native-vector-icons/feather';
import Animated, { Easing, interpolate, interpolateColor, runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { AppState, DeviceEventEmitter, FlatList, Image, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Polygon } from 'react-native-svg';
import { Button, Gradient, IconButton, Touchable } from '@/components/ui';
import { joinMeta } from '@/components/VideoRow';
import { useTheme } from '@/hooks/useTheme';
import { imageSource } from '@/services/addons/http';
import { typeLabel } from '@/services/addons/parse';
import type { MetaPreview } from '@/services/addons/types';
import { metrics, type } from '@/theme/theme';
import { runtimeOf } from '@/components/addons/TvSeries';
import { Bones } from '@/components/Skeleton';
import { CountdownDots, dotsHeight } from '@/components/addons/CountdownDots';

/**
 * "Discover" and the search circle over the picture. A tap stretches the circle sideways into the
 * search screen's field, then that screen fades in over it; back on Discover it shrinks again
 * (board "Phone Discover: Search animation", option 1, owner 2026-12-09).
 */
function ExpandingSearch({ top, width, onSearch }: { top: number; width: number; onSearch: () => void }) {
    const { colors } = useTheme();
    const open = useSharedValue(0);
    // Back from search: shrink to the circle again.
    useFocusEffect(useCallback(() => { open.value = withTiming(0, SHRINK); }, [open]));
    // The search screen's field: 8 dp in, after its 48 dp Back and a 4 dp gap.
    const field = width - 8 - 48 - 4 - 8;
    const box = useAnimatedStyle(() => ({
        width: interpolate(open.value, [0, 1], [40, field]),
        height: interpolate(open.value, [0, 1], [40, 48]),
        transform: [{ translateY: interpolate(open.value, [0, 1], [0, 4]) }],
        backgroundColor: interpolateColor(open.value, [0, 1], ['rgba(0,0,0,0.35)', colors.cardElevated]),
    }));
    const heading = useAnimatedStyle(() => ({ opacity: 1 - open.value }));
    const words = useAnimatedStyle(() => ({ opacity: interpolate(open.value, [0.5, 1], [0, 1], 'clamp') }));
    const press = () => {
        open.value = withTiming(1, GROW, done => { if (done) { runOnJS(onSearch)(); } });
    };
    return (
        <View style={[styles.bar, { top }]} pointerEvents="box-none">
            <Animated.Text style={[styles.heading, heading]} accessibilityRole="header">Discover</Animated.Text>
            <View style={styles.searchSlot} pointerEvents="box-none">
                <Animated.View style={[styles.searchBox, box]}>
                    <Touchable onPress={press} scaleTo={0.94} hitSlop={4} accessibilityLabel="Search films and shows" style={styles.searchTouch}>
                        <Feather name="search" size={18} color="#fff" />
                        <Animated.Text style={[type.body, styles.searchWords, { color: colors.textTertiary }, words]} numberOfLines={1}>Search films and shows</Animated.Text>
                    </Touchable>
                </Animated.View>
            </View>
        </View>
    );
}

const GROW = { duration: 280, easing: Easing.bezier(0.2, 0, 0, 1) };
const SHRINK = { duration: 220, easing: Easing.bezier(0.2, 0, 0, 1) };

/** The next featured title comes every 6 s, phone and TV (owner, 2026-12-11: 8 s felt long). */
const NEXT_MS = 6000;

/** True while this screen is the one shown and the app is in front: the only time the featured top moves. */
function useActive() {
    const focused = useIsFocused();
    const [front, setFront] = useState(AppState.currentState === 'active');
    useEffect(() => {
        const sub = AppState.addEventListener('change', st => setFront(st === 'active'));
        return () => sub.remove();
    }, []);
    return focused && front;
}

/** Board: the featured block is 540 high on a 390 wide phone. */
export const HERO_RATIO = 540 / 390;
/** How many titles the featured block pages through. */
export const FEATURED = 5;

export function DiscoverHero({ items, offScreen, onSearch, onPlay, onDetails }: {
    items: MetaPreview[];
    /** The hero is scrolled out of view: the next title waits. */
    offScreen: boolean;
    onSearch: () => void;
    onPlay: (item: MetaPreview) => void;
    onDetails: (item: MetaPreview) => void;
}) {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const height = Math.round(width * HERO_RATIO);
    const [page, setPage] = useState(0);
    const [held, setHeld] = useState(false);
    const dragging = useRef(false);
    const active = useActive();
    const listRef = useRef<FlatList<MetaPreview>>(null);
    const n = items.length;
    // A timeout keyed on page: a swipe, or a finger lifting, restarts the 8 s count.
    useEffect(() => {
        if (!active || offScreen || held || n < 2) { return; }
        const t = setTimeout(() => {
            const next = (page + 1) % n;
            listRef.current?.scrollToIndex({ index: next, animated: true });
            setPage(next);
        }, NEXT_MS);
        return () => clearTimeout(t);
    }, [active, offScreen, held, n, page]);
    return (
        <View style={{ height, backgroundColor: items.length ? colors.surfaceVariant : colors.background }}>
            <FlatList
                ref={listRef}
                horizontal
                pagingEnabled
                data={items}
                keyExtractor={i => `${i.type}/${i.id}`}
                showsHorizontalScrollIndicator={false}
                // Held from touch until the page settles, so the dots run the hand-over once, to the new page.
                onTouchStart={() => setHeld(true)}
                onTouchEnd={() => { if (!dragging.current) { setHeld(false); } }}
                onTouchCancel={() => { if (!dragging.current) { setHeld(false); } }}
                onScrollBeginDrag={() => { dragging.current = true; }}
                // A drag that ends on a page (at an edge) gets no momentum end: let go here.
                onScrollEndDrag={e => { if (Math.abs(e.nativeEvent.contentOffset.x - page * width) < 1) { dragging.current = false; setHeld(false); } }}
                onMomentumScrollEnd={e => {
                    dragging.current = false;
                    setPage(Math.round(e.nativeEvent.contentOffset.x / width));
                    setHeld(false);
                }}
                renderItem={({ item }) => <Featured item={item} width={width} height={height} onPlay={onPlay} onDetails={onDetails} />}
            />
            {items.length === 0 && <HeroBones tv={false} />}
            <ExpandingSearch top={insets.top + 4} width={width} onSearch={onSearch} />
            {items.length > 1 && (
                <View style={styles.dots} pointerEvents="none">
                    <CountdownDots count={n} index={page % n} cycle={page} size="phone" running={active && !offScreen && !held} period={NEXT_MS} />
                </View>
            )}
        </View>
    );
}

function Featured({ item, width, height, onPlay, onDetails }: {
    item: MetaPreview; width: number; height: number; onPlay: (i: MetaPreview) => void; onDetails: (i: MetaPreview) => void;
}) {
    const picture = item.background ?? item.poster;
    const info = joinMeta(item.releaseInfo, item.genres[0] ?? typeLabel(item.type), item.imdbRating && `★ ${item.imdbRating}`);
    return (
        <View style={{ width, height }}>
            {!!picture && <Image source={imageSource(picture)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
            {/* Board: dark at the top for the heading (a little deeper, owner 2026-12-11), clear in the middle, black at the foot for the title. */}
            <Gradient colors={['rgba(0,0,0,0.8)', 'rgba(0,0,0,0.45)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.88)', '#000']} locations={[0, 0.12, 0.3, 0.48, 0.82, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            <View style={styles.foot}>
                <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
                {!!info && <Text style={[type.caption, styles.info]} numberOfLines={1}>{info}</Text>}
                <View style={styles.buttons}>
                    <Button label="Play" icon="play" variant="primary" size="lg" onPress={() => onPlay(item)} style={styles.flex} />
                    <Button label="Details" size="lg" onPress={() => onDetails(item)} style={[styles.flex, styles.details]} />
                </View>
            </View>
        </View>
    );
}

/** Board 960×540: the picture is 430 high; Continue watching's title starts at 418. */
const TV_TOP = 380;
const TV_PICTURE = 430;

/**
 * TV Discover's top (board 3, "TV Discover like the phone", owner 2026-12-10): the first row's
 * titles one at a time over their wide picture (title, details, story, Play and Details, dots), with
 * Search and the type chips above. The next title comes every 8 s unless `paused` (the remote is down in
 * the rows); any remote move restarts the count, so a title never changes under a press.
 */
export function TvDiscoverHero({ items, chips, paused, covered, onPlay, onDetails, onButtonFocus }: {
    items: MetaPreview[];
    /** Search and the type chips, over the top of the picture. */
    chips: React.ReactNode;
    paused: boolean;
    /** The still top is up: the picture, which reaches below Continue watching's title, is hidden. */
    covered: boolean;
    onPlay: (item: MetaPreview) => void;
    onDetails: (item: MetaPreview) => void;
    onButtonFocus: () => void;
}) {
    const { colors } = useTheme();
    const active = useActive();
    const [width, setWidth] = useState(0);
    // Pages count up for ever (item = page % length). `slide` runs on the UI thread from page to
    // page + 1: the pictures glide left, and the text fades out and back in as the new one.
    const [page, setPage] = useState(0);
    const slide = useSharedValue(0);
    const [textPage, setTextPage] = useState(0);
    useAnimatedReaction(() => Math.round(slide.value), (now, before) => { if (now !== before) { runOnJS(setTextPage)(now); } });
    // The countdown dots restart with every arm (a remote move, or a title change); `index` is the title
    // the new count is for. Only the dots re-render on a remote move, not the whole top (§12.10).
    const restartDots = useRef<(index: number) => void>(() => {});
    const running = !paused && active && items.length > 1;
    useEffect(() => {
        if (!running) { return; }
        let t: ReturnType<typeof setTimeout>;
        const arm = (index: number) => {
            clearTimeout(t);
            restartDots.current(index);
            t = setTimeout(() => {
                const next = Math.round(slide.value) + 1;
                slide.value = withTiming(next, SLIDE, done => { if (done) { runOnJS(setPage)(next); } });
                arm(next);
            }, NEXT_MS);
        };
        arm(Math.round(slide.value));
        const sub = DeviceEventEmitter.addListener('onTvFocus', () => arm(Math.round(slide.value)));
        return () => { clearTimeout(t); sub.remove(); };
    }, [running, slide]);
    const fade = useAnimatedStyle(() => ({ opacity: Math.abs(1 - 2 * (slide.value - Math.floor(slide.value))) }));
    const n = items.length;
    // The first row still loading: the top at its size with Search and the chips, so nothing jumps.
    if (n === 0) {
        return (
            <View style={styles.tvTop}>
                <View style={styles.tvChips}>{chips}</View>
                <HeroBones tv />
            </View>
        );
    }
    const item = items[textPage % n];
    const info = joinMeta(item.releaseInfo, item.genres[0] ?? typeLabel(item.type), runtimeOf(item), item.imdbRating && `★ ${item.imdbRating}`);
    // Two pictures take turns: the one shown, and the next waiting (already loaded) just off the right.
    const slots = [0, 1].map(s => (page % 2 === s ? page : page + 1));
    return (
        <View style={styles.tvTop}>
            <View style={[styles.tvPicture, covered && styles.hidden]} pointerEvents="none" onLayout={e => setWidth(e.nativeEvent.layout.width)}>
                {width > 0 && slots.map((p, s) => <Slide key={s} page={p} item={items[p % n]} width={width} slide={slide} />)}
                <Gradient horizontal colors={[colors.background, 'rgba(0,0,0,0.8)', 'rgba(0,0,0,0.2)', 'rgba(0,0,0,0)']} locations={[0, 0.28, 0.6, 0.8]} style={StyleSheet.absoluteFill} />
                <Gradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)', colors.background]} locations={[0.45, 0.72, 1]} style={StyleSheet.absoluteFill} />
            </View>
            <View style={styles.tvChips}>{chips}</View>
            {/* Grows upwards: a longer title or story takes room from above, never from the row under it. */}
            <View style={styles.tvText}>
                <Animated.View style={[styles.tvWords, fade]} accessibilityLiveRegion="polite">
                    <Text style={[styles.tvName, { color: colors.text }]} numberOfLines={2}>{item.name}</Text>
                    {!!info && <Text style={[type.caption, styles.tvInfo]} numberOfLines={1}>{info}</Text>}
                    {!!item.description && <Text style={[type.body, styles.tvStory]} numberOfLines={3}>{item.description}</Text>}
                </Animated.View>
                <View style={styles.tvButtons}>
                    <Button label="Play" icon="play" variant="primary" size="lg" preferFocus onPress={() => onPlay(item)} onFocus={onButtonFocus} />
                    <Button label="Details" icon="info" size="lg" onPress={() => onDetails(item)} onFocus={onButtonFocus} />
                </View>
                {n > 1 && (
                    <View style={styles.tvDots} importantForAccessibility="no-hide-descendants">
                        <TvDots count={n} shown={textPage % n} running={running} bind={restartDots} />
                    </View>
                )}
            </View>
        </View>
    );
}

/** The featured pictures glide sideways, over 0.9 s, easing in and out. */
const SLIDE = { duration: 900, easing: Easing.bezier(0.65, 0, 0.35, 1) };

/**
 * The featured block while its first row loads: pulsing bones where the title, details, story and
 * buttons will be, as every other loading place shows (owner, 2026-12-10).
 */
/** TV dots: the restart count lives here, so a remote move re-renders only this. */
const TvDots = React.memo(function TvDots({ count, shown, running, bind }: {
    count: number; shown: number; running: boolean; bind: React.MutableRefObject<(index: number) => void>;
}) {
    const [dots, setDots] = useState({ cycle: 0, index: shown });
    bind.current = index => setDots(d => ({ cycle: d.cycle + 1, index }));
    return <CountdownDots count={count} index={running ? dots.index % count : shown} cycle={dots.cycle} size="tv" running={running} period={NEXT_MS} />;
});

function HeroBones({ tv }: { tv: boolean }) {
    const { colors } = useTheme();
    const bone = { backgroundColor: colors.fillStrong };
    return (
        <Bones style={tv ? styles.tvText : styles.foot}>
            <View style={[tv ? styles.tvNameBone : styles.nameBone, bone]} />
            <View style={[styles.infoBone, bone]} />
            {tv && STORY_BONES.map(w => <View key={w} style={[styles.storyBone, { width: w }, bone]} />)}
            <View style={tv ? styles.tvButtons : styles.buttons}>
                <View style={[styles.buttonBone, tv ? styles.tvPlayBone : styles.flex, bone]} />
                <View style={[styles.buttonBone, tv ? styles.tvDetailsBone : styles.flex, bone]} />
            </View>
        </Bones>
    );
}
const STORY_BONES = ['100%', '92%', '60%'] as const;

/** One featured picture, placed by how far the slide has got: at 0 when its page is the one shown. */
function Slide({ page, item, width, slide }: { page: number; item: MetaPreview; width: number; slide: SharedValue<number> }) {
    const picture = item.background ?? item.poster;
    const place = useAnimatedStyle(() => ({ transform: [{ translateX: (page - slide.value) * width }] }), [page, width]);
    return (
        <Animated.View style={[StyleSheet.absoluteFill, place]}>
            {!!picture && <Image source={imageSource(picture)} resizeMethod="resize" resizeMode="cover" fadeDuration={0} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
        </Animated.View>
    );
}

/** What the still top shows for the selected poster or card. */
export interface TvSelected { name: string; info?: string; story?: string; picture?: string }

/** The still top's words for a title (rows and wheel). */
export const selectedOf = (item: MetaPreview): TvSelected => ({
    name: item.name, story: item.description, picture: item.background ?? item.poster,
    info: joinMeta(item.releaseInfo, item.genres[0] ?? typeLabel(item.type), runtimeOf(item), item.imdbRating && `★ ${item.imdbRating}`),
});

/** Board 3 "the top stays": a focused row's title line sits this far down, under the still top. */
export const TV_ROW_TOP = 258;
/** The still top stops short of it: See all (40 high) overhangs the 22-high title line by 9. */
const STILL_TOP = TV_ROW_TOP - 10;
/**
 * The picture changes only once the remote rests this long. People press about every 0.5 s while
 * browsing; each new picture costs a 1280x720 decode and a fade on a weak TV, so it waits for a
 * real pause (owner, 2026-12-11; was 0.3 s).
 */
const REST_MS = 700;

/**
 * TV Discover, from Continue watching down (board 3, "TV Discover: the top stays and shows the
 * selected title", owner 2026-12-10): the top stays still over the rows and shows the selected
 * title. `bind` hands over the setter, so a move re-draws only this, not the page.
 */
export function TvSelectedTop({ bind, wheel }: { bind: (set: (s: TvSelected) => void) => void; wheel?: boolean }) {
    const { colors } = useTheme();
    // Wheel layout: the backdrop fills the screen (board tv-discover-wheel-level), fades 200/400/620 dp in.
    const w = Math.max(1, useWindowDimensions().width - 80);
    const [sel, setSel] = useState<TvSelected | null>(null);
    useEffect(() => bind(setSel), [bind]);
    // The pictures shown: the last one over the one before, fading in once loaded.
    const [layers, setLayers] = useState<string[]>([]);
    // The shown picture fades out as soon as the selection moves on, so the top never shows one
    // title's words over another's picture while the next one waits and loads.
    const old = useSharedValue(1);
    const oldStyle = useAnimatedStyle(() => ({ opacity: old.value }));
    // Back to shown only once the new picture has replaced the old one (it fades in by itself):
    // set before, the old one flashed back for a frame.
    useEffect(() => { old.value = 1; }, [layers, old]);
    const uri = sel?.picture;
    const shownOnce = useRef(false);
    useEffect(() => {
        if (!uri) { return; }
        // Downloaded at once (to disk only, no decode): when the rest ends it is there, not fetched then.
        Image.prefetch(uri).catch(() => {});
        const put = () => setLayers(l => (l[l.length - 1] === uri ? l : [uri]));
        // Back on the picture already loaded: it fades back; another: the shown one fades out.
        old.value = withTiming(layers[layers.length - 1] === uri ? 1 : 0, { duration: 150 });
        // The first one at once: the top shouldn't open empty.
        if (!shownOnce.current) { shownOnce.current = true; put(); return; }
        const t = setTimeout(put, REST_MS);
        return () => clearTimeout(t);
    }, [uri]);
    return (
        <View style={[wheel ? StyleSheet.absoluteFill : styles.still, { backgroundColor: colors.background }]} pointerEvents="none">
            <Animated.View style={[StyleSheet.absoluteFill, oldStyle]}>{layers.map(u => <FadeImage key={u} uri={u} fill={wheel} />)}</Animated.View>
            {wheel ? (
                <>
                    <Gradient horizontal colors={['rgba(0,0,0,0.88)', 'rgba(0,0,0,0.7)', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0)']} locations={[0, 200 / w, 400 / w, 620 / w]} style={StyleSheet.absoluteFill} />
                    <Gradient colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)']} locations={[0, 0.38]} style={StyleSheet.absoluteFill} />
                    <Gradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.75)']} locations={[0.3, 1]} style={styles.wheelCorner} />
                </>
            ) : (
                <>
                    <Gradient horizontal colors={[colors.background, 'rgba(0,0,0,0.82)', 'rgba(0,0,0,0.2)', 'rgba(0,0,0,0)']} locations={[0, 0.3, 0.62, 0.82]} style={StyleSheet.absoluteFill} />
                    <Gradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.5)', colors.background]} locations={[0.4, 0.7, 1]} style={StyleSheet.absoluteFill} />
                </>
            )}
            {sel && (
                <View style={wheel ? styles.wheelText : styles.stillText}>
                    <Text style={[styles.stillName, { color: colors.text }]} numberOfLines={wheel ? 2 : 1}>{sel.name}</Text>
                    {!!sel.info && <Text style={[type.caption, styles.tvInfo]} numberOfLines={1}>{sel.info}</Text>}
                    {!!sel.story && <Text style={[type.body, styles.tvStory]} numberOfLines={wheel ? 2 : 3}>{sel.story}</Text>}
                </View>
            )}
        </View>
    );
}

/** A picture that fades in over the one under it once it has loaded. */
function FadeImage({ uri, fill }: { uri: string; fill?: boolean }) {
    const shown = useSharedValue(0);
    const fade = useAnimatedStyle(() => ({ opacity: shown.value }));
    return (
        <Animated.View style={[StyleSheet.absoluteFill, fade]}>
            <Image source={imageSource(uri)} resizeMethod="resize" resizeMode="cover" fadeDuration={0} onLoad={() => { shown.value = withTiming(1, { duration: 250 }); }} style={fill ? StyleSheet.absoluteFill : styles.stillPicture} accessibilityIgnoresInvertColors />
        </Animated.View>
    );
}

/** Continue watching on the phone: wide cards with the picture and a small Resume pill ("S1 E2 · 6 min left"). */
export function ContinueCards({ items, onOpen, onMore }: {
    items: { key: string; name: string; picture?: string; line: string; progress: number }[];
    onOpen: (key: string) => void;
    /** More on the picture (and a long press): Start over, Mark as watched, Remove. */
    onMore: (key: string) => void;
}) {
    const { colors } = useTheme();
    return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cards}>
            {items.map(i => (
                <Touchable key={i.key} onPress={() => onOpen(i.key)} onLongPress={() => onMore(i.key)} accessibilityLabel={`${i.name}, ${i.line}`} style={styles.card}>
                    <View style={[styles.cardPicture, { backgroundColor: colors.surfaceVariant }]}>
                        {!!i.picture && <Image source={imageSource(i.picture)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
                        <Gradient colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)']} locations={[0, 0.35]} style={StyleSheet.absoluteFill} pointerEvents="none" />
                        <IconButton icon="more-horizontal" iconSize={20} color="#fff" onPress={() => onMore(i.key)} accessibilityLabel="More" style={styles.cardMore} />
                        <View style={styles.pill}>
                            <Ring progress={i.progress} />
                            <Text style={styles.pillText} numberOfLines={1}>{i.line}</Text>
                        </View>
                    </View>
                    <Text style={[type.row, styles.cardName, { color: colors.text }]} numberOfLines={1}>{i.name}</Text>
                </Touchable>
            ))}
        </ScrollView>
    );
}

/** The Resume ring, small (22 dp), black on the white pill. */
function Ring({ progress }: { progress: number }) {
    const r = 9;
    const c = 2 * Math.PI * r;
    return (
        <Svg width={22} height={22} viewBox="0 0 22 22">
            <Circle cx={11} cy={11} r={r} fill="none" stroke="#000" strokeOpacity={0.15} strokeWidth={2.5} />
            <Circle cx={11} cy={11} r={r} fill="none" stroke="#000" strokeWidth={2.5} strokeLinecap="round"
                strokeDasharray={`${c * Math.min(1, progress)} ${c}`} transform="rotate(-90 11 11)" />
            <Polygon points="9,7 15.5,11 9,15" fill="#000" />
        </Svg>
    );
}

/** Phone: room under Play/Details for the dots, with equal space above and below them. */
const FOOT_BOTTOM = 44;
const DOTS_H = dotsHeight('phone');

const styles = StyleSheet.create({
    flex: { flex: 1 },
    bar: { position: 'absolute', left: metrics.gutter, right: 4, flexDirection: 'row', alignItems: 'center' },
    // 48 high like the circle's touch box was; the box grows leftwards from the right edge.
    searchSlot: { height: 48, alignItems: 'flex-end', justifyContent: 'center', marginRight: 4 },
    searchBox: { position: 'absolute', right: 0, borderRadius: 24, overflow: 'hidden' },
    searchTouch: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingLeft: 11, gap: 12 },
    searchWords: { flex: 1 },
    heading: { flex: 1, fontSize: 26, lineHeight: 32, fontWeight: '700', letterSpacing: -0.4, color: '#fff' },
    foot: { position: 'absolute', left: metrics.gutter, right: metrics.gutter, bottom: FOOT_BOTTOM, alignItems: 'center', gap: 10 },
    name: { fontSize: 34, lineHeight: 38, fontWeight: '700', letterSpacing: -0.8, color: '#fff', textAlign: 'center' },
    info: { color: 'rgba(255,255,255,0.78)' },
    buttons: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 6 },
    details: { backgroundColor: 'rgba(255,255,255,0.16)' },
    // The dots sit exactly midway between the buttons and the foot of the picture.
    dots: { position: 'absolute', bottom: (FOOT_BOTTOM - DOTS_H) / 2, left: 0, right: 0, alignItems: 'center' },
    cards: { gap: 12, paddingHorizontal: metrics.gutter },
    card: { width: 250, gap: 8 },
    cardPicture: { width: 250, height: 141, borderRadius: 16, overflow: 'hidden' },
    // Board 6 phone-more-card: top right of the picture, a 40 dp touch box 4 dp in.
    cardMore: { position: 'absolute', top: 0, right: 0 },
    pill: {
        position: 'absolute', left: 8, bottom: 8, height: 30, paddingLeft: 4, paddingRight: 12, borderRadius: 15,
        flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.95)', maxWidth: 234,
    },
    pillText: { fontSize: 12, fontWeight: '600', color: '#000', flexShrink: 1 },
    cardName: { fontWeight: '500', paddingLeft: 2 },
    tvTop: { height: TV_TOP },
    tvPicture: { position: 'absolute', top: 0, left: 0, right: 0, height: TV_PICTURE, overflow: 'hidden' },
    tvChips: { position: 'absolute', top: 30, left: 0, right: 0 },
    nameBone: { width: '60%', height: 28, marginVertical: 5, borderRadius: metrics.radius.xs },
    tvNameBone: { width: 340, height: 36, marginVertical: 7, borderRadius: metrics.radius.xs },
    infoBone: { width: 180, height: 9, marginVertical: 3.5, borderRadius: metrics.radius.xs },
    storyBone: { height: 12, marginVertical: 5, borderRadius: metrics.radius.xs },
    buttonBone: { height: 48, borderRadius: 24 },
    tvPlayBone: { width: 116 },
    tvDetailsBone: { width: 140 },
    tvText: { position: 'absolute', left: metrics.gutter, bottom: 14, width: 460, gap: 10 },
    tvWords: { gap: 10 },
    tvName: { fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -1 },
    tvInfo: { color: 'rgba(255,255,255,0.8)' },
    tvStory: { color: 'rgba(255,255,255,0.78)' },
    tvButtons: { flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: 8 },
    tvDots: { marginTop: 6, marginLeft: -8 },
    hidden: { opacity: 0 },
    still: { position: 'absolute', top: 0, left: 0, right: 0, height: STILL_TOP, overflow: 'hidden' },
    // Board 3 "keep the top part" (owner, 2026-12-11): the whole-width 16:9 picture from its top
    // edge, the strip cutting its bottom, so heads stay in (it showed the middle band).
    stillPicture: { position: 'absolute', top: 0, left: 0, right: 0, aspectRatio: 16 / 9 },
    stillText: { position: 'absolute', left: metrics.gutter, top: 56, width: 470, gap: 10 },
    // Wheel: board text block at (48, 44) local, 460 wide; the corner shade is the bottom-left 60% x 70%.
    wheelText: { position: 'absolute', left: 48, top: 44, width: 460, gap: 8 },
    wheelCorner: { position: 'absolute', left: 0, bottom: 0, width: '60%', height: '70%' },
    stillName: { fontSize: 36, lineHeight: 42, fontWeight: '700', letterSpacing: -0.5 },
});

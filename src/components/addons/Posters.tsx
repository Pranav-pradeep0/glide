// Posters of addon titles and the rows that hold them (docs/addons.md S4, S4b, S4c, S8, 7.5).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { FlashList } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button, IconButton, PictureRow, Touchable, TvPicture } from '@/components/ui';
import { Bones, usePulseStyle } from '@/components/Skeleton';
import { useTheme } from '@/hooks/useTheme';
import { TILE_RATIO } from '@/services/addons/discover';
import type { MetaPreview, PosterShape } from '@/services/addons/types';
import { metrics, type } from '@/theme/theme';
import { useTvRow } from '@/hooks/video-player/useTvRemote';
import type { RootStackParamList } from '@/types';
import { IS_TV } from '@/utils/tv';
import { rowWindow } from '@/utils/rowWindow';
import { imageSource } from '@/services/addons/http';
import { short, trace } from '@/utils/trace';

/**
 * 118 dp on phones; TV 128 (board page 3 had 136). TV, a row's posters start 300 dp down on a 540
 * screen: 136 (204 high, 228 grown) ended 516, inside the 5% (27 dp) a TV may crop; 128 (192, 215
 * grown) ends 504 (owner, 2026-12-10: rows sat too low). Landscape tiles keep the poster's height band.
 */
const BASE = IS_TV ? 128 : 118;
export const tileWidth = (shape: PosterShape) => (shape === 'landscape' ? Math.round(BASE * 16 / 9) : BASE);
const GAP = IS_TV ? metrics.space.xl : metrics.space.md;
// TV: room above and below for the focused tile's grow, which the list would clip (board:
// "Squircle, 60"). The row pulls up under its header by most of it, so the gap still reads 12 dp.
const FOCUS_ROOM = IS_TV ? 48 : 0;
const FOCUS_PULL = IS_TV ? 36 : 0;
const TEXT_H = (type.caption.lineHeight ?? 16) * 2 + metrics.space.xs;

/** Opens a poster's title page (S5); every poster in Discover, See all and Search comes through here. */
export function useOpenTitle(): (item: MetaPreview) => void {
    const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
    return useCallback((item: MetaPreview) => navigation.navigate('Title', { type: item.type, id: item.id, preview: item }), [navigation]);
}

interface PosterProps {
    item: MetaPreview;
    shape: PosterShape;
    /** Fixed width in a row; absent, the tile fills its grid cell. */
    width?: number;
    onPress: (item: MetaPreview) => void;
    /** TV: the D-pad reached this tile (S8 shows its details). */
    onFocusItem?: (item: MetaPreview) => void;
    /** The picture alone, no name or year under it (Discover's rows, board page 3; on TV the still top names it). */
    bare?: boolean;
}

/** A tile with the addon's picture (downscaled to the tile, 7.5), else its name on a fill; name and year under it. */
export const PosterCard = React.memo(function Poster({ item, shape, width, onPress, onFocusItem, bare }: PosterProps) {
    const { colors } = useTheme();
    const [failed, setFailed] = useState(false);
    const loadStart = useRef(0);
    const picture = !failed && item.poster;
    const card = {
        onPress: () => onPress(item),
        onFocus: () => onFocusItem?.(item),
        accessibilityLabel: item.name,
        accessibilityHint: item.releaseInfo,
        style: [styles.card, width !== undefined && { width }],
    };
    const content = (tvFocused: boolean) => (
        <>
            <View style={[styles.tile, { aspectRatio: 1 / TILE_RATIO[shape], backgroundColor: colors.surfaceVariant }]}>
                {picture ? (
                    <Image
                        source={imageSource(picture)}
                        resizeMethod="resize"
                        resizeMode="cover"
                        onLoadStart={() => { loadStart.current = performance.now(); }}
                        onLoadEnd={() => {
                            const ms = Math.round(performance.now() - loadStart.current);
                            if (loadStart.current && ms > 1000) { trace('img', `poster ${short(picture)} ${ms} ms slow`); }
                        }}
                        onError={e => { trace('img', `poster ${short(picture)} failed ${String(e.nativeEvent?.error ?? '').slice(0, 60)}`); setFailed(true); }}
                        style={StyleSheet.absoluteFill}
                        accessibilityIgnoresInvertColors
                    />
                ) : (
                    <Text style={[type.label, styles.fallback, { color: colors.text }]} numberOfLines={4}>{item.name}</Text>
                )}
            </View>
            {!bare && (
                <View>
                    <Text style={[type.caption, { color: colors.text }, tvFocused && styles.bold]} numberOfLines={1}>{item.name}</Text>
                    <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>{item.releaseInfo ?? ' '}</Text>
                </View>
            )}
        </>
    );
    // Only a name under the picture changes with the focus (bold).
    return IS_TV && bare ? <TvPicture {...card}>{content(false)}</TvPicture> : <Touchable {...card} tvFocus="picture">{content}</Touchable>;
});

/** Title, addon name and an optional "See all" over a row. */
export function RowHeader({ title, addon, onSeeAll }: { title: string; addon?: string; onSeeAll?: () => void }) {
    const { colors } = useTheme();
    return (
        <View style={[styles.header, IS_TV && styles.headerTv]}>
            {/* One line, so See all lines up with the title. */}
            <View style={styles.headerText}>
                <Text style={[type.section, styles.shrink, { color: colors.text }]} numberOfLines={1} accessibilityRole="header">{title}</Text>
                {!!addon && <Text style={[type.caption, styles.shrink, { color: colors.textTertiary }]} numberOfLines={1}>{addon}</Text>}
            </View>
            {/* Phone (board 3): a chevron at the row's end; TV keeps the words, a clearer focus target. */}
            {onSeeAll && (IS_TV
                ? <Button label="See all" variant="ghost" onPress={onSeeAll} accessibilityLabel={`See all of ${title}`} />
                : <IconButton icon="chevron-right" onPress={onSeeAll} accessibilityLabel={`See all of ${title}`} color={colors.textSecondary} style={styles.seeAll} />)}
        </View>
    );
}

const rowHeight = (shape: PosterShape, bare?: boolean) => tileWidth(shape) * TILE_RATIO[shape] + (bare ? 0 : metrics.space.sm + TEXT_H) + FOCUS_ROOM * 2;

/** A lazy horizontal row of posters (7.5: only the tiles near the screen are drawn). */
export function PosterRow({ items, shape, onPress, onFocusItem, bare, onEndReached, hasMore }: Pick<PosterProps, 'shape' | 'onPress' | 'onFocusItem' | 'bare'> & {
    items: MetaPreview[];
    /** Near the row's end: load its next page. */
    onEndReached?: () => void;
    /** TV: another page may come: grey tiles stand after the last poster. */
    hasMore?: boolean;
}) {
    const width = tileWidth(shape);
    const rowRef = useRef<React.ComponentRef<typeof View>>(null);
    useTvRow(rowRef, items[0]?.id);
    return (
        <View ref={rowRef} collapsable={false} style={{ height: rowHeight(shape, bare), marginTop: -FOCUS_PULL }}>
            <PictureRow>
            {IS_TV ? (
                <TvPosters
                    key={items[0] && `${items[0].type}/${items[0].id}`}
                    items={items} shape={shape} onPress={onPress} onFocusItem={onFocusItem} bare={bare} onEndReached={onEndReached} hasMore={hasMore}
                />
            ) : (
            <FlashList
                horizontal
                data={items}
                keyExtractor={i => `${i.type}/${i.id}`}
                renderItem={({ item }) => (
                    <PosterCard
                        item={item} shape={shape} width={width} onPress={onPress} onFocusItem={onFocusItem} bare={bare}
                    />
                )}
                ItemSeparatorComponent={Gap}
                onEndReached={onEndReached}
                onEndReachedThreshold={1}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.rowContent}
            />
            )}
            </PictureRow>
        </View>
    );
}

/**
 * TV: the row's posters in a plain scroll view, only those near the focused one ([rowWindow]). FlashList
 * redrew itself on every scroll step (66-102 ms each, ~6 a second, 2026-12-19), so a held Left / Right
 * moved unevenly; here scrolling draws nothing, and each move adds one poster and drops one.
 */
function TvPosters({ items, shape, onPress, onFocusItem, bare, onEndReached, hasMore }: React.ComponentProps<typeof PosterRow>) {
    const { colors } = useTheme();
    const width = tileWidth(shape);
    const step = width + GAP;
    const [at, setAt] = useState(0);
    const latest = useRef({ items, onFocusItem, onEndReached });
    useEffect(() => { latest.current = { items, onFocusItem, onEndReached }; });
    const focusItem = useCallback((item: MetaPreview) => {
        latest.current.onFocusItem?.(item);
        const i = latest.current.items.indexOf(item);
        if (i >= 0) { setAt(i); }
        // On each move near the end, so a page that failed is asked for again (one at a time: the page's pager).
        if (rowWindow.nearEnd(i, latest.current.items.length)) { latest.current.onEndReached?.(); }
    }, []);
    const { from, to } = rowWindow.around(at, items.length);
    // A row too short to fill the screen asks at once; after a page came, again if the end is still near.
    useEffect(() => { if (to === items.length || (at > 0 && rowWindow.nearEnd(at, items.length))) { latest.current.onEndReached?.(); } }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <ScrollView
            horizontal
            // The remote's key handling scrolls the row (the focused poster to the centre, in
            // TvRemoteModule); Android's own scroll-to-focus jumped and fought it on fast keys.
            scrollsChildToFocus={false}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.rowContent, styles.rowTv]}
        >
            {from > 0 && <View key="before" style={{ width: from * step - GAP }} />}
            {items.slice(from, to).map(item => (
                <PosterCard key={`${item.type}/${item.id}`} item={item} shape={shape} width={width} onPress={onPress} onFocusItem={focusItem} bare={bare} />
            ))}
            {to < items.length && <View key="after" style={{ width: (items.length - to) * step - GAP }} />}
            {hasMore && to === items.length && Array.from({ length: PLACEHOLDERS }, (_, i) => (
                <View key={`more${i}`} style={[styles.tile, { width, aspectRatio: 1 / TILE_RATIO[shape], backgroundColor: colors.fillStrong }]} />
            ))}
        </ScrollView>
    );
}

/** Grey tiles after a row's last poster while more can come: about half a TV screen. */
const PLACEHOLDERS = 4;
const Gap = () => <View style={{ width: GAP }} />;
/** TV: how far (dp) a list draws past the screen; every tile drawn is a picture decoded in 1 GB. */
export const DRAW_AHEAD = 400;

/** Grey tiles while a row loads. */
export function SkeletonRow({ shape = 'poster', bare }: { shape?: PosterShape; bare?: boolean }) {
    const { colors } = useTheme();
    const pulse = usePulseStyle();
    const width = tileWidth(shape);
    return (
        <Animated.View
            style={[styles.skeleton, { height: rowHeight(shape, bare) }, pulse]}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Loading"
        >
            {Array.from({ length: 6 }, (_, i) => (
                <View key={i} style={[styles.tile, { width, aspectRatio: 1 / TILE_RATIO[shape], backgroundColor: colors.fillStrong }]} />
            ))}
        </Animated.View>
    );
}

const HEADER_BONES = [148, 112, 176];

/** Discover before the addons answer: three rows, each a header bone over grey tiles. */
export function SkeletonRows({ bare }: { bare?: boolean }) {
    const { colors } = useTheme();
    return (
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading">
            {HEADER_BONES.map(w => (
                <View key={w} style={styles.skeletonRow} importantForAccessibility="no-hide-descendants">
                    <Bones style={styles.header}>
                        <View style={[styles.headerBone, { width: w, backgroundColor: colors.fillStrong }]} />
                    </Bones>
                    <SkeletonRow bare={bare} />
                </View>
            ))}
        </View>
    );
}

/** A row whose addon didn't answer (S4): "Not responding · Retry", as everywhere an addon fails. */
export function RowError({ onRetry }: { onRetry: () => void }) {
    const { colors } = useTheme();
    return (
        <View style={styles.error}>
            <Text style={[type.body, { color: colors.textSecondary }]}>Not responding</Text>
            <Button label="Retry" icon="refresh-cw" onPress={onRetry} />
        </View>
    );
}

const styles = StyleSheet.create({
    card: { gap: metrics.space.sm, borderRadius: metrics.radius.md },
    tile: { borderRadius: metrics.radius.md, overflow: 'hidden', justifyContent: 'flex-end' },
    fallback: { padding: metrics.space.sm, fontWeight: '700' },
    bold: { fontWeight: '700' },
    // Its 48 dp touch box overhangs the title line, so the header is as tall as its words.
    seeAll: { marginVertical: -11 },
    header: {
        zIndex: 1,
        flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm,
        paddingLeft: metrics.gutter, paddingRight: metrics.gutter - metrics.space.sm,
    },
    // TV: See all is taller than the title; it overhangs the line evenly instead of pushing the
    // pictures down (board: 12 from the title to the pictures).
    headerTv: { height: type.section.lineHeight },
    headerText: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: metrics.space.sm },
    shrink: { flexShrink: 1 },
    rowContent: { paddingHorizontal: metrics.gutter, paddingVertical: FOCUS_ROOM },
    rowTv: { gap: GAP },
    skeleton: {
        flexDirection: 'row', gap: GAP, overflow: 'hidden',
        paddingHorizontal: metrics.gutter, paddingVertical: FOCUS_ROOM,
        marginTop: -FOCUS_PULL,
    },
    // As Discover's rows: header, gap, tiles; the bone is the section title's cap height.
    skeletonRow: { gap: IS_TV ? metrics.space.sm : metrics.space.md, paddingBottom: metrics.space.xl },
    headerBone: { height: 13, marginVertical: 4.5, borderRadius: metrics.radius.xs },
    error: {
        flexDirection: 'row', alignItems: 'center', gap: metrics.space.md,
        paddingHorizontal: metrics.gutter, paddingVertical: metrics.space.md,
    },
});

// Posters of addon titles and the rows that hold them (docs/addons.md S4, S4b, S4c, S8, 7.5).
import React, { useCallback, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { FlashList } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button, IconButton, PictureRow, Touchable } from '@/components/ui';
import { usePulseStyle } from '@/components/Skeleton';
import { useTheme } from '@/hooks/useTheme';
import { TILE_RATIO } from '@/services/addons/discover';
import type { MetaPreview, PosterShape } from '@/services/addons/types';
import { metrics, type } from '@/theme/theme';
import type { RootStackParamList } from '@/types';
import { IS_TV } from '@/utils/tv';
import { imageSource } from '@/services/addons/http';

/** 118 dp on phones, 136 on TV (S4, board page 3); landscape tiles keep the poster's height band. */
const BASE = IS_TV ? 136 : 118;
export const tileWidth = (shape: PosterShape) => (shape === 'landscape' ? Math.round(BASE * 16 / 9) : BASE);
const GAP = IS_TV ? metrics.space.xl : metrics.space.md;
// TV: room above and below for the focused tile's 8% grow, which the list would clip.
const FOCUS_ROOM = IS_TV ? metrics.space.md : 0;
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
    /** The picture alone, no name or year under it (Discover's rows, board page 3). */
    bare?: boolean;
}

/** A tile with the addon's picture (downscaled to the tile, 7.5), else its name on a fill; name and year under it. */
export const PosterCard = React.memo(function Poster({ item, shape, width, onPress, onFocusItem, bare }: PosterProps) {
    const { colors } = useTheme();
    const [failed, setFailed] = useState(false);
    const picture = !failed && item.poster;
    return (
        <Touchable
            onPress={() => onPress(item)}
            onFocus={onFocusItem && (() => onFocusItem(item))}
            accessibilityLabel={item.name}
            accessibilityHint={item.releaseInfo}
            tvFocus="picture"
            style={[styles.card, width !== undefined && { width }]}
        >
            {tvFocused => (<>
            <View style={[styles.tile, { aspectRatio: 1 / TILE_RATIO[shape], backgroundColor: colors.surfaceVariant }]}>
                {picture ? (
                    <Image
                        source={imageSource(picture)}
                        resizeMethod="resize"
                        resizeMode="cover"
                        onError={() => setFailed(true)}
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
            </>)}
        </Touchable>
    );
});

/** Title, addon name and an optional "See all" over a row. */
export function RowHeader({ title, addon, onSeeAll }: { title: string; addon?: string; onSeeAll?: () => void }) {
    const { colors } = useTheme();
    return (
        <View style={styles.header}>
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
export function PosterRow({ items, shape, onPress, onFocusItem, bare }: Pick<PosterProps, 'shape' | 'onPress' | 'onFocusItem' | 'bare'> & { items: MetaPreview[] }) {
    const width = tileWidth(shape);
    return (
        <View style={{ height: rowHeight(shape, bare) }}>
            <PictureRow>
            <FlashList
                horizontal
                data={items}
                keyExtractor={i => `${i.type}/${i.id}`}
                renderItem={({ item }) => <PosterCard item={item} shape={shape} width={width} onPress={onPress} onFocusItem={onFocusItem} bare={bare} />}
                ItemSeparatorComponent={Gap}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.rowContent}
            />
            </PictureRow>
        </View>
    );
}

const Gap = () => <View style={{ width: GAP }} />;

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
        flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm,
        paddingLeft: metrics.gutter, paddingRight: metrics.gutter - metrics.space.sm,
    },
    headerText: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: metrics.space.sm },
    shrink: { flexShrink: 1 },
    rowContent: { paddingHorizontal: metrics.gutter, paddingVertical: FOCUS_ROOM },
    skeleton: {
        flexDirection: 'row', gap: GAP, overflow: 'hidden',
        paddingHorizontal: metrics.gutter, paddingVertical: FOCUS_ROOM,
    },
    error: {
        flexDirection: 'row', alignItems: 'center', gap: metrics.space.md,
        paddingHorizontal: metrics.gutter, paddingVertical: metrics.space.md,
    },
});

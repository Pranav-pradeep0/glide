// See all (docs/addons.md S4b): one row as a grid, genre chips, endless paging (5.4).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Chip } from '@/components/ui';
import { Loader } from '@/components/Loader';
import { EmptyState, ListHeader } from '@/components/VideoRow';
import { DRAW_AHEAD, PosterCard, RowError, useOpenTitle } from '@/components/addons/Posters';
import { Bones } from '@/components/Skeleton';
import { useTheme } from '@/hooks/useTheme';
import { AddonService, type Pager } from '@/services/addons/AddonService';
import { TILE_RATIO, tileShape } from '@/services/addons/discover';
import type { MetaPreview, PosterShape } from '@/services/addons/types';
import { metrics } from '@/theme/theme';
import type { RootStackParamList } from '@/types';
import { isAbortError } from '@/utils/network';
import { IS_TV } from '@/utils/tv';
import { useTvRow } from '@/hooks/video-player/useTvRemote';

const COLUMNS = IS_TV ? 6 : 3;
/** TV: the grid's top padding, and the room kept around a focused line (its 12% grow, the TV's edge). */
const GRID_TOP = IS_TV ? metrics.space.md : 0;
const LINE_ROOM = 40;
const HALF_GAP = metrics.grid.halfGap;

interface Paged {
    items: MetaPreview[];
    loading: boolean;
    ended: boolean;
    error: boolean;
}

export default function CatalogScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Catalog'>) {
    const { row } = route.params;
    const openTitle = useOpenTitle();
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const genres = row.catalog.extra.find(e => e.name === 'genre')?.options ?? [];
    const [genre, setGenre] = useState<string | undefined>(undefined);
    const [paged, setPaged] = useState<Paged>({ items: [], loading: true, ended: false, error: false });
    // One pager per genre; answers from an older one are dropped.
    const chipRow = useRef<React.ComponentRef<typeof View>>(null);
    useTvRow(chipRow, genres.length);
    const pager = useRef<Pager | null>(null);
    const abort = useRef<AbortController | null>(null);

    // Only from callbacks: state changes after the answer, never while an effect runs.
    const fetchNext = useCallback(() => {
        const p = pager.current;
        const signal = abort.current?.signal;
        if (!p) { return; }
        p.next(signal).then(
            items => {
                if (pager.current !== p) { return; }
                setPaged(s => ({ items: items ? [...s.items, ...items] : s.items, loading: false, ended: !items, error: false }));
            },
            e => {
                if (pager.current !== p || isAbortError(e)) { return; }
                setPaged(s => ({ ...s, loading: false, error: true }));
            },
        );
    }, []);

    const more = useCallback(() => {
        setPaged(s => ({ ...s, loading: true, error: false }));
        fetchNext();
    }, [fetchNext]);

    // Retry asks the addon at once, not after its 10-minute wait (2026-12-18).
    const retry = useCallback(() => { AddonService.retryAddon(row.addonId); more(); }, [row.addonId, more]);

    // A new pager per genre; `paged` was reset to loading when the genre was picked.
    useEffect(() => {
        abort.current = new AbortController();
        pager.current = AddonService.pager(row, genre);
        fetchNext();
        return () => {
            abort.current?.abort();
            pager.current = null;
        };
    }, [row, genre, fetchNext]);

    const pickGenre = (g: string | undefined) => {
        if (g === genre) { return; }
        setPaged({ items: [], loading: true, ended: false, error: false });
        setGenre(g);
    };

    const shape = tileShape(row.catalog.type, paged.items);
    const first = paged.items.length === 0;

    // TV: the grid scrolls itself so the focused line is whole, with room for its grow and the
    // screen's edge. Android's own scroll showed only the tile's resting size: a focused poster's
    // year sat under the screen's foot (owner, 2026-12-10).
    const list = useRef<React.ComponentRef<typeof FlashList<MetaPreview>>>(null);
    const scrollY = useRef(0);
    const viewH = useRef(0);
    const cellH = useRef(0);
    const items = useRef(paged.items);
    items.current = paged.items;
    const onFocusItem = useMemo(() => (IS_TV ? (item: MetaPreview) => {
        const i = items.current.indexOf(item);
        if (i < 0 || !cellH.current || !viewH.current) { return; }
        const top = GRID_TOP + Math.floor(i / COLUMNS) * cellH.current;
        const bottom = top + cellH.current;
        let y = scrollY.current;
        if (bottom + LINE_ROOM > y + viewH.current) { y = bottom + LINE_ROOM - viewH.current; }
        if (top - LINE_ROOM < y) { y = Math.max(0, top - LINE_ROOM); }
        if (y !== scrollY.current) { list.current?.scrollToOffset({ offset: y, animated: true }); }
    } : undefined), []);

    return (
        <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top }]}>
            <ListHeader title={row.catalog.name} subtitle={row.addonName} onBack={IS_TV ? undefined : navigation.goBack} />
            {genres.length > 0 && (
                // TV: one row for the remote, so Up from the posters comes back to the chip last left
                // (the chosen genre), not whichever chip is nearest (choosing a chip happens on focus).
                <View ref={chipRow} collapsable={false}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} scrollsChildToFocus={!IS_TV} style={styles.chipScroll} contentContainerStyle={styles.chips}>
                        <Chip label="All" selected={!genre} onPress={() => pickGenre(undefined)} />
                        {genres.map(g => <Chip key={g} label={g} selected={genre === g} onPress={() => pickGenre(g)} />)}
                    </ScrollView>
                </View>
            )}
            {first && paged.loading ? <GridSkeleton shape={shape} />
                : first && paged.error ? <EmptyState icon="alert-circle" text="Not responding" action="Retry" onAction={retry} />
                : first && paged.ended ? <EmptyState text={genre ? `Nothing in ${genre}` : 'Nothing here right now'}
                    // Back to every genre. TV: Down from the chips reaches it; it doesn't take the remote
                    // from the chips, which choose as the remote moves.
                    action={genre ? 'Show all' : undefined} onAction={() => pickGenre(undefined)} preferFocus={false} />
                : (
                    <FlashList
                        ref={list}
                        scrollsChildToFocus={!IS_TV}
                        maintainVisibleContentPosition={IS_TV ? { disabled: true } : undefined}
                        onScroll={IS_TV ? e => { scrollY.current = e.nativeEvent.contentOffset.y; } : undefined}
                        onLayout={IS_TV ? e => { viewH.current = e.nativeEvent.layout.height; } : undefined}
                        drawDistance={IS_TV ? DRAW_AHEAD : undefined}
                        data={paged.items}
                        numColumns={COLUMNS}
                        keyExtractor={i => `${i.type}/${i.id}`}
                        renderItem={({ item, index }) => (
                            <View style={styles.cell} onLayout={IS_TV && index === 0 ? e => { cellH.current = e.nativeEvent.layout.height; } : undefined}>
                                <PosterCard item={item} shape={shape} onPress={openTitle} onFocusItem={onFocusItem} />
                            </View>
                        )}
                        onEndReached={paged.loading || paged.ended || paged.error ? undefined : more}
                        // Two screens ahead, so a quick scroll rarely meets the end.
                        onEndReachedThreshold={2}
                        ListFooterComponent={paged.error ? <RowError onRetry={retry} />
                            : paged.loading ? <GridBones shape={shape} lines={1} /> : null}
                        contentContainerStyle={[styles.grid, { paddingBottom: metrics.space.xxl + insets.bottom + metrics.overscanY }]}
                        showsVerticalScrollIndicator={false}
                    />
                )}
        </View>
    );
}

/** Three rows of grey posters with their name and year lines, laid out as the grid. */
function GridSkeleton({ shape }: { shape: PosterShape }) {
    return (
        <View style={[styles.flex, styles.skeleton]} accessible accessibilityRole="progressbar" accessibilityLabel="Loading">
            <GridBones shape={shape} lines={3} style={styles.grid} />
        </View>
    );
}

/** Lines of grey posters: the whole grid at first, one line under it while the next page loads. */
function GridBones({ shape, lines, style }: { shape: PosterShape; lines: number; style?: StyleProp<ViewStyle> }) {
    const { colors } = useTheme();
    const bone = { backgroundColor: colors.fillStrong };
    return (
        <Bones style={[style, styles.skeletonGrid]}>
            {Array.from({ length: COLUMNS * lines }, (_, i) => (
                <View key={i} style={[styles.cell, styles.skeletonCell]}>
                    <View style={[styles.tile, { aspectRatio: 1 / TILE_RATIO[shape] }, bone]} />
                    <View>
                        <View style={[styles.name, bone]} />
                        <View style={[styles.year, bone]} />
                    </View>
                </View>
            ))}
        </Bones>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    chipScroll: { flexGrow: 0 },
    chips: { gap: metrics.space.sm, paddingHorizontal: metrics.gutter, paddingVertical: metrics.space.sm },
    // TV: room for the first row's focus ring and grow.
    grid: { paddingHorizontal: metrics.gutter - HALF_GAP, paddingTop: GRID_TOP },
    cell: { paddingHorizontal: HALF_GAP, paddingBottom: metrics.space.lg },
    skeleton: { overflow: 'hidden' },
    skeletonGrid: { flexDirection: 'row', flexWrap: 'wrap' },
    // PosterCard: tile, then two caption lines (bones at the text's cap height in its 16 dp line).
    skeletonCell: { width: `${100 / COLUMNS}%`, gap: metrics.space.sm },
    tile: { borderRadius: metrics.radius.md },
    name: { width: '80%', height: 9, marginVertical: 3.5, borderRadius: metrics.radius.xs },
    year: { width: '36%', height: 9, marginVertical: 3.5, borderRadius: metrics.radius.xs },
});

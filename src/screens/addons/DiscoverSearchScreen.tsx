// Search (docs/addons.md S4c): one row per searchable addon row, then the videos on this device.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, TextInput, type TextInputInstance, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from '@react-native-vector-icons/feather';
import { focusColors, IconButton } from '@/components/ui';
import { EmptyState, SectionTitle, VideoRow, joinMeta } from '@/components/VideoRow';
import { PosterRow, RowError, RowHeader, SkeletonRow, useOpenTitle } from '@/components/addons/Posters';
import { NothingFound, RecentSearches } from '@/components/search/SearchParts';
import { useTheme } from '@/hooks/useTheme';
import { useVideoSearch } from '@/hooks/useVideoSearch';
import { tvFocus } from '@/hooks/video-player/useTvRemote';
import { AddonService } from '@/services/addons/AddonService';
import { SEARCH_DEBOUNCE_MS, debounced, rowId, searchTerm, tileShape } from '@/services/addons/discover';
import { searchRows } from '@/services/addons/route';
import type { MetaPreview, Row } from '@/services/addons/types';
import { NavigationService } from '@/services/NavigationService';
import { rememberSearch } from '@/storage/recentSearches';
import { useActiveAddons } from '@/store/addonStore';
import { usePermissionStore } from '@/store/permissionStore';
import { useVideoIndexStore } from '@/store/videoIndexStore';
import { metrics, type } from '@/theme/theme';
import type { RootStackParamList, VideoFile } from '@/types';
import { formatFileSize } from '@/utils/formatUtils';
import { isAbortError } from '@/utils/network';
import { IS_TV } from '@/utils/tv';

type Loaded = { items: MetaPreview[] } | { error: true };
type Found = { term: string; rows: Record<string, Loaded> };
/** Adds one row's answer for `term`; answers for an older term are dropped. */
const withAnswer = (term: string, row: Row, l: Loaded) => (f: Found): Found =>
    ({ term, rows: { ...(f.term === term ? f.rows : {}), [rowId(row)]: l } });
type Item = { kind: 'row'; row: Row } | { kind: 'local' } | { kind: 'video'; video: VideoFile };

export default function DiscoverSearchScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'DiscoverSearch'>) {
    const openTitle = useOpenTitle();
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const inputRef = useRef<TextInputInstance>(null);
    // Sent on from the videos search: its words, searched at once.
    const [carried] = useState(route.params?.query ?? '');
    const [text, setText] = useState(carried);
    const typed = text.trim();
    // What the addons are asked: from two letters on. The videos here are searched from the first.
    const [term, setTerm] = useState<string | null>(() => searchTerm(carried));
    // Answers for one term; a newer term's answers replace them.
    const [found, setFound] = useState<Found>({ term: '', rows: {} });
    const [fieldFocused, setFieldFocused] = useState(false);
    const typing = useMemo(() => debounced(setTerm, SEARCH_DEBOUNCE_MS), []);
    useEffect(() => typing.cancel, [typing]);

    const local = useVideoSearch(SEARCH_DEBOUNCE_MS, { initialQuery: carried });
    const videoAccess = usePermissionStore(s => s.video.access);
    const indexReady = useVideoIndexStore(s => s.isIndexReady);
    const initializeIndex = useVideoIndexStore(s => s.initialize);
    // As the videos search does: build the index if the app hasn't yet.
    useEffect(() => {
        if (!indexReady && videoAccess !== 'denied' && videoAccess !== 'unknown') { initializeIndex(); }
    }, [indexReady, videoAccess, initializeIndex]);

    const active = useActiveAddons();
    const rows = useMemo(() => (active ? searchRows(active) : []), [active]);
    // Only TV channels or events searchable (owner's wording, 2026-12-07): say why no film shows up.
    const noFilmSearch = active !== null && !rows.some(r => r.catalog.type === 'movie' || r.catalog.type === 'series');
    // Like Discover's empty screen: the line and Manage addons. It doesn't take the TV remote: it
    // shows under the results as they come and took focus from the box, so Down from the box seemed
    // to skip the first result and land on it (TV check, 2026-12-09).
    const noFilmSearchState = (
        <EmptyState icon="search" text="None of your addons can search films and shows" action="Manage addons" onAction={() => navigation.navigate('Addons')} preferFocus={false} />
    );

    const onChange = (v: string) => {
        setText(v);
        typing.push(searchTerm(v));
        local.setQuery(v);
    };
    const searchNow = (v: string) => {
        setText(v);
        typing.cancel();
        setTerm(searchTerm(v));
        local.searchNow(v);
    };
    // The words as they are when a result opens, so the callbacks stay the same while typing.
    const typedRef = useRef(typed);
    typedRef.current = typed;
    const openFound = useCallback((item: MetaPreview) => {
        rememberSearch(typedRef.current);
        openTitle(item);
    }, [openTitle]);

    useEffect(() => {
        if (!term) { return; }
        const abort = new AbortController();
        AddonService.search(term, r => setFound(withAnswer(term, r.row, 'error' in r ? { error: true } : { items: r.items })), abort.signal).catch(e => {
            if (!isAbortError(e)) { console.warn('[Addons] Search failed:', e); }
        });
        return () => abort.abort();
    }, [term]);

    const retry = (row: Row) => {
        const t = term;
        if (!t) { return; }
        setFound(f => {
            const rest = { ...f.rows };
            delete rest[rowId(row)];
            return { term: f.term, rows: rest };
        });
        AddonService.page(row, { search: t }).then(items => setFound(withAnswer(t, row, { items })), () => setFound(withAnswer(t, row, { error: true })));
    };

    const answers = found.term === term ? found.rows : {};
    const videos = typed ? local.results : [];
    const items: Item[] = [
        ...(term ? rows : [])
            .filter(r => { const l = answers[rowId(r)]; return !(l && 'items' in l && l.items.length === 0); })
            .map(row => ({ kind: 'row' as const, row })),
        ...(videos.length > 0 ? [{ kind: 'local' as const }, ...videos.map(video => ({ kind: 'video' as const, video }))] : []),
    ];
    // Addons still being unlocked have not answered either.
    const settled = active !== null && rows.every(r => answers[rowId(r)]) && !local.isPending;

    const openVideo = useCallback((video: VideoFile) => {
        rememberSearch(typedRef.current);
        NavigationService.handleVideoNavigation(navigation, video.path, {
            videoName: video.name, contentUri: video.uri, albumName: video.album, bucketId: video.bucketId,
            file: { size: video.size, width: video.width, height: video.height },
        });
    }, [navigation]);

    const renderItem = ({ item }: { item: Item }) => {
        if (item.kind === 'local') {
            return <View style={styles.local}><SectionTitle title={IS_TV ? 'On this TV' : 'On this phone'} /></View>;
        }
        if (item.kind === 'video') {
            const v = item.video;
            return (
                <View style={styles.video}>
                    <VideoRow
                        item={v}
                        path={v.path}
                        name={v.name}
                        meta={joinMeta(v.album, v.size > 0 && formatFileSize(v.size))}
                        duration={v.duration}
                        highlight={term ?? typed}
                        onPress={openVideo}
                        onMore={openVideo}
                    />
                </View>
            );
        }
        const l = answers[rowId(item.row)];
        const metas = l && 'items' in l ? l.items : [];
        return (
            <View style={styles.row}>
                <RowHeader title={item.row.catalog.name} addon={item.row.addonName} />
                {!l ? <SkeletonRow />
                    : 'error' in l ? <RowError onRetry={() => retry(item.row)} />
                    : <PosterRow items={metas} shape={tileShape(item.row.catalog.type, metas)} onPress={openFound} />}
            </View>
        );
    };

    return (
        <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top }]}>
            <View style={[styles.bar, IS_TV && styles.barTv]}>
                {!IS_TV && <IconButton icon="arrow-left" onPress={navigation.goBack} accessibilityLabel="Back" />}
                <View style={[styles.field, { backgroundColor: focusColors(colors, fieldFocused).fill ?? colors.cardElevated }]}>
                    <Feather name="search" size={18} color={focusColors(colors, fieldFocused).textSecondary} />
                    <TextInput
                        ref={inputRef}
                        // With words sent on, the results show first, not the keyboard over them.
                        autoFocus={!IS_TV && !carried}
                        onFocus={IS_TV ? () => setFieldFocused(true) : undefined}
                        onBlur={IS_TV ? () => setFieldFocused(false) : undefined}
                        style={[type.body, styles.input, { color: focusColors(colors, fieldFocused).text }]}
                        placeholder="Search films and shows"
                        placeholderTextColor={fieldFocused ? colors.onPrimaryMuted : colors.textTertiary}
                        selectionColor={colors.primary}
                        value={text}
                        onChangeText={onChange}
                        onSubmitEditing={() => rememberSearch(text)}
                        autoCorrect={false}
                        returnKeyType="search"
                        accessibilityLabel="Search films and shows"
                    />
                    {text.length > 0 && (
                        <IconButton icon="x" iconSize={18} color={colors.textSecondary} onPress={() => searchNow('')} accessibilityLabel="Clear search" />
                    )}
                </View>
            </View>
            {!typed ? (
                <RecentSearches onPick={searchNow} onLeave={() => tvFocus(inputRef)} />
            ) : term && settled && items.length === 0 ? (
                // No "Search all videos" here: this search has already looked through them.
                noFilmSearch ? noFilmSearchState : <NothingFound query={term} />
            ) : (
                <FlashList
                    data={items}
                    keyExtractor={i => (i.kind === 'row' ? rowId(i.row) : i.kind === 'local' ? 'local' : i.video.path)}
                    getItemType={i => i.kind}
                    renderItem={renderItem}
                    extraData={answers}
                    contentContainerStyle={{ paddingBottom: metrics.space.xxl + insets.bottom + metrics.overscanY }}
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                    ListFooterComponent={noFilmSearch && term ? <View style={styles.hint}>{noFilmSearchState}</View> : null}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    bar: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.xs, padding: metrics.space.sm },
    barTv: { paddingHorizontal: metrics.gutter, paddingTop: metrics.space.sm + metrics.overscanY },
    field: {
        flex: 1, flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm,
        height: 48, paddingLeft: metrics.space.lg, paddingRight: metrics.space.xs, borderRadius: metrics.radius.pill,
    },
    input: { flex: 1, padding: 0 },
    row: { gap: metrics.space.sm, paddingTop: metrics.space.md },
    local: { paddingHorizontal: metrics.gutter, paddingTop: metrics.space.lg },
    video: { paddingHorizontal: metrics.gutter - metrics.space.sm },
    hint: { paddingTop: metrics.space.xxl },
});

// Discover (docs/addons.md S4, S8): rows from the user's addons, type chips, search, See all.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from '@react-native-vector-icons/feather';
import { Chip, Touchable } from '@/components/ui';
import { EmptyState, ListHeader, joinMeta, timeLabel } from '@/components/VideoRow';
import { PosterRow, RowError, RowHeader, SkeletonRow, useOpenTitle } from '@/components/addons/Posters';
import { useTheme } from '@/hooks/useTheme';
import { AddonService } from '@/services/addons/AddonService';
import { rowId, tileShape, typeChips } from '@/services/addons/discover';
import { continueWatching } from '@/services/addons/play';
import { discoverRows } from '@/services/addons/route';
import { NavigationService } from '@/services/NavigationService';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';
import type { MetaPreview, Row } from '@/services/addons/types';
import { useActiveAddons } from '@/store/addonStore';
import { metrics, type } from '@/theme/theme';
import type { RootStackParamList } from '@/types';
import { isAbortError } from '@/utils/network';

type Nav = NativeStackNavigationProp<RootStackParamList>;
/** A row's first page: items, or it didn't answer. Absent while loading. */
type Loaded = { items: MetaPreview[] } | { error: true };

export default function DiscoverScreen() {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const navigation = useNavigation<Nav>();
    const openTitle = useOpenTitle();
    const active = useActiveAddons();
    const rows = useMemo(() => active && discoverRows(active), [active]);
    const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
    const [kind, setKind] = useState<string | null>(null);
    const asked = useRef(new Set<string>());
    const history = useVideoHistoryStore(s => s.history);
    // Continue watching (8.4): addon titles from history, newest first, saved ones too.
    const resume = useMemo(() => continueWatching([...history.values()]), [history]);
    const resumeItems = useMemo(() => resume.map((e): MetaPreview => {
        const a = e.addon!;
        return {
            id: a.metaId, type: a.type, name: a.title, poster: a.poster, posterShape: 'poster', genres: [],
            releaseInfo: joinMeta(a.episode !== undefined && `S${a.season ?? 1} E${a.episode}`, timeLabel(e.duration, e.lastPausedPosition)) || undefined,
        };
    }), [resume]);
    const openResume = useCallback((item: MetaPreview) => {
        const e = resume.find(x => x.addon!.metaId === item.id && x.addon!.type === item.type);
        if (e) { NavigationService.handleVideoNavigation(navigation, e.videoPath); }
    }, [resume, navigation]);
    const abort = useRef(new AbortController());

    // At most once a day per addon; a changed manifest updates the rows through the store.
    useFocusEffect(useCallback(() => { AddonService.refreshManifests().catch(() => {}); }, []));
    useEffect(() => () => abort.current.abort(), []);

    const load = useCallback((row: Row) => {
        const id = rowId(row);
        asked.current.add(id);
        const signal = abort.current.signal;
        AddonService.page(row, {}, signal).then(
            items => setLoaded(l => ({ ...l, [id]: { items } })),
            e => {
                if (isAbortError(e) || signal.aborted) { return; }
                setLoaded(l => ({ ...l, [id]: { error: true } }));
            },
        );
    }, []);

    // Every row's first page at once (cached by the engine, 5.6); the list draws only the rows near
    // the screen, so posters are loaded for about as many rows as fit (7.5).
    useEffect(() => {
        rows?.filter(r => !asked.current.has(rowId(r))).forEach(load);
    }, [rows, load]);

    const retry = useCallback((row: Row) => {
        setLoaded(l => {
            const next = { ...l };
            delete next[rowId(row)];
            return next;
        });
        load(row);
    }, [load]);

    const chips = useMemo(() => typeChips(rows ?? []), [rows]);
    // A type that's gone (its addon switched off) falls back to All.
    const shownType = chips.some(c => c.key === kind) ? kind : null;
    // Rows that answered with nothing are left out; loading and failed rows stay.
    const shown = useMemo(() => (rows ?? []).filter(r => {
        const l = loaded[rowId(r)];
        return (!shownType || r.catalog.type === shownType) && !(l && 'items' in l && l.items.length === 0);
    }), [rows, loaded, shownType]);
    const settled = rows !== null && rows.every(r => loaded[rowId(r)]);
    const nothing = settled && !rows.some(r => {
        const l = loaded[rowId(r)];
        return 'items' in l && l.items.length > 0;
    });

    const renderRow = useCallback(({ item: row }: { item: Row }) => {
        const l = loaded[rowId(row)];
        const items = l && 'items' in l ? l.items : [];
        return (
            <View style={styles.row}>
                <RowHeader
                    title={row.catalog.name}
                    addon={row.addonName}
                    onSeeAll={items.length > 0 ? () => navigation.navigate('Catalog', { row }) : undefined}
                />
                {!l ? <SkeletonRow shape={row.catalog.type === 'tv' ? 'square' : 'poster'} />
                    : 'error' in l ? <RowError onRetry={() => retry(row)} />
                    : <PosterRow items={items} shape={tileShape(row.catalog.type, items)} onPress={openTitle} />}
            </View>
        );
    }, [loaded, navigation, retry, openTitle]);

    const header = (
        <View style={styles.top}>
            <Touchable
                onPress={() => navigation.navigate('DiscoverSearch')}
                scaleTo={0.98}
                accessibilityLabel="Search films and shows"
                style={[styles.search, { backgroundColor: colors.cardElevated }]}
            >
                <Feather name="search" size={18} color={colors.textSecondary} />
                <Text style={[type.body, { color: colors.textTertiary }]}>Search films and shows</Text>
            </Touchable>
            {chips.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chips}>
                    {chips.map(c => <Chip key={c.label} label={c.label} selected={shownType === c.key} onPress={() => setKind(c.key)} />)}
                </ScrollView>
            )}
            {resumeItems.length > 0 && (
                <View style={styles.row}>
                    <RowHeader title="Continue watching" />
                    <PosterRow items={resumeItems} shape="poster" onPress={openResume} />
                </View>
            )}
        </View>
    );

    return (
        <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top }]}>
            <ListHeader title="Discover" />
            {nothing ? (
                <EmptyState
                    icon="compass"
                    text="Your addons have nothing to show right now"
                    action="Manage addons"
                    onAction={() => navigation.navigate('Addons')}
                />
            ) : (
                <FlashList
                    data={rows === null ? [] : shown}
                    keyExtractor={rowId}
                    renderItem={renderRow}
                    extraData={loaded}
                    ListHeaderComponent={header}
                    ListEmptyComponent={rows === null ? <SkeletonRow /> : null}
                    contentContainerStyle={{ paddingBottom: metrics.space.xxl + metrics.overscanY }}
                    showsVerticalScrollIndicator={false}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    top: { gap: metrics.space.md, paddingBottom: metrics.space.lg },
    search: {
        flexDirection: 'row', alignItems: 'center', gap: metrics.space.md,
        height: 48, marginHorizontal: metrics.gutter, paddingHorizontal: metrics.space.lg,
        borderRadius: metrics.radius.pill,
    },
    chipScroll: { flexGrow: 0 },
    chips: { gap: metrics.space.sm, paddingHorizontal: metrics.gutter },
    row: { gap: metrics.space.sm, paddingBottom: metrics.space.xl },
});

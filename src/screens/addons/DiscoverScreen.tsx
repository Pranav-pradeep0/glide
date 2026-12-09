// Discover (docs/addons.md S4, S8): rows from the user's addons, type chips, search, See all. On TV
// the focused poster's details sit above the rows.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from '@react-native-vector-icons/feather';
import { Chip, CHOOSE_WAIT_MS, focusColors, Touchable } from '@/components/ui';
import { EmptyState, ListHeader, joinMeta, timeLabel } from '@/components/VideoRow';
import { PosterRow, RowError, RowHeader, SkeletonRow, useOpenTitle } from '@/components/addons/Posters';
import { useTheme } from '@/hooks/useTheme';
import { AddonService } from '@/services/addons/AddonService';
import { typeLabel } from '@/services/addons/parse';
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
import { IS_TV } from '@/utils/tv';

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
    // TV (S8): the poster the D-pad is on; it stays shown while focus is on a button or chip.
    const [spot, setSpot] = useState<MetaPreview | null>(null);
    const onFocusItem = IS_TV ? setSpot : undefined;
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
    // The type chip narrows Continue watching too: Series shows no films.
    const resumeShown = useMemo(() => resumeItems.filter(i => !shownType || i.type === shownType), [resumeItems, shownType]);
    // Rows that answered with nothing are left out; loading and failed rows stay.
    const shown = useMemo(() => (rows ?? []).filter(r => {
        const l = loaded[rowId(r)];
        return (!shownType || r.catalog.type === shownType) && !(l && 'items' in l && l.items.length === 0);
    }), [rows, loaded, shownType]);
    const firstItem = useMemo(() => {
        for (const r of shown) {
            const l = loaded[rowId(r)];
            if (l && 'items' in l && l.items.length) { return l.items[0]; }
        }
        return null;
    }, [shown, loaded]);
    const settled = rows !== null && rows.every(r => loaded[rowId(r)]);
    const nothing = settled && !rows.some(r => {
        const l = loaded[rowId(r)];
        return 'items' in l && l.items.length > 0;
    });

    // One addon: its name under every row says nothing.
    const oneAddon = new Set((rows ?? []).map(r => r.addonId)).size <= 1;
    const renderRow = useCallback(({ item: row }: { item: Row }) => {
        const l = loaded[rowId(row)];
        const items = l && 'items' in l ? l.items : [];
        return (
            <View style={styles.row}>
                <RowHeader
                    title={row.catalog.name}
                    addon={oneAddon ? undefined : row.addonName}
                    onSeeAll={items.length > 0 ? () => navigation.navigate('Catalog', { row }) : undefined}
                />
                {!l ? <SkeletonRow shape={row.catalog.type === 'tv' ? 'square' : 'poster'} />
                    : 'error' in l ? <RowError onRetry={() => retry(row)} />
                    : <PosterRow items={items} shape={tileShape(row.catalog.type, items)} onPress={openTitle} onFocusItem={onFocusItem} />}
            </View>
        );
    }, [loaded, navigation, retry, openTitle, onFocusItem, oneAddon]);

    const search = (
        <Touchable
            onPress={() => navigation.navigate('DiscoverSearch')}
            scaleTo={IS_TV ? 1 : 0.98}
            accessibilityLabel="Search films and shows"
            style={[IS_TV ? styles.searchTv : styles.search, { backgroundColor: colors.cardElevated }]}
        >
            {tvFocused => (<>
                <Feather name="search" size={18} color={focusColors(colors, tvFocused).textSecondary} />
                <Text style={[type.body, { color: tvFocused ? colors.onPrimary : colors.textTertiary }]}>{IS_TV ? 'Search' : 'Search films and shows'}</Text>
            </>)}
        </Touchable>
    );
    // TV: a small Search button at the left, right above the rows: Up from a poster reaches it (on
    // the right, beside the title, the side rail was nearer and took the focus). Small, so the
    // first row fits on screen (docs/ux-overhaul.md §12.6).
    const header = (
        <View style={styles.top}>
            {search}
            {chips.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chips}>
                    {chips.map(c => <Chip key={c.label} label={c.label} selected={shownType === c.key} onPress={() => setKind(c.key)} chooseOnFocus={CHOOSE_WAIT_MS} />)}
                </ScrollView>
            )}
            {resumeShown.length > 0 && (
                <View style={styles.row}>
                    <RowHeader title="Continue watching" />
                    <PosterRow items={resumeShown} shape="poster" onPress={openResume} onFocusItem={onFocusItem} />
                </View>
            )}
        </View>
    );

    return (
        <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top }]}>
            <ListHeader title="Discover" />
            {/* Before the D-pad reaches a poster: the first one, so the band is never empty. */}
            {IS_TV && !nothing && <Spotlight item={spot ?? resumeShown[0] ?? firstItem} />}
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
                    // Room above the first item for its focus ring, which the list would clip.
                    contentContainerStyle={styles.list}
                    showsVerticalScrollIndicator={false}
                />
            )}
        </View>
    );
}

// One line of plot: with two, the first row was 18 dp too tall for the screen, so focusing it on
// open scrolled the list and cut Search off at the top. Part 6 of the board redoes this band.
const SPOT_LINES = 1;
const SPOT_H = (type.heading.lineHeight ?? 24) + (type.caption.lineHeight ?? 16) + (type.body.lineHeight ?? 20) * SPOT_LINES + metrics.space.xs * 2;

/** TV (S8): the focused poster's name, year · type · genres · rating and plot; a fixed height, so the rows don't jump. */
function Spotlight({ item }: { item: MetaPreview | null }) {
    const { colors } = useTheme();
    const info = item && joinMeta(item.releaseInfo, typeLabel(item.type), item.genres.slice(0, 3).join(', '), item.imdbRating && `★ ${item.imdbRating}`);
    return (
        <View style={styles.spot} accessibilityLiveRegion="polite">
            {item && <>
                <Text style={[type.heading, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
                {!!info && <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>{info}</Text>}
                {!!item.description && <Text style={[type.body, { color: colors.textSecondary }]} numberOfLines={SPOT_LINES}>{item.description}</Text>}
            </>}
        </View>
    );
}

const styles = StyleSheet.create({
    spot: { height: SPOT_H, gap: metrics.space.xs, paddingHorizontal: metrics.gutter, maxWidth: '70%', overflow: 'hidden' },
    flex: { flex: 1 },
    top: { gap: metrics.space.md, paddingBottom: metrics.space.lg },
    search: {
        flexDirection: 'row', alignItems: 'center', gap: metrics.space.md,
        height: 48, marginHorizontal: metrics.gutter, paddingHorizontal: metrics.space.lg,
        borderRadius: metrics.radius.pill,
    },
    searchTv: {
        alignSelf: 'flex-start', marginLeft: metrics.gutter,
        flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm,
        height: 40, paddingHorizontal: metrics.space.lg, borderRadius: metrics.radius.pill,
    },
    list: { paddingTop: IS_TV ? metrics.space.sm : 0, paddingBottom: metrics.space.xxl + metrics.overscanY },
    chipScroll: { flexGrow: 0 },
    chips: { gap: metrics.space.sm, paddingHorizontal: metrics.gutter },
    row: { gap: metrics.space.sm, paddingBottom: metrics.space.xl },
});

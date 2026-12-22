// Discover (docs/addons.md S4, S8): rows from the user's addons, type chips, search, See all. On TV
// the focused poster's details sit above the rows.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Chip, IconButton, Touchable } from '@/components/ui';
import Feather from '@react-native-vector-icons/feather';
import { EmptyState, ListHeader, joinMeta, progressOf, timeLabel } from '@/components/VideoRow';
import { DiscoverHero, FEATURED, HERO_RATIO, TvDiscoverHero, STILL_TOP, TvSelectedTop, selectedOf, type TvSelected } from '@/components/addons/DiscoverHero';
import { ContinueRow, TvRowBox, type ContinueItem } from '@/components/ContinueRow';
import { runtimeOf } from '@/components/addons/TvSeries';
import { TvDiscoverWheel } from '@/components/addons/TvDiscoverWheel';
import { DiscoverLayoutCard, type DiscoverLayout } from '@/components/addons/DiscoverLayoutPick';
import { confirmRemove, VideoOptionsBottomSheet } from '@/components/VideoOptionsBottomSheet';
import { minutesLeft } from '@/utils/playbackResume';
import { PosterRow, RowError, RowHeader, SkeletonRow, SkeletonRows, useOpenTitle } from '@/components/addons/Posters';
import { useTheme } from '@/hooks/useTheme';
import { AddonService, type Pager } from '@/services/addons/AddonService';
import { typeLabel } from '@/services/addons/parse';
import { rowId, tileShape, typeChips } from '@/services/addons/discover';
import { continueWatching } from '@/services/addons/play';
import { discoverRows } from '@/services/addons/route';
import { NavigationService } from '@/services/NavigationService';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';
import type { MetaPreview, Row } from '@/services/addons/types';
import { useAppStore } from '@/store/appStore';
import { useActiveAddons } from '@/store/addonStore';
import { metrics, type } from '@/theme/theme';
import type { RootStackParamList } from '@/types';
import { isAbortError } from '@/utils/network';
import { IS_TV } from '@/utils/tv';
import { useTvFocusGroup } from '@/hooks/video-player/useTvRemote';

type Nav = NativeStackNavigationProp<RootStackParamList>;
const FIRST_PAGES_AT_ONCE = 3;
/** A row's first page: items, or it didn't answer. Absent while loading. */
const NO_ITEMS: MetaPreview[] = [];
type Loaded = { items: MetaPreview[]; ended?: boolean } | { error: true };

export default function DiscoverScreen() {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const navigation = useNavigation<Nav>();
    const openTitle = useOpenTitle();
    const layout = useAppStore(s => s.settings.discoverLayout);
    const layoutAsked = useAppStore(s => s.settings.discoverLayoutAsked);
    const updateSettings = useAppStore(s => s.updateSettings);
    const pickLayout = useCallback((discoverLayout: DiscoverLayout) => updateSettings({ discoverLayout, discoverLayoutAsked: true }), [updateSettings]);
    const active = useActiveAddons();
    const rows = useMemo(() => active && discoverRows(active), [active]);
    const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
    const loadedNow = useRef(loaded);
    loadedNow.current = loaded;
    const [kind, setKind] = useState<string | null>(null);
    // TV: where the remote is. The featured titles at the top move on unless it is down in the
    // rows; from Continue watching down the still top shows the selected title instead.
    const [zone, setZone] = useState<'top' | 'hero' | 'rows'>('top');
    // Phone: the featured block is scrolled out of view (set only when it crosses its height).
    const [heroGone, setHeroGone] = useState(false);
    const heroHeight = Math.round(useWindowDimensions().width * HERO_RATIO);
    // The still top mounts as the remote comes down, after the first focus: it starts from the last one.
    const selected = useRef<TvSelected | null>(null);
    const setTop = useRef<(s: TvSelected) => void>(() => {});
    // The words follow a moment later: the focus look draws first. Moves in quick succession (a held key) change
    // them only once the remote rests, so the row has the time to itself (owner, 2026-12-22).
    const topTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const topAt = useRef(0);
    const select = useRef((s: TvSelected) => {
        selected.current = s;
        const quick = Date.now() - topAt.current < 300;
        topAt.current = Date.now();
        clearTimeout(topTimer.current);
        topTimer.current = setTimeout(() => { if (selected.current) { setTop.current(selected.current); } }, quick ? 250 : 60);
    });
    useEffect(() => () => clearTimeout(topTimer.current), []);
    const bindSelect = useCallback((set: (s: TvSelected) => void) => {
        setTop.current = set;
        if (selected.current) { set(selected.current); }
    }, []);
    const onFocusItem = useMemo(() => (IS_TV ? (item: MetaPreview) => {
        setZone('rows');
        select.current(selectedOf(item));
    } : undefined), []);
    // TV: a focused row moves up to sit under what's above it (board: its title 150 dp down), so the
    // row and the name under its focused poster are always whole.
    const tvList = useRef<React.ComponentRef<typeof FlashList<Row>>>(null);
    const asked = useRef(new Set<string>());
    const history = useVideoHistoryStore(s => s.history);
    // A Continue watching card's More (phone: on the picture; TV: hold OK): Start over, Mark as watched, Remove.
    const [moreKey, setMoreKey] = useState<string | null>(null);
    const moreEntry = moreKey ? history.get(moreKey) ?? null : null;
    const moreSheet = (
        <VideoOptionsBottomSheet
            visible={!!moreEntry}
            video={moreEntry}
            onClose={() => setMoreKey(null)}
            onPlay={() => moreEntry && NavigationService.handleVideoNavigation(navigation, moreEntry.videoPath)}
            onStartOver={() => moreEntry && NavigationService.handleVideoNavigation(navigation, moreEntry.videoPath, { startOver: true })}
            onClearHistory={() => moreEntry && confirmRemove(moreEntry.videoPath, moreEntry.videoName)}
        />
    );
    // Continue watching (8.4): addon titles from history, newest first, saved ones too.
    const resume = useMemo(() => continueWatching([...history.values()]), [history]);
    const resumeItems = useMemo(() => resume.map((e): MetaPreview => {
        const a = e.addon!;
        return {
            id: a.metaId, type: a.type, name: a.title, poster: a.poster, background: a.background, posterShape: 'poster', genres: [],
            releaseInfo: joinMeta(a.episode !== undefined && `S${a.season ?? 1} E${a.episode}`, timeLabel(e.duration, e.lastPausedPosition)) || undefined,
        };
    }), [resume]);
    const openResume = useCallback((key: string) => NavigationService.handleVideoNavigation(navigation, key), [navigation]);
    // TV: a Continue watching card in the still top: year, genre, length and story from the same
    // title in a row if one has it (nothing new to load), then time left in place of the rating.
    const onResumeFocus = useCallback((key: string) => {
        setZone('rows');
        const item = resumeItems[resume.findIndex(e => e.videoPath === key)];
        if (!item) { return; }
        let found: MetaPreview | undefined;
        for (const l of Object.values(loadedNow.current)) {
            found = 'items' in l ? l.items.find(i => i.id === item.id && i.type === item.type) : undefined;
            if (found) { break; }
        }
        select.current({
            name: item.name, story: found?.description, picture: item.background ?? item.poster,
            info: joinMeta(found?.releaseInfo, found?.genres[0] ?? typeLabel(item.type), found && runtimeOf(found), item.releaseInfo),
        });
    }, [resume, resumeItems]);
    const abort = useRef(new AbortController());

    // At most once a day per addon; a changed manifest updates the rows through the store.
    useFocusEffect(useCallback(() => { AddonService.refreshManifests().catch(() => {}); }, []));
    useEffect(() => () => abort.current.abort(), []);

    // Each row pages on as the remote or a swipe nears its end (as See all does).
    const pagers = useRef(new Map<string, Pager>());
    const fetching = useRef(new Set<string>());
    const fetchPage = useCallback((row: Row, done?: () => void) => {
        const id = rowId(row);
        const pager = pagers.current.get(id);
        if (!pager || fetching.current.has(id)) { done?.(); return; }
        fetching.current.add(id);
        const signal = abort.current.signal;
        pager.next(signal).then(
            items => {
                fetching.current.delete(id);
                done?.();
                if (pagers.current.get(id) !== pager) { return; }
                setLoaded(l => {
                    const had = l[id] && 'items' in l[id] ? l[id].items : [];
                    return { ...l, [id]: { items: items ? [...had, ...items] : had, ended: !items } };
                });
            },
            e => {
                fetching.current.delete(id);
                done?.();
                if (isAbortError(e) || signal.aborted || pagers.current.get(id) !== pager) { return; }
                // A later page that failed: the row keeps what it has, and tries again at its end.
                setLoaded(l => (l[id] && 'items' in l[id] && l[id].items.length > 0 ? l : { ...l, [id]: { error: true } }));
            },
        );
    }, []);
    // First pages go a few at a time, top rows first: all at once parsed ~16 big answers in one
    // burst and froze the TV's JS thread for over a second.
    const queue = useRef<Row[]>([]);
    const inflight = useRef(0);
    const pump = useCallback(() => {
        while (inflight.current < FIRST_PAGES_AT_ONCE && queue.current.length && !abort.current.signal.aborted) {
            inflight.current += 1;
            fetchPage(queue.current.shift()!, () => { inflight.current -= 1; pump(); });
        }
    }, [fetchPage]);
    const load = useCallback((row: Row) => {
        asked.current.add(rowId(row));
        pagers.current.set(rowId(row), AddonService.pager(row));
        queue.current.push(row);
        pump();
    }, [pump]);
    const more = useCallback((row: Row) => {
        const l = loadedNow.current[rowId(row)];
        if (l && 'items' in l && !l.ended) { fetchPage(row); }
    }, [fetchPage]);

    // Every row's first page, a few at a time (cached by the engine, 5.6); the list draws only the rows near
    // the screen, so posters are loaded for about as many rows as fit (7.5).
    useEffect(() => {
        rows?.filter(r => !asked.current.has(rowId(r))).forEach(load);
    }, [rows, load]);

    const retry = useCallback((row: Row) => {
        AddonService.retryAddon(row.addonId);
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
    const cards = useMemo(() => resume.filter(e => !shownType || e.addon!.type === shownType).map((e): ContinueItem => {
        const a = e.addon!;
        return {
            key: e.videoPath, name: a.title, picture: a.background ?? a.poster,
            line: joinMeta(a.episode !== undefined && `S${a.season ?? 1} E${a.episode}`, minutesLeft(e.lastPausedPosition, e.duration)),
            progress: progressOf(e.duration, e.lastPausedPosition),
        };
    }), [resume, shownType]);
    // Rows that answered with nothing are left out; loading and failed rows stay.
    const shown = useMemo(() => (rows ?? []).filter(r => {
        const l = loaded[rowId(r)];
        return (!shownType || r.catalog.type === shownType) && !(l && 'items' in l && l.items.length === 0);
    }), [rows, loaded, shownType]);
    // The featured titles: the first row with any, in order. A row above still loading: null (wait),
    // so the top doesn't show a later row's titles and then switch when it answers (a flash).
    const firstRowItems = useMemo(() => {
        if (rows === null) { return null; }
        for (const r of shown) {
            const l = loaded[rowId(r)];
            if (!l) { return null; }
            if ('items' in l && l.items.length) { return l.items; }
        }
        return [];
    }, [rows, shown, loaded]);
    const settled = rows !== null && rows.every(r => loaded[rowId(r)]);
    const noRows = settled && !rows.some(r => {
        const l = loaded[rowId(r)];
        return 'items' in l && l.items.length > 0;
    });
    // Empty rows alone don't empty the page: Continue watching (and Search) stay, the note under them.
    const nothing = noRows && resumeItems.length === 0;

    // One addon: its name under every row says nothing.
    const oneAddon = new Set((rows ?? []).map(r => r.addonId)).size <= 1;
    // Two rows with one name (an addon's "Netflix" films and series): each says its type too.
    const sharedNames = useMemo(() => {
        const names = (rows ?? []).map(r => r.catalog.name);
        return new Set(names.filter((n, i) => names.indexOf(n) !== i));
    }, [rows]);
    // A load re-renders only the row whose entry changed (the others get equal props and bail out).
    const renderRow = useCallback(({ item: row }: { item: Row }) => (
        <DiscoverRow
            row={row}
            l={loaded[rowId(row)]}
            sharedNames={sharedNames}
            oneAddon={oneAddon}
            navigation={navigation}
            retry={retry}
            openTitle={openTitle}
            onFocusItem={onFocusItem}
            more={more}
        />
    ), [loaded, navigation, retry, openTitle, onFocusItem, oneAddon, sharedNames, more]);

    // TV: the page is scrolled by the remote's row moves (TvRemoteModule.place); the top scrolls back here.
    const toTop = () => tvList.current?.scrollToOffset({ offset: 0, animated: true });
    const resumeRow = <ContinueRow items={cards} onOpen={openResume} onMore={setMoreKey} onFocusItem={onResumeFocus} />;
    const empty = (
        <EmptyState
            icon="compass"
            text="Your addons have nothing to show right now"
            action="Manage addons"
            onAction={() => navigation.navigate('Addons')}
        />
    );

    // No addons yet (board 3 tv/phone-firstrun): one screen, one main button.
    if (active && active.length === 0) {
        return (
            <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top }]}>
                {!IS_TV && <ListHeader title="Discover" />}
                <View style={styles.firstRun}>
                    <Feather name="compass" size={40} color={colors.textSecondary} />
                    <Text style={[styles.firstTitle, { color: colors.text }]} accessibilityRole="header">Discover films and shows</Text>
                    <Text style={[type.body, styles.center, { color: colors.textSecondary }]}>Add addons to browse and play films, shows and subtitles from services you choose.</Text>
                    <View style={IS_TV ? styles.firstButtonsTv : styles.firstButtons}>
                        <Button label="Add addon" variant="primary" size="lg" block={!IS_TV} preferFocus onPress={() => navigation.navigate('Addons', { add: true })} />
                        <Button label="Learn more" variant={IS_TV ? 'secondary' : 'ghost'} size="lg" block={!IS_TV} onPress={() => navigation.navigate('Addons')} />
                    </View>
                    <Text style={[type.caption, styles.center, styles.firstNote, { color: colors.textTertiary }]}>You can hide Discover in Settings › Addons.</Text>
                </View>
            </View>
        );
    }

    // Still loading (null): the top keeps its full size, empty, so nothing under it jumps when it fills.
    const featured = firstRowItems?.slice(0, FEATURED) ?? [];
    const hasTop = firstRowItems === null || featured.length > 0;
    const play = (item: MetaPreview) => {
        navigation.navigate('Title', { type: item.type, id: item.id, preview: item });
        navigation.navigate('VideoPlayer', { videoPath: '', videoName: item.name, find: { type: item.type, id: item.id, videoId: '', preview: item } });
    };

    // TV (board 3, "TV Discover like the phone", owner 2026-12-10): the first row's titles one at a
    // time at the top, Search and the type chips above them, then Continue watching, then the rows.
    // It all scrolls: going down moves the top away.
    if (IS_TV) {
        const wheel = layout === 'wheel' && shown.length > 0;
        const chipLine = <TvTypeBar types={chips} value={shownType} onPick={setKind} onSearch={() => navigation.navigate('DiscoverSearch')} onFocus={() => { setZone('top'); toTop(); }} />;
        const still = zone === 'rows' && !wheel;
        return (
            <View style={[styles.flex, { backgroundColor: colors.background }]}>
                {still && <TvSelectedTop bind={bindSelect} />}
                {nothing ? <View style={styles.flex}>{chipLine}{empty}</View> : wheel ? (
                    <TvDiscoverWheel
                        rows={shown}
                        type={shownType}
                        itemsOf={row => { const l = loaded[rowId(row)]; return l && 'items' in l ? l.items : NO_ITEMS; }}
                        nameOf={row => joinMeta(row.catalog.name, sharedNames.has(row.catalog.name) && typeLabel(row.catalog.type))}
                        onOpen={openTitle}
                        onEnd={more}
                        chips={chipLine}
                    />
                ) : (
                    // Over the still top's picture, but cut off under its words. The list itself keeps its place and size.
                    <View style={[styles.rowsBox, still && styles.rowsCut]}><View style={[styles.rowsIn, still && styles.rowsInCut]}><FlashList
                        ref={tvList}
                        scrollsChildToFocus={false}
                        // The page is scrolled to the focused row; FlashList's own keeping-in-place moved it off.
                        maintainVisibleContentPosition={{ disabled: true }}
                        data={rows === null ? [] : shown}
                        keyExtractor={rowId}
                        renderItem={renderRow}
                        extraData={loaded}
                        ListHeaderComponent={
                            <View style={styles.top}>
                                {hasTop
                                    ? <TvDiscoverHero items={featured} chips={chipLine} paused={zone === 'rows'} covered={zone === 'rows'} onPlay={play} onDetails={openTitle} onButtonFocus={() => { setZone('hero'); toTop(); }} />
                                    : chipLine}
                                {resumeRow}
                            </View>
                        }
                        ListEmptyComponent={rows === null ? <SkeletonRows bare /> : noRows ? empty : null}
                        contentContainerStyle={[styles.list, styles.listTv]}
                        showsVerticalScrollIndicator={false}
                    /></View></View>
                )}
                {moreSheet}
                {!layoutAsked && !nothing && featured.length > 0 && <DiscoverLayoutCard onPick={pickLayout} />}
            </View>
        );
    }

    // Phone (board 3 phone-discover): the featured titles at the top, Continue watching as wide
    // cards, then the rows.
    const header = (
        <View style={styles.top}>
            {hasTop
                ? <DiscoverHero items={featured} offScreen={heroGone} onSearch={() => navigation.navigate('DiscoverSearch')} onPlay={play} onDetails={openTitle} />
                : (
                    <View style={{ paddingTop: insets.top }}>
                        <ListHeader title="Discover">
                            <IconButton icon="search" iconSize={20} onPress={() => navigation.navigate('DiscoverSearch')} accessibilityLabel="Search films and shows" />
                        </ListHeader>
                    </View>
                )}
            {/* Under the picture, not over it: there they covered faces (owner, 2026-12-09). */}
            {chips.length > 1 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, styles.chipsCentred]}>
                    {chips.map(c => <Chip key={c.label} label={c.label} selected={shownType === c.key} onPress={() => setKind(c.key)} />)}
                </ScrollView>
            )}
            <ContinueRow items={cards} onOpen={openResume} onMore={setMoreKey} />
        </View>
    );

    return (
        <View style={[styles.flex, { backgroundColor: colors.background }]}>
            {nothing ? <View style={[styles.flex, { paddingTop: insets.top }]}><ListHeader title="Discover" />{empty}</View> : (
                <FlashList
                    data={rows === null ? [] : shown}
                    keyExtractor={rowId}
                    renderItem={renderRow}
                    extraData={loaded}
                    ListHeaderComponent={header}
                    ListEmptyComponent={rows === null ? <SkeletonRows bare /> : noRows ? empty : null}
                    contentContainerStyle={styles.list}
                    showsVerticalScrollIndicator={false}
                    onScroll={e => setHeroGone(e.nativeEvent.contentOffset.y > heroHeight)}
                    scrollEventThrottle={100}
                />
            )}
            {moreSheet}
        </View>
    );
}

const DiscoverRow = React.memo(function DiscoverRow({ row, l, sharedNames, oneAddon, navigation, retry, openTitle, onFocusItem, more }: {
    row: Row;
    l: Loaded | undefined;
    sharedNames: Set<string>;
    oneAddon: boolean;
    navigation: Nav;
    retry: (row: Row) => void;
    openTitle: ReturnType<typeof useOpenTitle>;
    onFocusItem: ((item: MetaPreview) => void) | undefined;
    more: (row: Row) => void;
}) {
    const items = l && 'items' in l ? l.items : NO_ITEMS;
    return (
        <TvRowBox posters={`${rowId(row)}:${items.length > 0}`}>
            <RowHeader
                title={row.catalog.name}
                addon={joinMeta(sharedNames.has(row.catalog.name) && typeLabel(row.catalog.type), !oneAddon && row.addonName) || undefined}
                onSeeAll={items.length > 0 ? () => navigation.navigate('Catalog', { row }) : undefined}
            />
            {!l ? <SkeletonRow shape={row.catalog.type === 'tv' ? 'square' : 'poster'} bare />
                : 'error' in l ? <RowError onRetry={() => retry(row)} />
                : <PosterRow items={items} shape={tileShape(row.catalog.type, items)} onPress={openTitle} onEndReached={() => more(row)} hasMore={!('error' in l) && !l.ended} onFocusItem={onFocusItem} bare />}
        </TvRowBox>
    );
});

/** The rest before the type the remote is on is shown: passing over one doesn't load its page. */
const PICK_MS = 250;
const SEARCH = 'search';

/**
 * TV: Search and the types over the picture (board "Glide TV polish", owner 2026-12-22): plain words and one
 * line under one of them, never a fill. The line goes with the remote, and the type under it is shown after a
 * short rest (or OK). Coming in lands on the type shown, so passing through changes nothing.
 */
function TvTypeBar({ types, value, onPick, onSearch, onFocus }: {
    types: ReturnType<typeof typeChips>; value: string | null; onPick: (type: string | null) => void; onSearch: () => void; onFocus: () => void;
}) {
    // Where the line is: ahead of `value` while the remote moves.
    const [at, setAt] = useState(value);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => setAt(value), [value]);
    useEffect(() => () => clearTimeout(timer.current), []);
    const bar = useRef<React.ComponentRef<typeof View>>(null);
    // Each type keeps its own ref for good: Touchable's animated view forwards only the one it mounted with.
    const tabs = useRef(new Map<string | null, React.ComponentRef<typeof View> | null>());
    const shown = useRef<React.ComponentRef<typeof View>>(null);
    useLayoutEffect(() => { shown.current = tabs.current.get(value) ?? null; }, [value, types]);
    useTvFocusGroup(bar, shown, { enterFrom: ['up', 'left', 'right'], trap: [] }, `${value} ${types.length}`);
    const go = (to: string | null, wait: number) => {
        clearTimeout(timer.current);
        setAt(to);
        if (to !== value) { timer.current = setTimeout(() => onPick(to), wait); }
    };
    return (
        <View ref={bar} collapsable={false} style={styles.typeBar}>
            <TypeTab
                icon="search" label="Search" spoken="Search films and shows" on={at === SEARCH} onPress={onSearch}
                onFocus={() => { onFocus(); clearTimeout(timer.current); setAt(SEARCH); }}
                onBlur={() => setAt(a => (a === SEARCH ? value : a))}
            />
            {types.map(t => (
                <TypeTab
                    key={t.label} ref={v => { tabs.current.set(t.key, v); }} label={t.label} on={at === t.key} selected={t.key === value}
                    onPress={() => go(t.key, 0)} onFocus={() => { onFocus(); go(t.key, PICK_MS); }}
                />
            ))}
        </View>
    );
}

/** The line is as wide as the word while the remote is on it, short once it has left (as the rail marks its page). */
function TypeTab({ ref, icon, label, spoken = label, on, selected, onPress, onFocus, onBlur }: {
    ref?: React.Ref<React.ComponentRef<typeof View>>; icon?: 'search'; label: string; spoken?: string; on: boolean; selected?: boolean;
    onPress: () => void; onFocus: () => void; onBlur?: () => void;
}) {
    const { colors } = useTheme();
    const color = on ? colors.text : colors.textSecondary;
    return (
        <Touchable ref={ref} tvFocus="none" onPress={onPress} onFocus={onFocus} onBlur={onBlur} scaleTo={0.94} accessibilityLabel={spoken} accessibilityState={{ selected: !!selected }} style={styles.tab}>
            {focused => (
                <View style={styles.tabIn}>
                    {icon && <Feather name={icon} size={20} color={color} />}
                    {(!icon || focused) && <Text style={[styles.tabText, { color }]} numberOfLines={1}>{label}</Text>}
                    {on && <View style={[styles.tabLine, focused ? styles.tabLineWide : styles.tabLineShort, { backgroundColor: colors.primary }]} />}
                </View>
            )}
        </Touchable>
    );
}

const styles = StyleSheet.create({
    typeBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingLeft: metrics.gutter - 14 },
    tab: { height: 40, paddingHorizontal: 14, justifyContent: 'center' },
    tabIn: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
    // One weight for all: bold for the chosen one moved its neighbours.
    tabText: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
    tabLine: { position: 'absolute', bottom: 0, height: 3, borderRadius: 2 },
    tabLineWide: { left: 0, right: 0 },
    tabLineShort: { left: '50%', marginLeft: -9, width: 18 },
    rowsBox: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' },
    rowsCut: { top: STILL_TOP },
    rowsIn: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
    rowsInCut: { top: -STILL_TOP },
    divider: { width: 1, height: 22, alignSelf: 'center', marginHorizontal: 4 },
    flex: { flex: 1 },
    center: { textAlign: 'center' },
    firstRun: { flex: IS_TV ? 1 : undefined, marginTop: IS_TV ? 0 : 120, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: IS_TV ? 120 : 32 },
    firstTitle: { ...(IS_TV ? type.title : { fontSize: 22, lineHeight: 28 }), fontWeight: '700', marginTop: 8, textAlign: 'center' },
    firstButtons: { alignSelf: 'stretch', gap: 8, marginTop: 16 },
    firstButtonsTv: { flexDirection: 'row', gap: 8, marginTop: 16 },
    firstNote: { marginTop: IS_TV ? 20 : 16 },
    top: { gap: IS_TV ? 20 : metrics.space.md, paddingBottom: IS_TV ? 12 : metrics.space.lg },
    // TV: the featured picture starts at the very top.
    list: { paddingBottom: metrics.space.xxl + metrics.overscanY },
    // TV: room under the last row, so even a short one (Retry) can rise to TV_ROW_TOP.
    listTv: { paddingBottom: 300 },
    chips: { gap: metrics.space.sm, paddingHorizontal: metrics.gutter },
    // Phone, under the centred title and buttons: centred too (left-aligned looked off, owner 2026-12-09).
    chipsCentred: { flexGrow: 1, justifyContent: 'center' },
    // Board: 12 from a row's title to its pictures, 26 from the pictures to the next title.
    row: { gap: IS_TV ? metrics.space.sm : metrics.space.md, paddingBottom: metrics.space.xl },
});

// Discover (docs/addons.md S4, S8): rows from the user's addons, type chips, search, See all. On TV
// the focused poster's details sit above the rows.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PictureClock } from '@/components/PictureClock';
import { LineTabs } from '@/components/LineTabs';
import { useHeldHistory } from '@/hooks/useHeldHistory';
import { useTabScrollToTop } from '@/hooks/useTabScrollToTop';
import { Button, IconButton } from '@/components/ui';
import Feather from '@react-native-vector-icons/feather';
import { QrDots } from '@/components/QrDots';
import { EmptyState, ListHeader, joinMeta, progressOf, timeLabel } from '@/components/VideoRow';
import { DiscoverHero, FEATURED, HERO_RATIO, TvDiscoverHero, STILL_TOP, TvSelectedTop, selectedOf, type TvSelected } from '@/components/addons/DiscoverHero';
import { ContinueSections, TvRowBox, type ContinueItem } from '@/components/ContinueRow';
import { runtimeOf } from '@/components/addons/TvSeries';
import { TvTypeBar } from '@/components/addons/TvTypeBar';
import { TvDiscoverWheel, type WheelRow } from '@/components/addons/TvDiscoverWheel';
import { DiscoverLayoutCard, type DiscoverLayout } from '@/components/addons/DiscoverLayoutPick';
import { confirmRemove, VideoOptionsBottomSheet } from '@/components/VideoOptionsBottomSheet';
import { minutesLeft } from '@/utils/playbackResume';
import { PosterRow, RowError, RowHeader, SkeletonRow, SkeletonRows, useOpenTitle } from '@/components/addons/Posters';
import { useTheme } from '@/hooks/useTheme';
import { AddonService, type Pager } from '@/services/addons/AddonService';
import { typeLabel } from '@/services/addons/parse';
import { rowId, tileShape, typeChips } from '@/services/addons/discover';
import { continueWatching, savedTitles } from '@/services/addons/play';
import { discoverRows } from '@/services/addons/route';
import { NavigationService } from '@/services/NavigationService';
import type { MetaPreview, Row } from '@/services/addons/types';
import { useAppStore } from '@/store/appStore';
import { useActiveAddons } from '@/store/addonStore';
import { metrics, type } from '@/theme/theme';
import type { RootStackParamList } from '@/types';
import { isAbortError } from '@/utils/network';
import { IS_TV } from '@/utils/tv';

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
    // Phone: the featured block is scrolled out of view (set only when it leaves the clock).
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
    // Phone: a second tap on the Discover tab goes back up. (TV's list is tvList.)
    const phoneList = useRef<React.ComponentRef<typeof FlashList<Row>>>(null);
    useTabScrollToTop(() => phoneList.current);
    const history = useHeldHistory(useIsFocused());
    // A Continue watching card's More (phone: on the picture; TV: hold OK): Start over, Mark as watched, Remove.
    const [moreFor, setMoreFor] = useState<{ key: string; saved: boolean } | null>(null);
    const openMore = useCallback((key: string, inSaved = false) => setMoreFor({ key, saved: inSaved }), []);
    const moreEntry = moreFor ? history.get(moreFor.key) ?? null : null;
    const moreSheet = (
        <VideoOptionsBottomSheet
            visible={!!moreEntry}
            video={moreEntry}
            onClose={() => setMoreFor(null)}
            onPlay={() => moreEntry && NavigationService.handleVideoNavigation(navigation, moreEntry.videoPath)}
            onStartOver={() => moreEntry && NavigationService.handleVideoNavigation(navigation, moreEntry.videoPath, { startOver: true })}
            fromSaved={moreFor?.saved}
            onClearHistory={() => moreEntry && confirmRemove(moreEntry.videoPath, moreEntry.videoName, moreFor?.saved)}
        />
    );
    // Continue watching (8.4): addon titles from history, newest first; beside it, Saved for later.
    const resume = useMemo(() => continueWatching([...history.values()]), [history]);
    const saved = useMemo(() => savedTitles([...history.values()]), [history]);
    const resumeItems = useMemo(() => new Map([...saved, ...resume].map((e): [string, MetaPreview] => {
        const a = e.addon!;
        return [e.videoPath, {
            id: a.metaId, type: a.type, name: a.title, poster: a.poster, background: a.background, posterShape: 'poster', genres: [],
            releaseInfo: joinMeta(a.episode !== undefined && `S${a.season ?? 1} E${a.episode}`, timeLabel(e.duration, e.lastPausedPosition)) || undefined,
        }];
    })), [resume, saved]);
    const openResume = useCallback((key: string) => NavigationService.handleVideoNavigation(navigation, key), [navigation]);
    // TV: a Continue watching card in the still top: year, genre, length and story from the same
    // title in a row if one has it (nothing new to load), then time left in place of the rating.
    const resumeTop = useCallback((key: string): TvSelected | null => {
        const item = resumeItems.get(key);
        if (!item) { return null; }
        let found: MetaPreview | undefined;
        for (const l of Object.values(loadedNow.current)) {
            found = 'items' in l ? l.items.find(i => i.id === item.id && i.type === item.type) : undefined;
            if (found) { break; }
        }
        return {
            name: item.name, story: found?.description, picture: item.background ?? item.poster,
            info: joinMeta(found?.releaseInfo, found?.genres[0] ?? typeLabel(item.type), found && runtimeOf(found), item.releaseInfo),
        };
    }, [resumeItems]);
    const onResumeFocus = useCallback((key: string) => {
        setZone('rows');
        const top = resumeTop(key);
        if (top) { select.current(top); }
    }, [resumeTop]);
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
    const [cards, savedCards] = useMemo(() => [resume, saved].map(list => list.filter(e => !shownType || e.addon!.type === shownType).map((e): ContinueItem => {
        const a = e.addon!;
        return {
            key: e.videoPath, saved: list === saved, name: a.title, picture: a.background ?? a.poster,
            line: joinMeta(a.episode !== undefined && `S${a.season ?? 1} E${a.episode}`, minutesLeft(e.lastPausedPosition, e.duration)),
            progress: progressOf(e.duration, e.lastPausedPosition),
        };
    })), [resume, saved, shownType]);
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
    const nothing = noRows && resumeItems.size === 0;

    // One addon: its name under every row says nothing.
    const oneAddon = new Set((rows ?? []).map(r => r.addonId)).size <= 1;
    // Two rows with one name (an addon's "Netflix" films and series): each says its type too.
    const sharedNames = useMemo(() => {
        const names = (rows ?? []).map(r => r.catalog.name);
        return new Set(names.filter((n, i) => names.indexOf(n) !== i));
    }, [rows]);
    // The wheel's rows: Continue watching, Saved for later, then the addons' rows.
    const wheelRows = useMemo((): WheelRow[] => {
        if (!IS_TV || layout !== 'wheel') { return []; }
        const mine = (id: string, name: string, list: ContinueItem[]): WheelRow[] =>
            (list.length ? [{ id, name, cards: list, items: list.map(c => resumeItems.get(c.key)!) }] : []);
        return [
            ...mine('watching', 'Continue watching', cards),
            ...mine('saved', 'Saved for later', savedCards),
            ...shown.map((row): WheelRow => {
                const l = loaded[rowId(row)];
                return {
                    id: rowId(row), row, items: l && 'items' in l ? l.items : NO_ITEMS,
                    name: joinMeta(row.catalog.name, sharedNames.has(row.catalog.name) && typeLabel(row.catalog.type)),
                };
            }),
        ];
    }, [layout, cards, savedCards, resumeItems, shown, loaded, sharedNames]);
    const onWheelSelect = useCallback((row: WheelRow, at: number) =>
        select.current((row.cards && resumeTop(row.cards[at].key)) || selectedOf(row.items[at])), [resumeTop]);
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
    const resumeRow = <ContinueSections watching={cards} saved={savedCards} onOpen={openResume} onMore={openMore} onFocusItem={onResumeFocus} />;
    const empty = (
        <EmptyState
            icon="compass"
            text="Your addons have nothing to show right now"
            action="Manage addons"
            onAction={() => navigation.navigate('Addons')}
        />
    );

    // No addons yet (board 3 tv/phone-firstrun): one screen, one main button.
    if (active && active.length === 0 && !IS_TV) {
        return (
            <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top }]}>
                <ListHeader title="Discover" />
                <ScrollView contentContainerStyle={styles.firstPage} showsVerticalScrollIndicator={false}>
                    <View style={styles.firstArt}>
                        <QrDots subject="parcel" subjectFirst style={styles.firstDots} />
                    </View>
                    <Text style={[styles.firstTitle, { color: colors.text }]} accessibilityRole="header">Discover films and shows</Text>
                    <Text style={[type.body, { color: colors.textSecondary }]}>Add addons to browse and play films, shows and subtitles from services you choose.</Text>
                    <Text style={[type.caption, { color: colors.textTertiary }]}>You can hide Discover in Settings › Addons.</Text>
                    <View style={styles.firstButtons}>
                        <Button label="Learn more" size="lg" style={styles.firstButton} onPress={() => navigation.navigate('Addons')} />
                        <Button label="Add addon" variant="primary" size="lg" style={styles.firstButton} onPress={() => navigation.navigate('Addons', { add: true })} />
                    </View>
                </ScrollView>
            </View>
        );
    }
    if (active && active.length === 0) {
        return (
            <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top }]}>
                <View style={styles.firstRun}>
                    <Feather name="compass" size={40} color={colors.textSecondary} />
                    <Text style={[styles.firstTitle, styles.firstTitleTv, { color: colors.text }]} accessibilityRole="header">Discover films and shows</Text>
                    <Text style={[type.body, styles.center, { color: colors.textSecondary }]}>Add addons to browse and play films, shows and subtitles from services you choose.</Text>
                    <View style={styles.firstButtonsTv}>
                        <Button label="Add addon" variant="primary" size="lg" preferFocus onPress={() => navigation.navigate('Addons', { add: true })} />
                        <Button label="Learn more" size="lg" onPress={() => navigation.navigate('Addons')} />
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
        const wheel = wheelRows.length > 0 && !noRows;
        const chipLine = <TvTypeBar types={chips} value={shownType} onPick={setKind} onSearch={() => navigation.navigate('DiscoverSearch')} onFocus={() => { setZone('top'); toTop(); }} />;
        const still = zone === 'rows' && !wheel;
        return (
            <View style={[styles.flex, { backgroundColor: colors.background }]}>
                {still && <TvSelectedTop bind={bindSelect} />}
                {nothing ? <View style={styles.flex}>{chipLine}{empty}</View> : wheel ? (
                    <TvDiscoverWheel
                        rows={wheelRows}
                        type={shownType}
                        bind={bindSelect}
                        onSelect={onWheelSelect}
                        onOpen={(row, at) => (row.cards ? openResume(row.cards[at].key) : openTitle(row.items[at]))}
                        onMore={c => openMore(c.key, c.saved)}
                        onEnd={more}
                        chips={chipLine}
                    />
                ) : (
                    // Over the still top's picture, but cut off under its words. The list itself keeps its place and size.
                    <View style={[styles.rowsBox, still && styles.rowsCut]}><View style={[styles.rowsIn, still && styles.rowsInCut]}><FlashList
                        ref={tvList}
                        scrollsChildToFocus={false}
                        nativeID="tv-own-scroll"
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
                <LineTabs options={chips} value={shownType} onChange={setKind} centred />
            )}
            <ContinueSections watching={cards} saved={savedCards} onOpen={openResume} onMore={openMore} />
        </View>
    );

    return (
        <View style={[styles.flex, { backgroundColor: colors.background }]}>
            <PictureClock over={!nothing && featured.length > 0 && !heroGone} />
            {nothing ? <View style={[styles.flex, { paddingTop: insets.top }]}><ListHeader title="Discover" />{empty}</View> : (
                <FlashList
                    ref={phoneList}
                    data={rows === null ? [] : shown}
                    keyExtractor={rowId}
                    renderItem={renderRow}
                    extraData={loaded}
                    ListHeaderComponent={header}
                    ListEmptyComponent={rows === null ? <SkeletonRows bare /> : noRows ? empty : null}
                    contentContainerStyle={styles.list}
                    showsVerticalScrollIndicator={false}
                    onScroll={e => setHeroGone(e.nativeEvent.contentOffset.y > heroHeight - insets.top)}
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

const styles = StyleSheet.create({
    rowsBox: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' },
    rowsCut: { top: STILL_TOP },
    rowsIn: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
    rowsInCut: { top: -STILL_TOP },
    divider: { width: 1, height: 22, alignSelf: 'center', marginHorizontal: 4 },
    flex: { flex: 1 },
    center: { textAlign: 'center' },
    firstRun: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 120 },
    firstTitle: { ...(IS_TV ? type.title : { fontSize: 22, lineHeight: 28 }), fontWeight: '700' },
    firstTitleTv: { marginTop: 8, textAlign: 'center' },
    // Phone: words and buttons near the bottom, clear of the tab bar; the dots take what is left.
    firstPage: { flexGrow: 1, gap: 8, paddingHorizontal: 24, paddingBottom: 48 },
    firstArt: { flexGrow: 1, minHeight: 180, justifyContent: 'center', marginHorizontal: -24, marginBottom: 16 },
    firstDots: { flexGrow: 1, maxHeight: 320 },
    firstButtons: { flexDirection: 'row', gap: 10, marginTop: 12 },
    firstButton: { flex: 1 },
    firstButtonsTv: { flexDirection: 'row', gap: 8, marginTop: 16 },
    firstNote: { marginTop: 20 },
    top: { gap: IS_TV ? 20 : metrics.space.md, paddingBottom: IS_TV ? 12 : metrics.space.lg },
    // TV: the featured picture starts at the very top.
    list: { paddingBottom: metrics.space.xxl + metrics.overscanY },
    // TV: room under the last row, so even a short one (Retry) can rise to TV_ROW_TOP.
    listTv: { paddingBottom: 300 },
    // Board: 12 from a row's title to its pictures, 26 from the pictures to the next title.
    row: { gap: IS_TV ? metrics.space.sm : metrics.space.md, paddingBottom: metrics.space.xl },
});

// Discover (docs/addons.md S4, S8): rows from the user's addons, type chips, search, See all. On TV
// the focused poster's details sit above the rows.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Chip, IconButton, PictureRow, Touchable } from '@/components/ui';
import Feather from '@react-native-vector-icons/feather';
import { imageSource } from '@/services/addons/http';
import { EmptyState, ListHeader, joinMeta, progressOf, timeLabel } from '@/components/VideoRow';
import { ContinueCards, DiscoverHero, FEATURED, HERO_RATIO, TvDiscoverHero, TvSelectedTop, TV_ROW_TOP, selectedOf, type TvSelected } from '@/components/addons/DiscoverHero';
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
import { useTvRow } from '@/hooks/video-player/useTvRemote';

type Nav = NativeStackNavigationProp<RootStackParamList>;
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
    const select = useRef((s: TvSelected) => { selected.current = s; setTop.current(s); });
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
    const openResume = useCallback((item: MetaPreview) => {
        const e = resume.find(x => x.addon!.metaId === item.id && x.addon!.type === item.type);
        if (e) { NavigationService.handleVideoNavigation(navigation, e.videoPath); }
    }, [resume, navigation]);
    // TV: a Continue watching card in the still top: year, genre, length and story from the same
    // title in a row if one has it (nothing new to load), then time left in place of the rating.
    const onResumeFocus = useCallback((item: MetaPreview) => {
        setZone('rows');
        let found: MetaPreview | undefined;
        for (const l of Object.values(loadedNow.current)) {
            found = 'items' in l ? l.items.find(i => i.id === item.id && i.type === item.type) : undefined;
            if (found) { break; }
        }
        select.current({
            name: item.name, story: found?.description, picture: item.background ?? item.poster,
            info: joinMeta(found?.releaseInfo, found?.genres[0] ?? typeLabel(item.type), found && runtimeOf(found), item.releaseInfo),
        });
    }, []);
    const abort = useRef(new AbortController());

    // At most once a day per addon; a changed manifest updates the rows through the store.
    useFocusEffect(useCallback(() => { AddonService.refreshManifests().catch(() => {}); }, []));
    useEffect(() => () => abort.current.abort(), []);

    // Each row pages on as the remote or a swipe nears its end (as See all does).
    const pagers = useRef(new Map<string, Pager>());
    const fetching = useRef(new Set<string>());
    const fetchPage = useCallback((row: Row) => {
        const id = rowId(row);
        const pager = pagers.current.get(id);
        if (!pager || fetching.current.has(id)) { return; }
        fetching.current.add(id);
        const signal = abort.current.signal;
        pager.next(signal).then(
            items => {
                fetching.current.delete(id);
                if (pagers.current.get(id) !== pager) { return; }
                setLoaded(l => {
                    const had = l[id] && 'items' in l[id] ? l[id].items : [];
                    return { ...l, [id]: { items: items ? [...had, ...items] : had, ended: !items } };
                });
            },
            e => {
                fetching.current.delete(id);
                if (isAbortError(e) || signal.aborted || pagers.current.get(id) !== pager) { return; }
                // A later page that failed: the row keeps what it has, and tries again at its end.
                setLoaded(l => (l[id] && 'items' in l[id] && l[id].items.length > 0 ? l : { ...l, [id]: { error: true } }));
            },
        );
    }, []);
    const load = useCallback((row: Row) => {
        asked.current.add(rowId(row));
        pagers.current.set(rowId(row), AddonService.pager(row));
        fetchPage(row);
    }, [fetchPage]);
    const more = useCallback((row: Row) => {
        const l = loaded[rowId(row)];
        if (l && 'items' in l && !l.ended) { fetchPage(row); }
    }, [loaded, fetchPage]);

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
    const renderRow = useCallback(({ item: row }: { item: Row }) => {
        const l = loaded[rowId(row)];
        const items = l && 'items' in l ? l.items : [];
        return (
            <TvRowBox posters={`${rowId(row)}:${items.length > 0}`}>
                <RowHeader
                    title={row.catalog.name}
                    addon={joinMeta(sharedNames.has(row.catalog.name) && typeLabel(row.catalog.type), !oneAddon && row.addonName) || undefined}
                    onSeeAll={items.length > 0 ? () => navigation.navigate('Catalog', { row }) : undefined}
                />
                {!l ? <SkeletonRow shape={row.catalog.type === 'tv' ? 'square' : 'poster'} bare />
                    : 'error' in l ? <RowError onRetry={() => retry(row)} />
                    : <PosterRow items={items} shape={tileShape(row.catalog.type, items)} onPress={openTitle} onEndReached={() => more(row)} onFocusItem={onFocusItem} bare />}
            </TvRowBox>
        );
    }, [loaded, navigation, retry, openTitle, onFocusItem, oneAddon, sharedNames, more]);

    // TV: the page is scrolled by the remote's row moves (TvRemoteModule.place); the top scrolls back here.
    const toTop = () => tvList.current?.scrollToOffset({ offset: 0, animated: true });
    const onChipFocus = IS_TV ? () => { setZone('top'); toTop(); } : undefined;
    const typeChipList = chips.map(c => <Chip key={c.label} label={c.label} selected={shownType === c.key} onPress={() => setKind(c.key)} onFocus={onChipFocus} />);
    // TV (board 3, Discover B): wide cards with the addon's wide picture, as on the phone.
    const resumeRow = resumeShown.length > 0 && (
        <TvRowBox posters={resumeShown.length > 0}>
            <RowHeader title="Continue watching" />
            <TvContinueRow
                items={resumeShown}
                entries={resume}
                onOpen={openResume}
                onMore={setMoreKey}
                onFocusItem={onResumeFocus}
            />
        </TvRowBox>
    );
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
        const chipLine = (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={[styles.chips, styles.chipsTv]}>
                <SearchChip onPress={() => navigation.navigate('DiscoverSearch')} onFocus={onChipFocus} />
                {typeChipList}
            </ScrollView>
        );
        return (
            <View style={[styles.flex, { backgroundColor: colors.background }]}>
                {nothing ? <View style={styles.flex}>{chipLine}{empty}</View> : wheel ? (
                    <TvDiscoverWheel
                        rows={shown}
                        itemsOf={row => { const l = loaded[rowId(row)]; return l && 'items' in l ? l.items : NO_ITEMS; }}
                        nameOf={row => joinMeta(row.catalog.name, sharedNames.has(row.catalog.name) && typeLabel(row.catalog.type))}
                        onOpen={openTitle}
                        onEnd={more}
                    />
                ) : (
                    <FlashList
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
                    />
                )}
                {zone === 'rows' && !wheel && <TvSelectedTop bind={bindSelect} />}
                {moreSheet}
                {!layoutAsked && !nothing && featured.length > 0 && <DiscoverLayoutCard onPick={pickLayout} />}
            </View>
        );
    }

    // Phone (board 3 phone-discover): the featured titles at the top, Continue watching as wide
    // cards, then the rows.
    const cards = resume.filter(e => !shownType || e.addon!.type === shownType).map(e => {
        const a = e.addon!;
        const left = minutesLeft(e.lastPausedPosition, e.duration);
        return {
            key: e.videoPath, name: a.title, picture: a.background ?? a.poster,
            line: joinMeta(a.episode !== undefined && `S${a.season ?? 1} E${a.episode}`, left) || 'Resume',
            progress: progressOf(e.duration, e.lastPausedPosition),
        };
    });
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
            {typeChipList.length > 1 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, styles.chipsCentred]}>{typeChipList}</ScrollView>
            )}
            {cards.length > 0 && (
                <View style={styles.row}>
                    <RowHeader title="Continue watching" />
                    <ContinueCards items={cards} onOpen={key => NavigationService.handleVideoNavigation(navigation, key)} onMore={setMoreKey} />
                </View>
            )}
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

/**
 * TV (board 3, Discover B, Search option 1, owner 2026-12-09): a round search button at the start of
 * the chips that opens into "Search" when the remote is on it.
 */
function SearchChip({ onPress, onFocus }: { onPress: () => void; onFocus?: () => void }) {
    const { colors } = useTheme();
    return (
        <Touchable onPress={onPress} onFocus={onFocus} scaleTo={0.94} accessibilityLabel="Search films and shows" style={[styles.searchChip, { backgroundColor: colors.strip }]}>
            {focused => (
                <View style={[styles.searchInner, focused && styles.searchOpen]}>
                    <Feather name="search" size={16} color={focused ? colors.onPrimary : colors.text} />
                    {focused && <Text style={[type.label, styles.bold, { color: colors.onPrimary }]} numberOfLines={1}>Search</Text>}
                </View>
            )}
        </Touchable>
    );
}

/**
 * A row with its title line. TV: one row for the remote (useTvRow), so Down from the row above goes
 * into its posters (the one last left there, else the first), not to its See all.
 */
function TvRowBox({ posters, children }: { posters: unknown; children: React.ReactNode }) {
    const ref = useRef<React.ComponentRef<typeof View>>(null);
    // The remote's Up / Down into it scrolls the page so its top sits TV_ROW_TOP down.
    useTvRow(ref, posters, TV_ROW_TOP);
    return <View ref={ref} collapsable={false} style={styles.row}>{children}</View>;
}

const CARD = { w: 240, h: 135 };
const CARD_GAP = 24;

/** TV Continue watching (board 3, Discover B): the wide picture with its progress, the name and time left under it. */
function TvContinueRow({ items, entries, onOpen, onMore, onFocusItem }: {
    items: MetaPreview[];
    entries: ReturnType<typeof continueWatching>;
    onOpen: (item: MetaPreview) => void;
    /** Hold OK: the card's More menu (its history key). */
    onMore: (key: string) => void;
    onFocusItem: (item: MetaPreview) => void;
}) {
    const { colors } = useTheme();
    return (
        <PictureRow>
            <ScrollView scrollsChildToFocus={false} horizontal showsHorizontalScrollIndicator={false} style={styles.cardsTv} contentContainerStyle={styles.cardsTvBody}>
                {items.map(item => {
                    const e = entries.find(x => x.addon!.metaId === item.id && x.addon!.type === item.type);
                    const picture = item.background ?? item.poster;
                    const a = e?.addon;
                    const line = e && joinMeta(a?.episode !== undefined && `S${a.season ?? 1} E${a.episode}`, minutesLeft(e.lastPausedPosition, e.duration));
                    return (
                        <Touchable key={`${item.type}/${item.id}`} onPress={() => onOpen(item)} onLongPress={e ? () => onMore(e.videoPath) : undefined} onFocus={() => onFocusItem(item)} tvFocus="picture" accessibilityLabel={joinMeta(item.name, line) || item.name} style={styles.cardTv}>
                            <>
                                <View style={[styles.cardTvPicture, { backgroundColor: colors.surfaceVariant }]}>
                                    {!!picture && <Image source={imageSource(picture)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
                                    {e && <View style={styles.cardTvTrack}><View style={[styles.cardTvFill, { width: `${progressOf(e.duration, e.lastPausedPosition) * 100}%` }]} /></View>}
                                </View>
                                <Text style={[type.row, styles.cardTvName, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
                                {!!line && <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>{line}</Text>}
                            </>
                        </Touchable>
                    );
                })}
            </ScrollView>
        </PictureRow>
    );
}

const styles = StyleSheet.create({
    divider: { width: 1, height: 22, alignSelf: 'center', marginHorizontal: 4 },
    // Room for the focused chip's grow, which the line would clip.
    chipsTv: { paddingVertical: 4, alignItems: 'center' },
    searchChip: { height: 34, minWidth: 34, borderRadius: metrics.radius.pill, alignItems: 'center', justifyContent: 'center' },
    searchInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    searchOpen: { paddingHorizontal: 14 },
    bold: { fontWeight: '700' },
    cardsTv: { marginTop: -36, flexGrow: 0 },
    // Room for the focused card's grow, which the row would clip; pulled up under the title.
    cardsTvBody: { gap: CARD_GAP, paddingHorizontal: metrics.gutter, paddingVertical: 48 },
    cardTv: { width: CARD.w },
    cardTvPicture: { width: CARD.w, height: CARD.h, borderRadius: 10, overflow: 'hidden', justifyContent: 'flex-end' },
    cardTvTrack: { height: 4, backgroundColor: 'rgba(255,255,255,0.25)' },
    cardTvFill: { height: 4, backgroundColor: '#fff' },
    cardTvName: { marginTop: metrics.space.sm, fontWeight: '600' },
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
    chipScroll: { flexGrow: 0 },
    chips: { gap: metrics.space.sm, paddingHorizontal: metrics.gutter },
    // Phone, under the centred title and buttons: centred too (left-aligned looked off, owner 2026-12-09).
    chipsCentred: { flexGrow: 1, justifyContent: 'center' },
    // Board: 12 from a row's title to its pictures, 26 from the pictures to the next title.
    row: { gap: IS_TV ? metrics.space.sm : metrics.space.md, paddingBottom: metrics.space.xl },
});

// Discover (docs/addons.md S4, S8): rows from the user's addons, type chips, search, See all. On TV
// the focused poster's details sit above the rows.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Chip, CHOOSE_WAIT_MS, Gradient, IconButton, PictureRow, Touchable } from '@/components/ui';
import Feather from '@react-native-vector-icons/feather';
import { imageSource } from '@/services/addons/http';
import { EmptyState, ListHeader, joinMeta, progressOf, timeLabel } from '@/components/VideoRow';
import { ContinueCards, DiscoverHero, FEATURED } from '@/components/addons/DiscoverHero';
import { confirmRemove, VideoOptionsBottomSheet } from '@/components/VideoOptionsBottomSheet';
import { minutesLeft } from '@/utils/playbackResume';
import { FocusGlow, PosterRow, RowError, RowHeader, SkeletonRow, SkeletonRows, useOpenTitle } from '@/components/addons/Posters';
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
    // TV (S8): the poster the D-pad is on; the band keeps it while focus is on a chip.
    const [spot, setSpot] = useState<MetaPreview | null>(null);
    const onFocusItem = IS_TV ? setSpot : undefined;
    // TV: a focused row moves up to sit just under the band, so the row (and the name under its
    // focused poster) is always whole, never half under the screen's bottom edge.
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
    const firstRowItems = useMemo(() => {
        for (const r of shown) {
            const l = loaded[rowId(r)];
            if (l && 'items' in l && l.items.length) { return l.items; }
        }
        return [];
    }, [shown, loaded]);
    const firstItem = firstRowItems[0] ?? null;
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
    const renderRow = useCallback(({ item: row, index }: { item: Row; index: number }) => {
        const l = loaded[rowId(row)];
        const items = l && 'items' in l ? l.items : [];
        return (
            <View style={styles.row}>
                <RowHeader
                    title={row.catalog.name}
                    addon={joinMeta(sharedNames.has(row.catalog.name) && typeLabel(row.catalog.type), !oneAddon && row.addonName) || undefined}
                    onSeeAll={items.length > 0 ? () => navigation.navigate('Catalog', { row }) : undefined}
                />
                {!l ? <SkeletonRow shape={row.catalog.type === 'tv' ? 'square' : 'poster'} bare />
                    : 'error' in l ? <RowError onRetry={() => retry(row)} />
                    : <PosterRow items={items} shape={tileShape(row.catalog.type, items)} onPress={openTitle} onFocusItem={onFocusItem && (i => { onFocusItem(i); tvList.current?.scrollToIndex({ index, animated: true }); })} bare />}
            </View>
        );
    }, [loaded, navigation, retry, openTitle, onFocusItem, oneAddon, sharedNames]);

    const typeChipList = chips.map(c => <Chip key={c.label} label={c.label} selected={shownType === c.key} onPress={() => setKind(c.key)} chooseOnFocus={CHOOSE_WAIT_MS} />);
    // TV (board 3, Discover B): wide cards with the addon's wide picture, as on the phone.
    const resumeRow = resumeShown.length > 0 && (
        <View style={styles.row}>
            <RowHeader title="Continue watching" />
            <TvContinueRow
                items={resumeShown}
                entries={resume}
                onOpen={openResume}
                onMore={setMoreKey}
                onFocusItem={i => { setSpot(i); tvList.current?.scrollToOffset({ offset: 0, animated: true }); }}
            />
        </View>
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

    // TV (board 3 tv-discover-b): a band at the top shows the focused title over its picture, never
    // empty; under it Search is the first pill of the filters line, then the rows, the first fully on screen.
    if (IS_TV) {
        return (
            <View style={[styles.flex, { backgroundColor: colors.background }]}>
                {!nothing && <Band item={spot ?? resumeShown[0] ?? firstItem} />}
                {nothing ? empty : (
                    <FlashList
                        ref={tvList}
                        data={rows === null ? [] : shown}
                        keyExtractor={rowId}
                        renderItem={renderRow}
                        extraData={loaded}
                        // Board 3 Discover B, filters option a: the band, Search and the type chips, Continue watching, the rows.
                        ListHeaderComponent={
                            <View style={styles.top}>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={[styles.chips, styles.chipsTv]}>
                                    <SearchChip onPress={() => navigation.navigate('DiscoverSearch')} />
                                    {typeChipList}
                                </ScrollView>
                                {resumeRow}
                            </View>
                        }
                        ListEmptyComponent={rows === null ? <SkeletonRows bare /> : noRows ? empty : null}
                        style={styles.tvList}
                        contentContainerStyle={styles.list}
                        showsVerticalScrollIndicator={false}
                    />
                )}
                {moreSheet}
            </View>
        );
    }

    // Phone (board 3 phone-discover): the featured titles at the top, Continue watching as wide
    // cards, then the rows.
    const featured = firstRowItems.slice(0, FEATURED);
    const play = (item: MetaPreview) => {
        navigation.navigate('Title', { type: item.type, id: item.id, preview: item });
        navigation.navigate('VideoPlayer', { videoPath: '', videoName: item.name, find: { type: item.type, id: item.id, videoId: '', preview: item } });
    };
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
            {featured.length > 0
                ? <DiscoverHero items={featured} onSearch={() => navigation.navigate('DiscoverSearch')} onPlay={play} onDetails={openTitle} />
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
                />
            )}
            {moreSheet}
        </View>
    );
}

/** Board 960×540: the band's text from 40 dp, the filters line at 196, the picture 300 high. */
// Discover B (owner, 2026-12-09): title 36, then 16 / 20 dp, the story, 24 dp to Search and the chips.
const BAND = { textTop: 40, list: 174, picture: 300 };
/** The picture follows the remote once it rests, so passing posters don't each load a backdrop. */
const PICTURE_WAIT_MS = 300;

/**
 * TV (board 3, Discover B, Search option 1, owner 2026-12-09): a round search button at the start of
 * the chips that opens into "Search" when the remote is on it.
 */
function SearchChip({ onPress }: { onPress: () => void }) {
    const { colors } = useTheme();
    return (
        <Touchable onPress={onPress} scaleTo={0.94} accessibilityLabel="Search films and shows" style={[styles.searchChip, { backgroundColor: colors.strip }]}>
            {focused => (
                <View style={[styles.searchInner, focused && styles.searchOpen]}>
                    <Feather name="search" size={16} color={focused ? colors.onPrimary : colors.text} />
                    {focused && <Text style={[type.label, styles.bold, { color: colors.onPrimary }]} numberOfLines={1}>Search</Text>}
                </View>
            )}
        </Touchable>
    );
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
    const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
    const viewWidth = useRef(0);
    // The focused card stays near the centre (the remote doesn't run to the right edge); its neighbours draw their glow ahead.
    const [focused, setFocused] = useState(-1);
    const focusAt = (i: number) => {
        setFocused(i);
        const x = metrics.gutter + i * (CARD.w + CARD_GAP) + CARD.w / 2 - viewWidth.current / 2;
        scroll.current?.scrollTo({ x: Math.max(0, x), animated: true });
    };
    return (
        <PictureRow>
            <ScrollView ref={scroll} onLayout={e => { viewWidth.current = e.nativeEvent.layout.width; }} horizontal showsHorizontalScrollIndicator={false} style={styles.cardsTv} contentContainerStyle={styles.cardsTvBody}>
                {items.map((item, i) => {
                    const e = entries.find(x => x.addon!.metaId === item.id && x.addon!.type === item.type);
                    const picture = item.background ?? item.poster;
                    const a = e?.addon;
                    const line = e && joinMeta(a?.episode !== undefined && `S${a.season ?? 1} E${a.episode}`, minutesLeft(e.lastPausedPosition, e.duration));
                    return (
                        <Touchable key={`${item.type}/${item.id}`} onPress={() => onOpen(item)} onLongPress={e ? () => onMore(e.videoPath) : undefined} onFocus={() => { onFocusItem(item); focusAt(i); }} tvFocus="picture" accessibilityLabel={joinMeta(item.name, line) || item.name} style={styles.cardTv}>
                            {on => (<>
                                {(on || Math.abs(i - focused) === 1) && !!picture && <FocusGlow uri={picture} width={CARD.w} height={CARD.h} shown={on} />}
                                <View style={[styles.cardTvPicture, { backgroundColor: colors.surfaceVariant }]}>
                                    {!!picture && <Image source={imageSource(picture)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
                                    {e && <View style={styles.cardTvTrack}><View style={[styles.cardTvFill, { width: `${progressOf(e.duration, e.lastPausedPosition) * 100}%` }]} /></View>}
                                </View>
                                <Text style={[type.row, styles.cardTvName, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
                                {!!line && <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>{line}</Text>}
                            </>)}
                        </Touchable>
                    );
                })}
            </ScrollView>
        </PictureRow>
    );
}

/** TV: the focused title's name, year · type · genres · rating and two lines of plot over its wide picture. */
function Band({ item }: { item: MetaPreview | null }) {
    const { colors } = useTheme();
    const [picture, setPicture] = useState(item?.background);
    useEffect(() => {
        const t = setTimeout(() => setPicture(item?.background), PICTURE_WAIT_MS);
        return () => clearTimeout(t);
    }, [item?.background]);
    const info = item && joinMeta(item.releaseInfo, typeLabel(item.type), item.genres.slice(0, 2).join(', '), item.imdbRating && `★ ${item.imdbRating}`);
    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <View style={styles.bandPicture}>
                {!!picture && <Image source={imageSource(picture)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
                <Gradient horizontal colors={[colors.background, 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0)']} locations={[0, 0.3, 0.65]} style={StyleSheet.absoluteFill} />
                <Gradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.5)', colors.background]} locations={[0.4, 0.7, 1]} style={StyleSheet.absoluteFill} />
            </View>
            <View style={styles.bandText} accessibilityLiveRegion="polite">
                {item && <>
                    <Text style={[styles.bandTitle, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
                    {!!info && <Text style={[type.caption, styles.bandInfo, { color: colors.textSecondary }]} numberOfLines={1}>{info}</Text>}
                    {!!item.description && <Text style={[type.body, styles.bandStory, { color: colors.textSecondary }]} numberOfLines={1}>{item.description}</Text>}
                </>}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    bandPicture: { position: 'absolute', top: 0, right: 0, width: '88%', height: BAND.picture },
    bandText: { position: 'absolute', left: metrics.gutter, top: BAND.textTop, width: 560 },
    bandInfo: { marginTop: 16 },
    bandStory: { marginTop: 20 },
    bandTitle: { fontSize: 36, lineHeight: 42, fontWeight: '700', letterSpacing: -0.5 },
    tvList: { position: 'absolute', top: BAND.list, left: 0, right: 0, bottom: 0 },
    divider: { width: 1, height: 22, alignSelf: 'center', marginHorizontal: 4 },
    // Room for the focused chip's grow, which the line would clip.
    chipsTv: { paddingVertical: 4, alignItems: 'center' },
    searchChip: { height: 34, minWidth: 34, borderRadius: metrics.radius.pill, alignItems: 'center', justifyContent: 'center' },
    searchInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    searchOpen: { paddingHorizontal: 14 },
    bold: { fontWeight: '700' },
    cardsTv: { marginTop: -36, flexGrow: 0 },
    // Room for the focused card's grow and glow, which the row would clip; pulled up under the title.
    cardsTvBody: { gap: CARD_GAP, paddingHorizontal: metrics.gutter, paddingVertical: 48 },
    cardTv: { width: CARD.w },
    cardTvPicture: { width: CARD.w, height: CARD.h, borderRadius: 8, overflow: 'hidden', justifyContent: 'flex-end' },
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
    list: { paddingTop: IS_TV ? metrics.space.sm : 0, paddingBottom: metrics.space.xxl + metrics.overscanY },
    chipScroll: { flexGrow: 0 },
    chips: { gap: metrics.space.sm, paddingHorizontal: metrics.gutter },
    // Phone, under the centred title and buttons: centred too (left-aligned looked off, owner 2026-12-09).
    chipsCentred: { flexGrow: 1, justifyContent: 'center' },
    // Board: 12 from a row's title to its pictures, 26 from the pictures to the next title.
    row: { gap: IS_TV ? metrics.space.sm : metrics.space.md, paddingBottom: metrics.space.xl },
});

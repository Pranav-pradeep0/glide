// A title from the user's addons (docs/addons.md S5): details, Play / Resume, Save for later,
// seasons and episodes, and the source sheet (S6). A live channel (S5b, 8.6) gets its logo, LIVE,
// Watch live, its feeds and more channels. TV (S9): the backdrop at the right, the details in a
// column at the left, episodes under them, and the sheet as a panel at the right edge.
import { playMark, trace } from '@/utils/trace';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from '@react-native-vector-icons/feather';
import { Button, focusColors, Gradient, IconButton, ListGroup, ListRow, MenuChip, ResumeButton, Sheet, Touchable } from '@/components/ui';
import { Loader } from '@/components/Loader';
import { EmptyState, ProgressLine, joinMeta, progressOf } from '@/components/VideoRow';
import { confirmRemove, VideoOptionsBottomSheet } from '@/components/VideoOptionsBottomSheet';
import { SourceList, SourceSheet, answersFresh, useSourceState, useSources, type Sources } from '@/components/addons/SourceSheet';
import { runtimeOf, TvSeries } from '@/components/addons/TvSeries';
import { PosterRow, RowHeader } from '@/components/addons/Posters';
import { Bones } from '@/components/Skeleton';
import { useTheme } from '@/hooks/useTheme';
import { AddonService } from '@/services/addons/AddonService';
import { typeLabel } from '@/services/addons/parse';
import {
    bestSource, credits, traceSource, filmVideoId, historyKey, isChannel, isFilm, lastUsedFor, mainAction, mainButton, nextFeed, nextSources, playLine, playName, playerParams, type Answer,
    savedKey, seasonEpisodes, seasonLabel, seasonOf, seasons,
} from '@/services/addons/play';
import { rankContext } from '@/services/addons/playRecord';
import { discoverRows, targets } from '@/services/addons/route';
import type { LastUsed, Source } from '@/services/addons/streams';
import type { Meta, MetaPreview, Row, Video } from '@/services/addons/types';
import { useActiveAddons } from '@/store/addonStore';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';
import { metrics, type } from '@/theme/theme';
import type { RootStackParamList } from '@/types';
import { isAbortError } from '@/utils/network';
import { isFinished, minutesLabel, minutesLeft } from '@/utils/playbackResume';
import { IS_TV } from '@/utils/tv';
import { imageSource } from '@/services/addons/http';

type Props = NativeStackScreenProps<RootStackParamList, 'Title'>;
/** The details: the first addon's answer, else the row's item; `loading` until the addons answered. */
type Details = { meta: Meta | MetaPreview; addonId?: string; loading: boolean };

/** Until the details come: asks nothing. */
const NO_META: MetaPreview = { id: '', type: '', name: '', posterShape: 'poster', genres: [] };
const THUMB_W = 136;
/** Room above a channel's logo for the floating back arrow. */
const CHANNEL_TOP = 64;
const LOGO = IS_TV ? 120 : 96;

/** The value as it was while [live]; the same one meanwhile. */
function useHeldHistory(live: boolean) {
    const [held, setHeld] = useState(() => useVideoHistoryStore.getState().history);
    // Not live: the store gives back the same value whatever changes, so a save doesn't redraw the page.
    // Held only outside the selector, every pause in the player redrew it twice (~190 ms each, 2026-12-22).
    const history = useVideoHistoryStore(s => (live ? s.history : held));
    if (live && held !== history) { setHeld(history); }
    return history;
}

export default function TitleScreen({ navigation, route }: Props) {
    const { type: kind, id, preview, sheet } = route.params;
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const { width: windowWidth } = useWindowDimensions();
    const [details, setDetails] = useState<Details | null>(preview ? { meta: preview, loading: true } : null);
    const [failed, setFailed] = useState(false);
    const [more, setMore] = useState(false);
    const [picked, setPicked] = useState<number | null>(null);
    const active = useActiveAddons();
    // Under the player this page isn't frozen (the screen below the top one never is, on the new
    // architecture) and re-rendered about once a second. The history is held as it was until the
    // page shows again; the ranking is held in [useSources].
    const focused = useIsFocused();
    // Put under a resumed player, the page waits to be seen before asking for sources: the
    // resume already asked (each addon was asked twice), and links asked later are fresher.
    const [seen, setSeen] = React.useState(focused);
    if (focused && !seen) { setSeen(true); }
    const history = useHeldHistory(focused);
    const setSaved = useVideoHistoryStore(s => s.setSaved);

    // First addon (user order) with an answer wins; none: the row's item stays (5.3).
    useEffect(() => {
        const abort = new AbortController();
        const none = () => {
            // A series' row item has no episodes: kept, the page took it for a film (a Play that
            // asks for the series id). Dropped, the page says it couldn't load the title.
            setDetails(d => (kind === 'series' && !(d && 'videos' in d.meta && d.meta.videos.length) ? null : d && { ...d, loading: false }));
            setFailed(true);
        };
        AddonService.meta(kind, id, abort.signal).then(
            r => (r ? setDetails({ meta: r.meta, addonId: r.addonId, loading: false }) : none()),
            e => { if (!isAbortError(e)) { none(); } },
        );
        return () => abort.abort();
    }, [kind, id]);

    const entries = useMemo(() => [...history.values()], [history]);
    const meta = details?.meta;
    const main = meta && mainAction(meta, entries);
    const last = meta && lastUsedFor(entries, meta);
    const film = !meta || isFilm(meta);
    const seasonList = meta ? seasons(meta) : [];
    const mainVideo = meta && 'videos' in meta ? meta.videos.find(v => v.id === main?.videoId) : undefined;
    const season = picked ?? (mainVideo ? seasonOf(mainVideo) : seasonList[0]);
    const episodes = meta && !film ? seasonEpisodes(meta, season) : [];
    const saved = !!(meta && history.get(savedKey(meta))?.saved);
    // A film no switched-on addon gives sources for, and that carries none itself: no Play (S5's edge state).
    const noSources = !!meta && film && !details.loading && active !== null
        && !targets(active, 'stream', meta.type, filmVideoId(meta), meta).length
        && !('videos' in meta && meta.videos.find(v => v.id === filmVideoId(meta))?.streams?.length);

    const openSheet = useCallback((videoId: string) => navigation.setParams({ sheet: { videoId, at: Date.now(), page: true } }), [navigation]);
    const closeSheet = useCallback(() => navigation.setParams({ sheet: undefined }), [navigation]);
    // A film's sources sit under Play (S5): asked once the details are in, and again when the
    // player sends us back for another source (`sheet.at`: fresh links).
    // A film's sources, or a series' next episode's: Play plays the best of them in both (owner,
    // 2026-12-07: a series' Play no longer opens the list).
    const mainVideoId = !meta ? '' : film ? filmVideoId(meta) : main?.videoId ?? '';
    // A new round only when the player (or Resume) sends us back for fresh links: not when this page
    // opens or closes a list (closing a series' list asked every addon again, 2026-12-08).
    const [round, setRound] = useState<number>();
    // Not when the player sent no notice and the answers are under 10 minutes old: 41 rows dropped to 0 and
    // every link was checked again, 1.7 s blocked on the TV (2026-12-18).
    // Decided once per `sheet.at`: a skipped one is not asked again 10 minutes later on a re-render (2026-12-18).
    const [decided, setDecided] = useState<number>();
    if (sheet && !sheet.page && sheet.at !== decided && (film || sheet.videoId === mainVideoId)) {
        setDecided(sheet.at);
        if (!!sheet.notice || !meta || !answersFresh(meta.type, mainVideoId)) { setRound(sheet.at); }
    }
    const filmSources = useSources(meta ?? NO_META, mainVideoId, details?.addonId,
        !!mainVideoId && details?.loading === false && seen, round);
    const channel = !!meta && isChannel(meta);
    // Re-ranked after each play, when Data saver is switched, when the connection changes, and as links are tried.
    // Each result redrew this whole page (300-500 ms on the TV): the TV film and series pages don't
    // listen; their Play line and the panel do (§12.10). Phones and channels draw as before.
    const { answers: sourceAnswers, ranking } = useSourceState(filmSources.store, !IS_TV || channel);
    // The player also gets the next sources, tried when this one fails to start (docs/ux-overhaul.md §6):
    // the ranked rest, or a channel's other feeds (8.6). `answers`: an episode's, from its sheet.
    const play = useCallback((source: Source, video?: Video, answers: Answer[] | null | undefined = filmSources.store.get().answers, startOver?: boolean) => {
        if (!meta) { return; }
        const { ranking } = filmSources.store.get();
        playMark.tap = performance.now();
        trace('play', `PLAY ${meta.name}${video ? ` S${video.season}E${video.episode}` : ''}: ${traceSource(source, ranking)}`);
        const fallback = isChannel(meta) ? nextFeed(answers ?? [], source) : nextSources(answers ?? [], source, ranking);
        navigation.navigate('VideoPlayer', { ...playerParams(meta, video, source, fallback), startOver });
    }, [navigation, meta, filmSources.store]);
    const playFromSheet = useCallback((source: Source, video?: Video, answers?: Answer[] | null) => {
        closeSheet();
        play(source, video, answers);
    }, [closeSheet, play]);
    // S5b: the channel's addon (the one with its details, else the first with feeds) and its first channel row.
    const channelAddon = details?.addonId ?? sourceAnswers?.find(a => a.state === 'done' && a.streams.length)?.addonId;
    const moreRow = useMemo(
        () => (channel && active ? discoverRows(active).find(r => r.addonId === channelAddon && r.catalog.type === 'tv') : undefined),
        [channel, active, channelAddon],
    );
    const addonName = channel ? active?.find(a => a.id === channelAddon)?.manifest.name : undefined;
    // TV films and series: [TvPlay] and [bestNow] choose; ranking here too cost every redraw of the page.
    const best = IS_TV && !channel ? null : bestSource(sourceAnswers ?? [], ranking, last, filmSources.held);
    // At a tap: the page doesn't redraw with the answers on the TV.
    const bestNow = () => bestSource(filmSources.store.get().answers ?? [], filmSources.store.get().ranking, last, filmSources.held);
    // Resume from Recents or Continue watching (and a channel): a "Resuming" screen, then last
    // time's source as soon as its addon answers, like Stremio; no title page or source list flashing
    // by. No such source any more: the list, so the user chooses.
    const [resumed, setResumed] = useState<number | null>(null);
    // The player is opening: the Resuming screen stays until it covers this page (slow TVs take a second
    // or two), and goes when this page shows again (Back from the player).
    const [opening, setOpening] = useState(false);
    useEffect(() => navigation.addListener('focus', () => setOpening(false)), [navigation]);
    const resuming = opening || (!!sheet?.auto && !sheet.notice && resumed !== sheet.at);
    const lastRef = useRef(last);
    useEffect(() => { lastRef.current = last; }, [last]);
    useEffect(() => {
        if (!meta || !resuming || !sheet || details?.loading) { return; }
        const video = 'videos' in meta ? meta.videos.find(v => v.id === sheet.videoId) : undefined;
        const abort = new AbortController();
        AddonService.pick(meta, video, lastRef.current, details?.addonId, abort.signal, rankContext(meta)).then(r => {
            if (abort.signal.aborted) { return; }
            setResumed(sheet.at);
            if (r) {
                setOpening(true);
                navigation.setParams({ sheet: undefined });
                play(r.source, video, r.answers);
            } else {
                navigation.setParams({ sheet: { videoId: sheet.videoId, at: Date.now() } });
            }
        });
        return () => abort.abort();
    }, [meta, resuming, sheet, details?.loading, details?.addonId, navigation, play]);
    // TV: a film's sources live in the "Choose a source" panel (§12.8 part 2), opened by Sources, or
    // by the player sending us back for another source. Local state, not the `sheet` param: that
    // would ask the addons again.
    const [panel, setPanel] = useState(false);
    const [panelSheet, setPanelSheet] = useState(sheet);
    if (sheet !== panelSheet) {
        setPanelSheet(sheet);
        if (IS_TV && sheet && !(sheet.auto && !sheet.notice)) { setPanel(true); }
    }
    const playFromPanel = useCallback((source: Source, video?: Video, answers?: Answer[] | null) => {
        setPanel(false);
        play(source, video, answers);
    }, [play]);
    const stopResuming = useCallback(() => {
        if (sheet) { setResumed(sheet.at); }
        setOpening(false);
        navigation.setParams({ sheet: undefined });
    }, [sheet, navigation]);
    const manage = useCallback(() => {
        navigation.setParams({ sheet: undefined });
        navigation.navigate('Addons');
    }, [navigation]);
    const toggleSaved = () => {
        if (!meta) { return; }
        const videoId = film ? filmVideoId(meta) : meta.id;
        setSaved(savedKey(meta), playName(meta), {
            addonId: '', type: meta.type, metaId: meta.id, videoId, title: meta.name, poster: meta.poster ?? meta.background,
        }, !saved);
    };

    // More (board 6, "More on addon films and series"): Start over, Mark as watched and Remove from
    // Recents for the video Resume plays; only once it has been played.
    const [moreOpen, setMoreOpen] = useState(false);
    const moreEntry = meta && main && !channel ? history.get(historyKey(meta.type, main.videoId)) : undefined;
    const hasMore = !!moreEntry && (moreEntry.viewCount > 0 || moreEntry.lastPausedPosition > 0);
    const startOver = () => {
        if (!meta || !main) { return; }
        const b = bestNow();
        if (b) { play(b, filmSources.video, undefined, true); return; }
        // Sources not in yet: the player finds last time's, as Resume from Continue watching does.
        navigation.navigate('VideoPlayer', { videoPath: '', videoName: meta.name, startOver: true, find: { type: meta.type, id: meta.id, videoId: main.videoId, preview: preview ?? meta } });
    };
    const moreSheet = hasMore && (
        <VideoOptionsBottomSheet
            visible={moreOpen}
            video={moreEntry}
            onClose={() => setMoreOpen(false)}
            onPlay={startOver}
            onStartOver={startOver}
            onClearHistory={() => confirmRemove(moreEntry.videoPath, moreEntry.videoName)}
        />
    );

    // A live channel opens on Resuming while its feed is found. Other resumes go straight to the
    // player, which finds the source itself (ResumeFinder).
    if (resuming) { return <Resuming title={meta?.name ?? preview?.name} channel onCancel={stopResuming} />; }

    if (!meta) {
        return (
            <View style={[styles.flex, styles.center, { backgroundColor: colors.background }]}>
                {failed ? <EmptyState icon="alert-circle" text="Couldn't load this title" action="Back" onAction={navigation.goBack} />
                    : <Loader fullScreen={false} />}
            </View>
        );
    }

    // Every full-screen picture is the title's wide one, never the tall poster: last time's until the details come.
    const picture = meta.background ?? entries.find(e => e.addon?.metaId === meta.id && e.addon.background)?.addon?.background;
    const logo = meta.poster ?? meta.logo;
    const cast = credits(meta);
    const filmLoading = !sourceAnswers || sourceAnswers.some(a => a.state === 'loading');
    const count = 'videos' in meta ? meta.videos.length : 0;
    // Board: a film "2012 · 12 min · Sci-fi · ★ 6.7", a series "2006–2015 · Series · 2 seasons · ★ 7.4".
    // The star keeps its number on a wrap (no-break space).
    const rating = meta.imdbRating && `★ ${meta.imdbRating}`;
    const info = channel
        ? joinMeta(meta.releaseInfo, typeLabel(meta.type), meta.genres.slice(0, 3).join(', '), rating)
        : film
            ? joinMeta(meta.releaseInfo, runtimeOf(meta), meta.genres[0], rating)
            : joinMeta(meta.releaseInfo, typeLabel(meta.type),
                seasonList.length > 0 ? `${seasonList.length} season${seasonList.length === 1 ? '' : 's'}` : `${count} episode${count === 1 ? '' : 's'}`,
                rating);

    // TV film page (§12.8): the picture fills the right of the screen, faded to black at the left and
    // bottom; title, details, plot, then Play / Sources / Save and what Play plays. Its sources are
    // in the panel.
    if (IS_TV && film && !channel) {
        // Board 6: Resume with its ring and time left, as the phone page and the series page.
        const tvButton = mainButton(meta, entries);
        return (
            <View style={[styles.flex, { backgroundColor: colors.background }]}>
                <View style={styles.tvPicture}>
                    {picture && <Image source={imageSource(picture)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
                    <Gradient horizontal colors={[colors.background, 'rgba(0,0,0,0.85)', 'rgba(0,0,0,0.25)', 'rgba(0,0,0,0)']} locations={[0, 0.16, 0.53, 0.75]} style={StyleSheet.absoluteFill} pointerEvents="none" />
                    <Gradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)', colors.background]} locations={[0.52, 0.78, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
                </View>
                <View style={[styles.tvInfo, { width: windowWidth * 0.45 }]}>
                    <Text style={[styles.tvTitle, { color: colors.text }]} numberOfLines={2} accessibilityRole="header">{meta.name}</Text>
                    {details.loading ? <InfoBone color={colors.fillStrong} />
                        : !!info && <Text style={[type.caption, { color: colors.textSecondary }]}>{info}</Text>}
                    {/* As much of the story as fits above the buttons (owner, 2026-12-10). */}
                    {meta.description ? <Text style={[type.body, { color: colors.textSecondary }]} numberOfLines={6}>{meta.description}</Text>
                        : details.loading && <DescriptionBones color={colors.fillStrong} />}
                    <TvPlay sources={filmSources} last={last}>{(best, loading) => {
                        const busy = details.loading || (!best && loading);
                        return (<>
                        <View style={styles.tvButtons}>
                            {noSources ? (
                                <Text style={[type.body, { color: colors.textSecondary }]}>No addon offers sources for this</Text>
                            ) : (<>
                                {tvButton?.progress !== undefined ? (
                                    <ResumeButton label={tvButton.label} sub={tvButton.sub} progress={tvButton.progress} loading={busy} disabled={!best} preferFocus onPress={() => best && play(best, filmSources.video)} />
                                ) : (
                                    <Button
                                        label={busy && !details.loading ? 'Finding sources…' : main?.label ?? 'Play'}
                                        icon="play"
                                        variant="primary"
                                        size="lg"
                                        loading={busy}
                                        disabled={!best}
                                        preferFocus
                                        onPress={() => best && play(best, filmSources.video)}
                                    />
                                )}
                                {hasMore && <IconButton icon="rotate-ccw" variant="filled" onPress={startOver} accessibilityLabel="Start over" size={60} iconSize={24} />}
                                <Button label="Sources" icon="list" size="lg" disabled={details.loading} onPress={() => setPanel(true)} />
                            </>)}
                            <IconButton
                                icon="bookmark"
                                variant="filled"
                                active={saved}
                                onPress={toggleSaved}
                                accessibilityLabel={saved ? 'Saved for later. Remove' : 'Save for later'}
                            />
                            {hasMore && <IconButton icon="more-horizontal" variant="filled" onPress={() => setMoreOpen(true)} accessibilityLabel="More" />}
                        </View>
                        {!!best && <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>{playLine(best)}</Text>}
                        </>);
                    }}</TvPlay>
                </View>
                {moreSheet}
                <SourceSheet
                    request={panel && !details.loading ? { videoId: filmVideoId(meta), at: sheet?.at ?? 0, notice: sheet?.notice } : undefined}
                    meta={meta}
                    metaAddonId={details.addonId}
                    last={last}
                    sources={filmSources}
                    onClose={() => setPanel(false)}
                    onPlay={playFromPanel}
                    onManage={manage}
                />
            </View>
        );
    }

    // TV series page (board 1b): seasons in a column at the left, episodes at the right.
    if (IS_TV && !channel) {
        return (
            <>
                <TvSeries
                    meta={meta}
                    info={joinMeta(meta.releaseInfo, typeLabel(meta.type), `${seasonList.length} season${seasonList.length === 1 ? '' : 's'}`,
                        meta.genres.slice(0, 2).join(', '), meta.imdbRating && `★ ${meta.imdbRating}`)}
                    picture={picture}
                    button={mainButton(meta, entries)}
                    loading={details.loading}
                    onMain={() => { const b = bestNow(); return b ? play(b, filmSources.video) : main && openSheet(main.videoId); }}
                    saved={saved}
                    onToggleSaved={toggleSaved}
                    onMore={hasMore ? () => setMoreOpen(true) : undefined}
                    onStartOver={hasMore ? startOver : undefined}
                    seasons={seasonList}
                    season={season}
                    onSeason={setPicked}
                    history={history}
                    onEpisode={v => openSheet(v.id)}
                />
                {moreSheet}
                <SourceSheet
                    request={details.loading || resuming ? undefined : sheet}
                    meta={meta}
                    sources={sheet?.videoId === mainVideoId ? filmSources : undefined}
                    metaAddonId={details.addonId}
                    last={last}
                    onClose={closeSheet}
                    onPlay={playFromSheet}
                    onManage={manage}
                />
            </>
        );
    }

    const description = !meta.description ? details.loading && <DescriptionBones color={colors.fillStrong} /> : (
        <Touchable onPress={() => setMore(m => !m)} scaleTo={1} accessibilityLabel={more ? 'Show less' : 'Show more'} accessibilityHint={meta.description}>
            {tvFocused => <Text style={[type.body, { color: focusColors(colors, tvFocused).textSecondary }]} numberOfLines={more ? undefined : 3}>{meta.description}</Text>}
        </Touchable>
    );
    const sourceList = film && !noSources && !details.loading && (
        <View style={styles.sources}>
            <SourceList
                meta={meta}
                answers={sourceAnswers}
                held={filmSources.held}
                last={last}
                ranking={ranking}
                notice={sheet?.notice}
                title="Sources"
                onPlay={s => play(s, filmSources.video)}
                onRetry={filmSources.retry}
                onTryAgain={filmSources.tryAgain}
                onRefresh={filmSources.refresh}
                onStop={filmSources.stop}
                onManage={manage}
                onFocusRow={filmSources.setFocusedRow}
            />
            {channel && (
                <Text style={[type.caption, { color: colors.textTertiary }]}>
                    Live channels play from now. You can go back a little, as far as the channel allows.
                </Text>
            )}
        </View>
    );
    const busyMain = details.loading || (!best && filmLoading);
    const mainLabel = (label: string) => (!best && filmLoading && !details.loading ? 'Finding sources…' : label);
    const onMain = () => (best ? play(best, filmSources.video) : !film && main && openSheet(main.videoId));

    // Phone (board 1 phone-title, 1b phone-series): the picture with the title and details at its
    // foot, Back and Save over it; then Play (or Resume with its ring), what Play plays, the plot,
    // the credits, and the sources or episodes.
    const button = mainButton(meta, entries);
    // A series reads as a film until its episodes come: laid out as the series it is meanwhile.
    const seriesLoading = details.loading && kind === 'series';
    const header = !channel ? (
        <View>
            <View style={{ height: Math.min(windowWidth * (film && !seriesLoading ? 470 : 440) / 390, 560), backgroundColor: colors.surfaceVariant }}>
                {picture && <Image source={imageSource(picture)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
                <Gradient colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.85)', '#000']} locations={[0, 0.22, 0.45, 0.8, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
                <View style={styles.phoneName}>
                    <Text style={styles.phoneTitle} accessibilityRole="header">{meta.name}</Text>
                    {details.loading ? <InfoBone color={OVER_PICTURE_BONE} /> : !!info && <Text style={[type.caption, styles.phoneInfo]}>{info}</Text>}
                </View>
            </View>
            <View style={styles.phoneBody}>
                {noSources ? (
                    <Text style={[type.body, { color: colors.textSecondary }]}>No addon offers sources for this</Text>
                ) : button && (button.progress !== undefined ? (
                    <ResumeButton label={button.label} sub={button.sub} progress={button.progress} loading={busyMain} disabled={film && !best} block onPress={onMain} />
                ) : (
                    <Button label={mainLabel(button.label)} icon="play" variant="primary" size="lg" block loading={busyMain} disabled={film && !best} onPress={onMain} />
                ))}
                {film && !!best && <Text style={[type.caption, styles.centerText, { color: colors.textSecondary }]} numberOfLines={1}>{playLine(best)}</Text>}
                {description}
                {(cast.director || cast.cast) && (
                    <Text style={[type.caption, { color: colors.textTertiary }]}>
                        {joinMeta(cast.director && `Director: ${cast.director}`, cast.cast && `Cast: ${cast.cast}`)}
                    </Text>
                )}
                {sourceList}
                {(!film || seriesLoading) && (
                    // Seasons as Netflix, Max and Hulu show them (owner, 2026-12-09; board page 1b):
                    // "Season 1 ▾" on the Episodes line, opening the seasons with episode counts.
                    <View style={[styles.episodesHead, styles.episodesHeadRow]}>
                        <Text style={[type.section, styles.episodesTitle, { color: colors.text }]} accessibilityRole="header">Episodes</Text>
                        {seasonList.length > 1 && <SeasonButton meta={meta} seasons={seasonList} season={season} onChoose={setPicked} />}
                    </View>
                )}
            </View>
        </View>
    ) : (
        <View>
            <View style={[styles.channelHead, { paddingTop: insets.top + (IS_TV ? metrics.space.xl : CHANNEL_TOP) }]}>
                <View style={[styles.logo, { backgroundColor: colors.surfaceVariant }]}>
                    {logo
                        ? <Image source={imageSource(logo)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
                        : <Feather name="tv" size={32} color={colors.textTertiary} />}
                </View>
                <View style={styles.flex}>
                    <Text style={[type.title, { color: colors.text }]} accessibilityRole="header">{meta.name}</Text>
                    <View style={styles.liveLine}>
                        <View style={[styles.livePill, { backgroundColor: colors.error }]}>
                            <Text style={[type.caption, styles.liveText]}>LIVE</Text>
                        </View>
                        {!!addonName && <Text style={[type.caption, styles.flex, { color: colors.textSecondary }]} numberOfLines={1}>{addonName}</Text>}
                    </View>
                </View>
            </View>
            <View style={[styles.top, styles.topChannel, IS_TV && styles.topTv]}>
                {!!info && <Text style={[type.caption, { color: colors.textSecondary }]}>{info}</Text>}
                {description}
                <View style={styles.actions}>
                    {noSources ? (
                        <Text style={[type.body, styles.flex, { color: colors.textSecondary }]}>No addon offers sources for this</Text>
                    ) : main ? (
                        <Button
                            label={mainLabel('Watch live')}
                            icon="play"
                            variant="primary"
                            size="lg"
                            block
                            loading={busyMain}
                            disabled={film && !best}
                            preferFocus
                            onPress={onMain}
                            style={styles.flex}
                        />
                    ) : <View style={styles.flex} />}
                </View>
                {sourceList}
            </View>
            {moreRow && <MoreChannels row={moreRow} current={meta.id} onOpen={item => navigation.push('Title', { type: item.type, id: item.id, preview: item })} />}
        </View>
    );

    const renderEpisode = ({ item: v }: { item: Video }) => {
        const e = history.get(historyKey(meta.type, v.id));
        const watched = !!e && isFinished(e.lastPausedPosition, e.duration);
        const progress = watched ? 1 : progressOf(e?.duration, e?.lastPausedPosition);
        // Board: "Watched · 10 min", "11 min · 6 min left", "15 min"; the year only without a length.
        const length = e && e.duration > 0 ? minutesLabel(e.duration) : runtimeOf(meta);
        const when = !length && v.released ? /^\d{4}/.exec(v.released)?.[0] : undefined;
        const sub = watched ? joinMeta('Watched', length) : joinMeta(length ?? when, e && minutesLeft(e.lastPausedPosition, e.duration));
        const name = v.episode !== undefined ? `${v.episode}. ${v.title}` : v.title;
        return (
            <Touchable onPress={() => openSheet(v.id)} scaleTo={1} stateLayer accessibilityLabel={name} accessibilityHint={sub} style={styles.episode}>
                {tvFocused => (<>
                <View style={[styles.thumb, { backgroundColor: colors.surfaceVariant }]}>
                    {v.thumbnail
                        ? <Image source={imageSource(v.thumbnail)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
                        : <Feather name="film" size={20} color={colors.textTertiary} />}
                    {progress > 0 && <ProgressLine progress={progress} style={styles.progress} />}
                </View>
                    <View style={styles.flex}>
                        <Text style={[type.row, { color: focusColors(colors, tvFocused).text }]} numberOfLines={2}>{name}</Text>
                        {!!sub && <Text style={[type.caption, { color: focusColors(colors, tvFocused).textSecondary }]}>{sub}</Text>}
                        {!!v.overview && <Text style={[type.caption, { color: tvFocused ? colors.onPrimaryMuted : colors.textTertiary }]} numberOfLines={2}>{v.overview}</Text>}
                    </View>
                </>)}
            </Touchable>
        );
    };

    return (
        <View style={[styles.flex, { backgroundColor: colors.background }]}>
            <FlashList
                data={episodes}
                keyExtractor={v => v.id}
                renderItem={renderEpisode}
                extraData={history}
                ListHeaderComponent={header}
                ListEmptyComponent={seriesLoading ? <EpisodeBones color={colors.fillStrong} /> : null}
                contentContainerStyle={{ paddingBottom: metrics.space.xxl + insets.bottom + metrics.overscanY }}
                showsVerticalScrollIndicator={false}
            />
            {/* Scrolled, the list ran under Back and Save (black circles on black): a fade keeps them clear. */}
            {!IS_TV && <Gradient colors={['rgba(0,0,0,0.85)', 'rgba(0,0,0,0)']} style={[styles.topFade, { height: insets.top + 72 }]} pointerEvents="none" />}
            {!IS_TV && (
                <IconButton
                    icon="arrow-left"
                    onPress={navigation.goBack}
                    accessibilityLabel="Back"
                    color="#fff"
                    fill="rgba(0,0,0,0.6)"
                    style={[styles.back, { top: insets.top + metrics.space.sm }]}
                />
            )}
            {!IS_TV && !channel && (
                <IconButton
                    icon="bookmark"
                    onPress={toggleSaved}
                    active={saved}
                    activeColor="#fff"
                    accessibilityLabel={saved ? 'Saved for later. Remove' : 'Save for later'}
                    color="#fff"
                    fill="rgba(0,0,0,0.45)"
                    style={[styles.save, hasMore && styles.saveBesideMore, { top: insets.top + metrics.space.sm }]}
                />
            )}
            {!IS_TV && hasMore && (
                <IconButton
                    icon="more-horizontal"
                    onPress={() => setMoreOpen(true)}
                    accessibilityLabel="More"
                    color="#fff"
                    fill="rgba(0,0,0,0.45)"
                    style={[styles.save, { top: insets.top + metrics.space.sm }]}
                />
            )}
            {moreSheet}
            {/* Once the details are in, so the addons are asked once, with the episode's own ids. */}
            <SourceSheet
                request={details.loading || film || resuming ? undefined : sheet}
                meta={meta}
                // The episode Play would play: the sources already asked for, not a second ask.
                sources={sheet?.videoId === mainVideoId ? filmSources : undefined}
                metaAddonId={details.addonId}
                last={last}
                onClose={closeSheet}
                onPlay={playFromSheet}
                onManage={manage}
            />
        </View>
    );
}

/** S5b's "More from <addon>": the first page of that addon's first channel row, without this channel. */
function MoreChannels({ row, current, onOpen }: { row: Row; current: string; onOpen: (item: MetaPreview) => void }) {
    const [items, setItems] = useState<MetaPreview[]>([]);
    useEffect(() => {
        const abort = new AbortController();
        AddonService.page(row, {}, abort.signal).then(list => setItems(list.filter(i => i.id !== current)), () => {});
        return () => abort.abort();
    }, [row, current]);
    if (!items.length) { return null; }
    return (
        <View style={styles.more}>
            <RowHeader title={`More from ${row.addonName}`} />
            <PosterRow items={items} shape="square" onPress={onOpen} />
        </View>
    );
}

/** "Season 1 ▾": the chosen season on a grey chip; it opens the seasons, the chosen one ticked (TV: a side panel on the ticked row). */
function SeasonButton({ meta, seasons: list, season, onChoose }: { meta: Meta | MetaPreview; seasons: number[]; season: number; onChoose: (s: number) => void }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <MenuChip label={seasonLabel(season)} onPress={() => setOpen(true)} accessibilityLabel={`Season, ${seasonLabel(season)}`} />
            <Sheet visible={open} onClose={() => setOpen(false)} title={meta.name} side>
                <ListGroup inset style={styles.seasonList}>
                    {list.map(s => (
                        <ListRow
                            key={s}
                            title={seasonLabel(s)}
                            value={String(seasonEpisodes(meta, s).length)}
                            selected={s === season}
                            onPress={() => {
                                onChoose(s);
                                setOpen(false);
                            }}
                        />
                    ))}
                </ListGroup>
            </Sheet>
        </>
    );
}

/** The white-on-picture text's bone (as the dark theme's fillStrong). */
const OVER_PICTURE_BONE = 'rgba(255, 255, 255, 0.16)';
const DESCRIPTION_WIDTHS = ['100%', '92%', '60%'] as const;

/** The info line while the details load: one caption-height bone. */
function InfoBone({ color }: { color: string }) {
    return <Bones><View style={[styles.infoBone, { backgroundColor: color }]} /></Bones>;
}

/** The plot while the details load: three body lines. */
function DescriptionBones({ color }: { color: string }) {
    return (
        <Bones>
            {DESCRIPTION_WIDTHS.map(w => <View key={w} style={[styles.bodyBone, { width: w, backgroundColor: color }]} />)}
        </Bones>
    );
}

/** A series' episodes while the details load: four rows shaped as the real ones. */
function EpisodeBones({ color }: { color: string }) {
    const bone = { backgroundColor: color };
    return (
        <Bones>
            {[0, 1, 2, 3].map(i => (
                <View key={i} style={styles.episode}>
                    <View style={[styles.thumb, bone]} />
                    <View style={styles.flex}>
                        <View style={[styles.rowBone, bone]} />
                        <View style={[styles.captionBone, bone]} />
                    </View>
                </View>
            ))}
        </Bones>
    );
}

const styles = StyleSheet.create({
    topFade: { position: 'absolute', left: 0, right: 0, top: 0 },
    resuming: { gap: metrics.space.md, padding: metrics.gutter },
    centerText: { textAlign: 'center' },
    flex: { flex: 1 },
    center: { alignItems: 'center', justifyContent: 'center' },
    top: { marginTop: -64, gap: metrics.space.md, paddingHorizontal: metrics.gutter, paddingBottom: metrics.space.md },
    actions: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm },
    sources: { gap: metrics.space.sm, marginTop: metrics.space.sm },
    episodesHead: { gap: metrics.space.sm, marginTop: metrics.space.sm },
    episodesHeadRow: { flexDirection: 'row', alignItems: 'center' },
    episodesTitle: { flex: 1 },
    seasonList: { paddingBottom: metrics.space.lg },
    chips: { gap: metrics.space.sm },
    episode: {
        flexDirection: 'row', alignItems: 'center', gap: metrics.space.md,
        marginHorizontal: metrics.gutter - metrics.space.sm, padding: metrics.space.sm, borderRadius: metrics.radius.md,
    },
    thumb: {
        width: THUMB_W, aspectRatio: 16 / 9, borderRadius: metrics.radius.sm, overflow: 'hidden',
        alignItems: 'center', justifyContent: 'center',
    },
    progress: { position: 'absolute', left: 0, right: 0, bottom: 0 },
    // Bones at the text's cap height, centred in its line box (caption 16, body and row 20).
    infoBone: { width: '56%', height: 9, marginVertical: 3.5, borderRadius: metrics.radius.xs },
    bodyBone: { height: 10, marginVertical: 5, borderRadius: metrics.radius.xs },
    rowBone: { width: '70%', height: 11, marginVertical: 4.5, borderRadius: metrics.radius.xs },
    captionBone: { width: '30%', height: 9, marginVertical: 3.5, borderRadius: metrics.radius.xs },
    back: { position: 'absolute', left: metrics.space.sm },
    save: { position: 'absolute', right: metrics.space.sm },
    // More takes the corner; Save sits just left of it.
    saveBesideMore: { right: metrics.space.sm + metrics.touch },
    phoneName: { position: 'absolute', left: metrics.gutter, right: metrics.gutter, bottom: 8, gap: 6 },
    phoneTitle: { fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.6, color: '#fff' },
    phoneInfo: { color: 'rgba(255,255,255,0.78)' },
    phoneBody: { gap: metrics.space.md, paddingHorizontal: metrics.gutter, paddingTop: metrics.space.md, paddingBottom: metrics.space.md },
    channelHead: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.md, paddingHorizontal: metrics.gutter },
    logo: { width: LOGO, height: LOGO, borderRadius: metrics.radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
    liveLine: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm, marginTop: metrics.space.xs },
    livePill: { borderRadius: metrics.radius.sm, paddingHorizontal: metrics.space.sm, paddingVertical: 2 },
    liveText: { color: '#fff', fontWeight: '700' },
    topChannel: { marginTop: metrics.space.md },
    // TV: the details stay left of the backdrop's picture.
    topTv: { maxWidth: '55%' },
    more: { gap: metrics.space.sm, paddingTop: metrics.space.md },
    // TV film page: the picture over the right ~80%, the details at the bottom left (board: 960×540).
    tvPicture: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '81%' },
    tvInfo: { position: 'absolute', left: metrics.gutter, bottom: 54, gap: metrics.space.md },
    tvTitle: { fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -1 },
    tvButtons: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.md, marginTop: metrics.space.sm },
});

/** Resume from Recents or Continue watching: says what's happening while last time's source is found. */
function Resuming({ title, channel, onCancel }: { title?: string; channel: boolean; onCancel: () => void }) {
    const { colors } = useTheme();
    return (
        <View style={[styles.flex, styles.center, styles.resuming, { backgroundColor: colors.background }]}>
            <ActivityIndicator color={colors.primary} size="large" />
            <Text style={[type.heading, styles.centerText, { color: colors.text }]} numberOfLines={2}>
                {channel ? 'Opening' : 'Resuming'}{title ? ` ${title}` : ''}
            </Text>
            <Text style={[type.caption, styles.centerText, { color: colors.textSecondary }]}>
                {channel ? 'Finding the channel’s feed' : 'Finding the source you watched it with'}
            </Text>
            <Button label="Cancel" onPress={onCancel} preferFocus />
        </View>
    );
}

/** The TV film page's buttons and what Play plays: redrawn when Play's choice changes, the rest of the page not. */
function TvPlay({ sources, last, children }: { sources: Sources; last?: LastUsed; children: (best: Source | null, loading: boolean) => React.ReactNode }) {
    const { store, held } = sources;
    // Ranked once per update; the same object back while Play's choice is the same, so a finished link
    // check (one every few seconds) draws nothing here.
    const read = useMemo(() => {
        let from: ReturnType<typeof store.get> | undefined;
        let pick: { best: Source | null; loading: boolean } | undefined;
        return () => {
            const now = store.get();
            if (pick && now === from) { return pick; }
            from = now;
            const best = bestSource(now.answers ?? [], now.ranking, last, held);
            const loading = !now.answers || now.answers.some(a => a.state === 'loading');
            if (!pick || pick.loading !== loading || !samePick(pick.best, best)) { pick = { best, loading }; }
            return pick;
        };
    }, [store, last, held]);
    const { best, loading } = useSyncExternalStore(store.subscribe, read);
    return <>{children(best, loading)}</>;
}
/** The same link with the same facts: a check that read the file makes a new Source ([withFacts]). */
const samePick = (a: Source | null, b: Source | null) =>
    a === b || (!!a && !!b && a.stream === b.stream && JSON.stringify(a) === JSON.stringify(b));

// Sources for a video (docs/addons.md S6, S6b; docs/ux-overhaul.md §3, §12.8 part 2): every addon
// asked at once, Recommended, quality tabs, every source by addon in one row layout, Stop and Retry,
// "Open in another app". Inline under a film's Play on phones, a sheet for an episode; on TV the
// sheet is the "Choose a source" panel at the right, for films too.
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, TVFocusGuideView, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import Feather from '@react-native-vector-icons/feather';
import { LineTabs } from '@/components/LineTabs';
import { Button, focusColors, ListGroup, ListRow, MenuChip, Sheet, showSnackbar, Touchable, type IconName } from '@/components/ui';
import { usePulseStyle } from '@/components/Skeleton';
import { joinMeta } from '@/components/VideoRow';
import { useTheme } from '@/hooks/useTheme';
import { AddonService } from '@/services/addons/AddonService';
import { cancelWaiting, checkedLinks, checkLinks, forgetLinks, isResting, LinkChecks } from '@/services/addons/linkCheck';
import { rankContext } from '@/services/addons/playRecord';
import { throttle } from '@/hooks/video-player/types';
import { onNetworkChange } from '@/native/GlideNative';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';
import { useIsFocused } from '@react-navigation/native';
import { useAddonStore } from '@/store/addonStore';
import {
    autoPick, checkProgress, episodeLabel, externalLink, features, historyKey, isChannel, isFilm, linksToCheck, playedBefore, qualityLabel, sourcesView, type Answer, type SourcesView,
} from '@/services/addons/play';
import { allExpired, type RankContext } from '@/services/addons/rank';
import { trace, traceDrawn } from '@/utils/trace';
import { readLabels, type LastUsed, type Source } from '@/services/addons/streams';
import type { Meta, MetaPreview, Video } from '@/services/addons/types';
import { metrics, TV_SCALE, type } from '@/theme/theme';
import type { RootStackParamList } from '@/types';
import { isAbortError } from '@/utils/network';
import { IS_TV } from '@/utils/tv';

export type SheetRequest = NonNullable<RootStackParamList['Title']['sheet']>;

const videoOf = (meta: Meta | MetaPreview, videoId: string) =>
    'videos' in meta ? meta.videos.find(v => v.id === videoId) : undefined;

/**
 * A video's last answers, kept as long as link results: reopening its list within 10 minutes asks no
 * addon again. Each ask hands out new links, all untested, so rows went back to waiting (2026-12-08).
 * An answer with an addon that failed isn't kept: reopening asks again.
 */
const KEEP_ANSWERS_MS = 10 * 60_000;
/** An addon whose links have all expired is asked again for a title at most this often. */
const REASK_MS = 5 * 60_000;
const reasked = new Map<string, number>();
const kept = new Map<string, { at: number; answers: Answer[] }>();
const keptAnswers = (key: string) => {
    const k = kept.get(key);
    return k && Date.now() - k.at <= KEEP_ANSWERS_MS ? k.answers : undefined;
};
/** Kept answers for this video are still fresh: the player coming back needs no new round (2026-12-18). */
export const answersFresh = (type: string, videoId: string) => !!keptAnswers(`${type}/${videoId}`);

/** One title's answers and ranking context, outside drawing (§12.10): lists re-render at most every 250 ms, the first change at once. */
function sourcesStore(meta: Meta | MetaPreview, initial: Answer[] | null) {
    let next = initial;
    let stale = false;
    let snap = { answers: initial, ranking: rankContext(meta) };
    const listeners = new Set<() => void>();
    // TV: the Recommended row with focus. Outside the snapshot, so a focus move draws nothing.
    let row: string | undefined;
    const rowListeners = new Set<() => void>();
    const emit = throttle(() => {
        snap = { answers: next, ranking: stale ? rankContext(meta) : snap.ranking };
        stale = false;
        listeners.forEach(l => l());
    }, 250);
    return {
        subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
        get: () => snap,
        focusedRow: () => row,
        setFocusedRow: (q: string) => { if (q !== row) { row = q; rowListeners.forEach(l => l()); } },
        onFocusedRow: (l: () => void) => { rowListeners.add(l); return () => { rowListeners.delete(l); }; },
        setAnswers: (f: (a: Answer[] | null) => Answer[] | null) => { next = f(next); emit(); },
        /** The ranking's inputs changed: made again with the next update. */
        refresh: () => { stale = true; emit(); },
        setMeta: (m: Meta | MetaPreview) => { meta = m; stale = true; emit(); },
    };
}

/**
 * Asks every addon for this video's sources while `enabled`; again when `round` changes (fresh
 * links: debrid links expire). `answers` is null until the engine names who it asks, [] when no
 * addon offers sources for it. The top links are tried as they rank (§4: `ranking`, kept up to date here).
 */
export function useSources(meta: Meta | MetaPreview, videoId: string, metaAddonId: string | undefined, enabled: boolean, round?: number) {
    const key = `${meta.type}/${videoId}`;
    // The meta by reference: a new copy of the same title (its details arriving) asked every addon a
    // second time, 300 ms after the first (2026-12-07).
    const metaRef = useRef(meta);
    const [store] = useState(() => sourcesStore(meta, keptAnswers(key) ?? null));
    // Not subscribed here: a link result re-rendered the page that called this (300-500 ms on the TV).
    // What shows answers reads them with [useSourceState]; the effects below listen to the store.
    // Shown from what was kept: the first ask is skipped (a new round still asks).
    const fromKept = useRef(store.get().answers ? key : undefined);
    const firstRound = useRef(round);
    const abort = useRef<AbortController | null>(null);
    // What the list shows on top and Play plays, per quality: kept while it stays good ([holdPicks]);
    // shared by the title page's Play and the list, and new with each round of answers.
    const [held] = useState(() => new Map<string, string>());
    useEffect(() => {
        if (metaRef.current !== meta) { metaRef.current = meta; store.setMeta(meta); }
    }, [meta, store]);
    const video = videoOf(meta, videoId);

    // Answers land in the slot `onStart` made for their addon, so the order is the user's.
    const ask = useCallback((only?: string) => {
        const signal = abort.current?.signal;
        const m = metaRef.current;
        const answer = (a: Answer) => store.setAnswers(list => list?.map(x => (x.addonId === a.addonId ? a : x)) ?? null);
        if (!only) { held.clear(); }
        AddonService.streams(m.type, videoId, {
            meta: m,
            video: videoOf(m, videoId),
            metaAddonId,
            only,
            onStart: asked => store.setAnswers(list => (only ? list : asked.map(a => ({ ...a, state: 'loading' })))),
        // Labels read in slices first, so a big answer doesn't block the page ([readLabels]).
        }, r => ('error' in r ? answer({ ...r, state: 'error' })
            : void readLabels(r.addonId, r.addonName, r.streams).then(() => { if (!signal?.aborted) { answer({ ...r, state: 'done' }); } })), signal).catch(e => {
            if (!isAbortError(e) && !signal?.aborted) { console.warn('[Addons] Sources failed:', e); }
        });
    }, [videoId, metaAddonId, held, store]);

    useEffect(() => {
        if (!enabled) { return; }
        abort.current = new AbortController();
        if (fromKept.current === key && round === firstRound.current) { fromKept.current = undefined; } else { ask(); }
        return () => abort.current?.abort();
    }, [ask, enabled, round, key]);
    useEffect(() => {
        const keep = () => {
            const { answers } = store.get();
            if (answers?.length && answers.every(a => a.state === 'done') && !kept.get(key)?.answers.includes(answers[0])) {
                kept.set(key, { at: Date.now(), answers });
            }
        };
        keep();
        return store.subscribe(keep);
    }, [store, key]);

    // Every link gets tried, best first, so dead ones and wrong labels show before a tap; each once.
    // Data saver too: testing only 3 left a quality on one slow copy, and 80 tests read ~5 MB.
    const focused = useIsFocused();
    // What the ranking reads changed: link results, the connection, Data saver, the Recommended
    // language, the play record. Only while the page shows (under the player it must not re-rank);
    // coming back catches up.
    const away = useRef(false);
    useEffect(() => {
        if (!focused) { away.current = true; return; }
        if (away.current) { away.current = false; store.refresh(); }
        const refresh = store.refresh;
        const off = [
            LinkChecks.subscribe(refresh),
            onNetworkChange(refresh),
            useAddonStore.subscribe((s, p) => { if (s.dataSaver !== p.dataSaver || s.recommendLanguage !== p.recommendLanguage) { refresh(); } }),
            useVideoHistoryStore.subscribe((s, p) => { if (s.history !== p.history) { refresh(); } }),
        ];
        return () => off.forEach(f => f());
    }, [store, focused]);
    useEffect(() => {
        if (!focused) { return; }
        const run = () => {
            const { answers, ranking } = store.get();
            if (answers && !isChannel(meta)) { checkLinks(linksToCheck(answers, ranking, store.focusedRow(), isResting), ranking.network ?? ''); }
        };
        run();
        const off = [store.subscribe(run), store.onFocusedRow(run)];
        return () => off.forEach(f => f());
    }, [focused, meta, store]);
    // Left (the player, another page) or closed: tests still waiting are dropped; back, the effect above asks again.
    // Only the instance that asks (`enabled`) drops them: a sheet handed `sources` must not empty the page's queue (2026-12-18).
    useEffect(() => (enabled ? cancelWaiting : undefined), [focused, enabled]);

    // After Stop the controller is spent: a Retry gets a new one.
    const fresh = () => {
        if (!abort.current || abort.current.signal.aborted) { abort.current = new AbortController(); }
    };
    const retry = useCallback((addonId: string) => {
        fresh();
        store.setAnswers(list => list?.map(x => (x.addonId === addonId ? { addonId, addonName: x.addonName, state: 'loading' } : x)) ?? null);
        ask(addonId);
    }, [ask, store]);
    // An addon whose links have all passed their own expiry is asked once more (HdHub's store keeps
    // handing out old links); at most every 5 minutes per title, so one that only has old links
    // isn't asked in a loop. Checked as answers come and each minute (a test finds where a link leads).
    useEffect(() => {
        if (!enabled || isChannel(meta)) { return; }
        const look = () => {
            const { answers, ranking } = store.get();
            if (!answers) { return; }
            const checked = checkedLinks(ranking.network ?? '');
            for (const a of answers) {
                if (a.state !== 'done' || !allExpired(a.streams.flatMap(s => (s.url ? [s.url] : [])), checked)) { continue; }
                const k = `${key} ${a.addonId}`;
                if (Date.now() - (reasked.get(k) ?? 0) < REASK_MS) { continue; }
                reasked.set(k, Date.now());
                trace('play', `all links from ${a.addonName} expired: asking it again`);
                retry(a.addonId);
            }
        };
        look();
        const off = store.subscribe(look);
        const t = setInterval(look, 60_000);
        return () => { off(); clearInterval(t); };
    }, [enabled, meta, key, retry, store]);
    const tryAgain = useCallback(() => {
        fresh();
        store.setAnswers(list => list?.map(x => ({ addonId: x.addonId, addonName: x.addonName, state: 'loading' })) ?? null);
        ask();
    }, [ask, store]);
    // Refresh: link and speed tests are kept 10 minutes; the user wants them now, so this title's
    // are forgotten and its addons asked again (fresh links) and tested again.
    const refresh = useCallback(() => {
        forgetLinks((store.get().answers ?? []).flatMap(a => (a.state === 'done' ? a.streams.flatMap(s => (s.url ? [s.url] : [])) : [])));
        tryAgain();
    }, [store, tryAgain]);
    // Stop keeps what arrived; the addons still asked show "Not responding · Retry".
    const stop = useCallback(() => {
        abort.current?.abort();
        store.setAnswers(list => list?.map(x => (x.state === 'loading' ? { addonId: x.addonId, addonName: x.addonName, state: 'error' } : x)) ?? null);
    }, [store]);

    return { store, video, retry, tryAgain, refresh, stop, held, setFocusedRow: store.setFocusedRow };
}

/** The answers and ranking, redrawn at most every 250 ms: for the small parts that show them. */
export function useSourceState(store: Sources['store'], on = true) {
    return useSyncExternalStore(on ? store.subscribe : noSubscribe, store.get);
}
const noSubscribe = () => () => {};

export type Sources = ReturnType<typeof useSources>;


interface ListProps {
    meta: Meta | MetaPreview;
    /** The film's or episode's id: its history says which sources were played before. */
    videoId: string;
    answers: Answer[] | null;
    /** Picks already shown, kept while good ([useSources]'s `held`). */
    held?: Map<string, string>;
    last?: LastUsed;
    /** The ranking's inputs (§4): what dims and what's recommended. */
    ranking?: RankContext;
    notice?: SheetRequest['notice'];
    /** "Sources" inline, "Choose a source" in the sheet and panel. */
    title: string;
    /** Under the title: the episode. */
    subtitle?: string;
    onPlay: (source: Source) => void;
    onRetry: (addonId: string) => void;
    onTryAgain: () => void;
    /** The refresh icon: test every link again now. */
    onRefresh?: () => void;
    onStop: () => void;
    onManage: () => void;
    /** TV: a Recommended row got focus (its quality): its backup is checked next. */
    onFocusRow?: (quality: string) => void;
    /** TV: the D-pad starts on the first Recommended source (the sheet and panel); inline, Play keeps it. */
    focusFirst?: boolean;
}

/** The sources themselves, with every state; the caller scrolls. */
export function SourceList({ meta, videoId, answers, held, last, ranking, notice, title, subtitle, onPlay, onRetry, onTryAgain, onRefresh, onStop, onManage, onFocusRow, focusFirst }: ListProps) {
    const { colors } = useTheme();
    const [tab, setTab] = useState<string | null>(null);
    // The addon filter: All addons unless chosen; a new list (another title) starts at All.
    const [addon, setAddon] = useState<string | null>(null);
    const view = sourcesView(answers ?? [], tab, last, ranking, held, addon);
    const entry = useVideoHistoryStore(s => s.history.get(historyKey(meta.type, videoId)));
    // A channel's feeds: a plain list, nothing to recommend between.
    const live = isChannel(meta);
    const waiting = !answers || view.loading;
    const progress = answers && ranking && !live && !waiting ? checkProgress(answers, ranking) : undefined;
    // Recommended v2 (board, 2026-12-08): a fixed row per quality from the start, so people see it
    // while addons answer (owner); a row waits while addons answer or a copy at its quality is still
    // untried (every untried one is queued for its test: [linksToCheck]), else "No working source found".
    // Nothing playable once every addon answered (only "Open in another app", or none): no rows.
    const recommended = !live && !!answers?.length && (waiting || view.total > 0);
    // TV: the first row to focus, by section and link, kept: Recommended filling in above must not
    // move the focus, and a source listed twice (Recommended and its addon) asks for it once.
    const [firstFocus, setFirstFocus] = useState<string>();
    const focusNow = !focusFirst ? undefined
        : view.recommended[0] ? `rec ${view.recommended[0].stream.url}`
        : view.lastPlayed ? `last ${view.lastPlayed.stream.url}`
        : view.list[0] ? `list ${view.list[0].stream.url}` : undefined;
    if (!firstFocus && focusNow) { setFirstFocus(focusNow); }
    const focusKey = firstFocus ?? focusNow;
    // One handler for every row, so a new ranking doesn't draw rows that didn't change.
    const playRef = useRef(onPlay);
    useEffect(() => { playRef.current = onPlay; });
    const press = useCallback((s: Source) => playRef.current(s), []);
    const rowsRef = useRef(view.rows);
    rowsRef.current = view.rows;
    const focusRow = useCallback((i: number) => onFocusRowRef.current?.(rowsRef.current[i].quality), []);
    const onFocusRowRef = useRef(onFocusRow);
    onFocusRowRef.current = onFocusRow;
    // TV (1 GB boxes): rows mount as the D-pad nears the end; phones draw the whole list.
    const [shown, setShown] = useState(20);
    const more = useCallback((i: number) => setShown(n => (i >= n - 3 ? n + 20 : n)), []);
    const limit = !IS_TV ? view.list.length
        : Math.max(shown, view.list.findIndex(s => `list ${s.stream.url}` === focusKey) + 6);
    const openOutside = (s: Source) => {
        const link = externalLink(s.stream, IS_TV);
        if (link) { Linking.openURL(link).catch(() => showSnackbar({ text: "Couldn't open the app", tone: 'reject' })); }
    };

    return (
        <View style={styles.list}>
            <View style={styles.head}>
                <View style={styles.flex}>
                    <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">{title}</Text>
                    {!!subtitle && <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>{subtitle}</Text>}
                    {(waiting || view.total > 0) && (
                        <Text style={[type.caption, { color: colors.textSecondary }]}>
                            {waiting ? 'Searching' : `${view.total} source${view.total === 1 ? '' : 's'}`}
                        </Text>
                    )}
                </View>
                {!live && (
                    <View style={[styles.right, styles.headRight]}>
                        {!!onRefresh && !waiting && <RefreshButton onPress={onRefresh} />}
                        <DataSaverSwitch />
                    </View>
                )}
            </View>
            {!!notice && (
                <View style={[styles.notice, { backgroundColor: `${colors.error}1A` }]}>
                    <Feather name="alert-circle" size={18} color={colors.error} />
                    <View style={styles.flex}>
                        <Text style={[type.row, { color: colors.text }]}>{notice === 'notReady' ? 'Source not ready' : "That source didn't play"}</Text>
                        <Text style={[type.caption, { color: colors.textSecondary }]}>{notice === 'notReady' ? 'Choose another source or try again later.' : 'Choose another one below.'}</Text>
                    </View>
                </View>
            )}
            {waiting && (
                <View style={styles.status}>
                    <ActivityIndicator size="small" color={colors.text} />
                    <Text style={[type.body, styles.flex, { color: colors.textSecondary }]}>
                        {answers ? `${view.answered} of ${view.asked} addons answered` : 'Finding sources…'}
                    </Text>
                    {!!answers && <Button label="Stop" onPress={onStop} />}
                </View>
            )}
            {!!progress && progress.done < progress.total && (
                <View style={styles.status}>
                    <ActivityIndicator size="small" color={colors.text} />
                    <Text style={[type.body, styles.flex, { color: colors.textSecondary }]}>{`${progress.done} of ${progress.total} sources checked`}</Text>
                </View>
            )}
            {!live && view.lastPlayed && (
                <View>
                    <Section title="Last played" />
                    <SourceRow
                        source={view.lastPlayed}
                        second={view.dim.get(view.lastPlayed.stream.url!) || view.lastPlayed.addonName}
                        right={view.lastPlayed.size}
                        dim={view.dim.has(view.lastPlayed.stream.url!)}
                        preferFocus={`last ${view.lastPlayed.stream.url}` === focusKey}
                        onPress={press}
                    />
                </View>
            )}
            {recommended && (
                <View>
                    <Section title="Recommended" />
                    {view.rows.map(({ quality, pick: s, open }, i) => (
                        <View key={quality}>
                            {s ? (
                                <SourceRow
                                    source={s}
                                    second={s.addonName}
                                    right={s.size}
                                    divider={i > 0}
                                    preferFocus={`rec ${s.stream.url}` === focusKey}
                                    index={i}
                                    onFocusIndex={IS_TV && onFocusRow ? focusRow : undefined}
                                    onPress={press}
                                />
                            ) : waiting || open ? <WaitingRow quality={quality} divider={i > 0} /> : <NoneRow quality={quality} divider={i > 0} />}
                        </View>
                    ))}
                </View>
            )}
            {!live && !!answers?.length && (
                <FilterRow view={view} onTab={setTab} onAddon={setAddon} onRetry={onRetry} />
            )}
            {/* One block, so the rows touch like Recommended's (the list's gap is between sections). */}
            {view.list.length > 0 && <View>{view.list.slice(0, limit).map((s, i) => {
                const dim = view.dim.get(s.stream.url!);
                return (
                    <SourceRow
                        key={s.stream.url}
                        source={s}
                        // The addon starts the grey line: one list, so each row says where it came from.
                        second={dim || joinMeta(s.addonName, s.stream.filename ?? s.lines[0])}
                        right={s.size}
                        dim={dim !== undefined}
                        played={playedBefore(s, view.lastPlayed, entry)}
                        divider={i > 0}
                        preferFocus={`list ${s.stream.url}` === focusKey}
                        index={i}
                        onFocusIndex={IS_TV ? more : undefined}
                        onPress={press}
                    />
                );
            })}</View>}
            {view.external.length > 0 && (
                <View>
                    <Section title="Open in another app" />
                    <ListGroup inset>
                        {view.external.map(s => (
                            <ListRow
                                key={s.stream.externalUrl}
                                icon="external-link"
                                title={s.lines[0] ?? s.stream.name ?? 'Open'}
                                caption={s.addonName}
                                onPress={() => openOutside(s)}
                            />
                        ))}
                    </ListGroup>
                </View>
            )}
            {answers && answers.length > 0 && view.nothing && (
                <View style={styles.nothing}>
                    <Feather name="film" size={32} color={colors.textSecondary} />
                    <Text style={[type.heading, { color: colors.text }]}>No sources found</Text>
                    <Text style={[type.body, styles.center, { color: colors.textSecondary }]}>Your addons have no playable sources for this title.</Text>
                    <View style={styles.actions}>
                        <Button label="Manage addons" onPress={onManage} />
                        <Button label="Try again" variant="primary" preferFocus={focusFirst} onPress={onTryAgain} />
                    </View>
                </View>
            )}
            {answers?.length === 0 && (
                <View style={styles.nothing}>
                    <Text style={[type.body, styles.center, { color: colors.textSecondary }]}>No addon provides sources for this title</Text>
                    <Button label="Manage addons" onPress={onManage} />
                </View>
            )}
            {!view.loading && !isFilm(meta) && view.list.length > 0 && (
                <Text style={[type.caption, { color: colors.textTertiary }]}>Next episodes use the same source.</Text>
            )}
        </View>
    );
}

// Android's own Data Saver icons (Material Symbols, Apache 2.0): off is the broken ring, on adds a plus.
const SAVER_ON = 'M12 22q-2.075 0-3.9-.788t-3.175-2.15t-2.137-3.187T2 12q0-3.925 2.6-6.75t6.4-3.2v3q-2.575.35-4.288 2.313T5 12q0 2.9 2.05 4.95T12 19q1.65 0 3.088-.7t2.412-1.9l2.6 1.5q-1.35 1.875-3.475 2.988T12 22m-1-6v-3H8v-2h3V8h2v3h3v2h-3v3zm10.15.05l-2.6-1.5q.225-.6.337-1.237T19 12q0-2.675-1.713-4.637T13 5.05v-3q3.8.375 6.4 3.2T22 12q0 1.1-.2 2.125t-.65 1.925';
const SAVER_OFF = 'M13 2.05v3.03c3.39.49 6 3.39 6 6.92c0 .9-.18 1.75-.48 2.54l2.6 1.53c.56-1.24.88-2.62.88-4.07c0-5.18-3.95-9.45-9-9.95M12 19c-3.87 0-7-3.13-7-7c0-3.53 2.61-6.43 6-6.92V2.05c-5.06.5-9 4.76-9 9.95c0 5.52 4.47 10 9.99 10c3.31 0 6.24-1.61 8.06-4.09l-2.6-1.53A6.95 6.95 0 0 1 12 19';

function DataIcon({ size, color, off }: { size: number; color: string; off?: boolean }) {
    return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={off ? SAVER_OFF : SAVER_ON} fill={color} /></Svg>;
}

const TRACK_W = 38 * TV_SCALE;
const KNOB = 18 * TV_SCALE;
const KNOB_GAP = 2 * TV_SCALE;

/**
 * Data saver, always at the list's top right (board, Sources page): small words and a switch whose
 * knob is the Data Saver icon. One tap or OK switches it; the list re-sorts at once.
 */
/** A small grey icon beside Data saver (board, 2026-12-06): no label; white when the TV focus is on it. */
function RefreshButton({ onPress }: { onPress: () => void }) {
    const { colors } = useTheme();
    return (
        <Touchable onPress={onPress} scaleTo={1} accessibilityRole="button" accessibilityLabel="Refresh" style={styles.refresh}>
            {tvFocused => <Feather name="rotate-cw" size={16 * TV_SCALE} color={tvFocused ? colors.onPrimary : colors.textSecondary} />}
        </Touchable>
    );
}

function DataSaverSwitch() {
    const { colors } = useTheme();
    const on = useAddonStore(s => s.dataSaver);
    const setOn = useAddonStore(s => s.setDataSaver);
    const x = useSharedValue(on ? TRACK_W - KNOB - KNOB_GAP : KNOB_GAP);
    useEffect(() => { x.value = withTiming(on ? TRACK_W - KNOB - KNOB_GAP : KNOB_GAP, { duration: 200 }); }, [on, x]);
    const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
    const flip = () => {
        setOn(!on);
        showSnackbar({
            text: on ? 'Data saver off' : 'Data saver on',
            detail: 'Choose the smallest file at each quality.',
            icon: <DataIcon size={20} color="#FFFFFF" off={on} />,
        });
    };
    return (
        <Touchable
            onPress={flip}
            scaleTo={1}
            accessibilityRole="switch"
            accessibilityState={{ checked: on }}
            accessibilityLabel="Data saver"
            style={styles.saver}
        >
            {tvFocused => {
                const text = tvFocused ? colors.onPrimary : on ? colors.text : colors.textSecondary;
                const track = tvFocused ? '#161618' : on ? colors.text : colors.fillStrong;
                const icon = tvFocused ? '#FFFFFF' : on ? colors.background : colors.textTertiary;
                return (
                    <View style={styles.right}>
                        <Text style={[type.caption, { color: text }]}>Data saver</Text>
                        <View style={[styles.track, { backgroundColor: track }]}>
                            <Animated.View style={[styles.knob, knob]}><DataIcon size={KNOB} color={icon} off={!on} /></Animated.View>
                        </View>
                    </View>
                );
            }}
        </Touchable>
    );
}

/** Small capitals over a group, with its count at the right. */
function Section({ title, count }: { title: string; count?: number }) {
    const { colors } = useTheme();
    return (
        <View style={styles.section}>
            <Text style={[styles.sectionText, styles.flex, { color: colors.textTertiary }]} numberOfLines={1} accessibilityRole="header">{title.toUpperCase()}</Text>
            {count !== undefined && <Text style={[styles.sectionCount, { color: colors.textTertiary }]}>{count}</Text>}
        </View>
    );
}

interface RowProps {
    source: Source;
    /** Under the features: "addon · size", the file name, or why it's dimmed. */
    second: string;
    /** The reason or the size, at the right. */
    right?: string;
    icon?: IconName;
    /** Never picked by itself (§4.1): dimmed, still playable. */
    dim?: boolean;
    /** Played before for this video: marked, last time's in words too. */
    played?: 'last' | 'before';
    /** The thin line above it, between rows. */
    divider?: boolean;
    preferFocus?: boolean;
    /** TV list rows: tells the list which row got focus (stable, so memo holds). */
    index?: number;
    onFocusIndex?: (index: number) => void;
    onPress: (source: Source) => void;
}

/** Played before: play, inside an arrow turning back (owner, 2026-12-24). */
function PlayedIcon({ size, color }: { size: number; color: string }) {
    const line = { stroke: color, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
            <Path d="M3.6 8.2A9.3 9.3 0 1 1 2.7 12.6" {...line} />
            <Path d="M2.6 3.6v5h5" {...line} />
            <Path d="M10.4 8.9v6.2l5-3.1z" {...line} strokeWidth={1.4} fill={color} />
        </Svg>
    );
}

/** One source: quality in a fixed left column, features over `second`, the reason or size at the right. Flat, no box. */
export const SourceRow = React.memo(function Row({ source, second, right, icon, dim, played, divider, preferFocus, index, onFocusIndex, onPress }: RowProps) {
    const { colors } = useTheme();
    const feats = features(source);
    const quality = qualityLabel(source.quality);
    const last = played === 'last';
    return (
        <Touchable
            onPress={() => onPress(source)}
            onFocus={onFocusIndex && index !== undefined ? () => onFocusIndex(index) : undefined}
            scaleTo={1}
            stateLayer
            preferFocus={preferFocus}
            accessibilityLabel={joinMeta(quality, feats, last ? 'Last played' : played && 'Played before', second, right)}
            style={styles.row}
        >
            {tvFocused => {
                const c = focusColors(colors, tvFocused);
                const name = played === 'before' && !tvFocused ? c.textSecondary : c.text;
                return (
                    <>
                        {divider && !tvFocused && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
                        <View style={[styles.rowInner, dim && !tvFocused && styles.dim]}>
                            <Text style={[styles.quality, { color: name }]} numberOfLines={1}>{quality}</Text>
                            <View style={styles.mid}>
                                <Text style={[type.row, styles.feats, { color: name }]} numberOfLines={1}>{feats}</Text>
                                <Text style={[styles.second, { color: c.textSecondary }]} numberOfLines={1}>
                                    {last && <Text style={[styles.lastPlayed, { color: c.text }]}>Last played · </Text>}{second}
                                </Text>
                            </View>
                            {(!!right || !!played) && (
                                <View style={styles.right}>
                                    {icon && <Feather name={icon} size={13 * TV_SCALE} color={c.textSecondary} />}
                                    {played && <PlayedIcon size={17 * TV_SCALE} color={last ? c.text : c.textSecondary} />}
                                    {!!right && <Text style={[styles.second, { color: c.textSecondary }]}>{right}</Text>}
                                </View>
                            )}
                        </View>
                    </>
                );
            }}
        </Touchable>
    );
});

/**
 * One filter row: "All addons ▾" first, a thin line, then the qualities with counts, the chosen one
 * over a short line (board "Glide TV polish", 2026-12-22); it scrolls sideways when long.
 */
function FilterRow({ view, onTab, onAddon, onRetry }: {
    view: SourcesView; onTab: (level: string | null) => void; onAddon: (addonId: string | null) => void; onRetry: (addonId: string) => void;
}) {
    const { colors } = useTheme();
    const bar = (
        <LineTabs
            options={view.tabs.map(t => ({ key: t.level, label: t.label, n: t.n }))} value={view.tab} onChange={onTab}
            // TV: the button's edge lines up with a focused row's fill (which bleeds PAD past the text).
            place="panel" inset={IS_TV ? SIDE - PAD : SIDE} style={IS_TV ? undefined : styles.bar}
            lead={<>
                <AddonChip view={view} onChoose={onAddon} onRetry={onRetry} />
                <View style={[styles.addonRule, { backgroundColor: colors.fillStrong }]} />
            </>}
        />
    );
    // TV: entering the row from the list lands on the one last focused (first: the first one), not the nearest.
    return IS_TV ? <TVFocusGuideView autoFocus style={styles.bar}>{bar}</TVFocusGuideView> : bar;
}

/**
 * "All addons ▾", the row's first chip: the chosen addon's name in white. It
 * opens a short Addons list: All addons first, counts, the chosen one ticked; an addon not answering
 * reads "Not responding" with Retry. TV: a side panel that opens on the ticked row.
 */
function AddonChip({ view, onChoose, onRetry }: { view: SourcesView; onChoose: (addonId: string | null) => void; onRetry: (addonId: string) => void }) {
    const { colors } = useTheme();
    const [open, setOpen] = useState(false);
    const chosen = view.addons.find(a => a.addonId === view.addon);
    const label = chosen?.addonName ?? 'All addons';
    const choose = (id: string | null) => {
        onChoose(id);
        setOpen(false);
    };
    return (
        <>
            <MenuChip plain label={label} selected={!!chosen} onPress={() => setOpen(true)} accessibilityLabel={`Addon filter, ${label}`} />
            <Sheet visible={open} onClose={() => setOpen(false)} title="Addons" side>
                <ListGroup inset style={styles.addonList}>
                    <ListRow title="All addons" value={String(view.total)} selected={!view.addon} onPress={() => choose(null)} />
                    {view.addons.map(a => (
                        a.state === 'error' ? (
                            <ListRow
                                key={a.addonId}
                                title={`${a.addonName} · Not responding`}
                                onPress={() => onRetry(a.addonId)}
                                trailing={<Text style={[type.label, { color: colors.text }]}>Retry</Text>}
                            />
                        ) : (
                            <ListRow
                                key={a.addonId}
                                title={a.addonName}
                                value={a.state === 'loading' ? undefined : String(a.n)}
                                trailing={a.state === 'loading' ? <ActivityIndicator size="small" color={colors.textSecondary} /> : undefined}
                                selected={view.addon === a.addonId}
                                onPress={a.n > 0 ? () => choose(a.addonId) : undefined}
                            />
                        )
                    ))}
                </ListGroup>
            </Sheet>
        </>
    );
}

/** A Recommended row with nothing working at its quality: dimmed, not focusable (the TV remote skips it). */
function NoneRow({ quality, divider }: { quality: string; divider: boolean }) {
    const { colors } = useTheme();
    return (
        <View style={styles.row} accessible accessibilityLabel={`${qualityLabel(quality)}, No working source found`}>
            {divider && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
            <View style={styles.rowInner}>
                <Text style={[styles.quality, { color: colors.textSecondary }]} numberOfLines={1}>{qualityLabel(quality)}</Text>
                <Text style={[type.row, styles.mid, { color: colors.textSecondary }]} numberOfLines={1}>No working source found</Text>
            </View>
        </View>
    );
}

/** A Recommended row whose quality is still being tested: its label, placeholders for the rest. */
function WaitingRow({ quality, divider }: { quality: string; divider: boolean }) {
    const { colors } = useTheme();
    const pulse = usePulseStyle();
    const bone = { backgroundColor: colors.fillStrong };
    return (
        <View style={styles.row} accessible accessibilityRole="progressbar" accessibilityLabel={`${qualityLabel(quality)}, loading`}>
            {divider && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
            <View style={styles.rowInner}>
                <Text style={[styles.quality, { color: colors.textSecondary }]} numberOfLines={1}>{qualityLabel(quality)}</Text>
                <Animated.View style={[styles.mid, styles.boneLines, pulse]}>
                    <View style={[styles.boneF, bone]} />
                    <View style={[styles.boneS, bone]} />
                </Animated.View>
            </View>
        </View>
    );
}

interface SheetProps {
    /** The sheet is open while this is set. */
    request?: SheetRequest;
    meta: Meta | MetaPreview;
    /** The addon whose details these are: owns a video's own sources. */
    metaAddonId?: string;
    last?: LastUsed;
    /** Sources already asked for (a film's, from its page): shown as they are, nothing plays by itself. */
    sources?: Sources;
    onClose: () => void;
    /** `answers`: every addon's, for the sources to fall back to. */
    onPlay: (source: Source, video?: Video, answers?: Answer[] | null) => void;
    onManage: () => void;
}

/** An episode's sources as a sheet (S6); on a TV the "Choose a source" panel, a film's too. */
export function SourceSheet({ request, ...rest }: SheetProps) {
    // The last request stays drawn while the sheet slides away.
    const [shown, setShown] = useState(request);
    if (request && request !== shown) { setShown(request); }
    return (
        <Sheet visible={!!request} onClose={rest.onClose} side>
            {shown && <SheetBody key={shown.at} request={shown} {...rest} />}
        </Sheet>
    );
}

function SheetBody({ request, meta, metaAddonId, last, sources, onPlay, onManage }: Omit<SheetProps, 'request' | 'onClose'> & { request: SheetRequest }) {
    const own = useSources(meta, request.videoId, metaAddonId, !sources, undefined);
    const { store, video, retry, tryAgain, refresh, stop, held } = sources ?? own;
    const { answers, ranking } = useSourceState(store);
    const played = useRef(false);
    // From before the first draw to the second frame after: what opening the panel costs.
    useState(() => traceDrawn('choose a source open'));

    // Plays without asking: the only source, or last time's on resume / next episode.
    useEffect(() => {
        if (played.current || sources) { return; }
        const pick = autoPick(answers ?? [], last, !!request.auto && !request.notice, ranking);
        if (pick) {
            played.current = true;
            onPlay(pick, video, answers);
        }
    }, [answers, last, request, onPlay, video, sources, ranking]);

    const what = isFilm(meta) ? '' : joinMeta(video && episodeLabel(video), video?.title !== meta.name && video?.title);
    return (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <SourceList
                meta={meta}
                videoId={request.videoId}
                answers={answers}
                held={held}
                last={last}
                ranking={ranking}
                notice={request.notice}
                title="Choose a source"
                subtitle={what || undefined}
                onPlay={s => onPlay(s, video, answers)}
                onRetry={retry}
                onTryAgain={tryAgain}
                onRefresh={refresh}
                onStop={stop}
                onManage={onManage}
                onFocusRow={(sources ?? own).setFocusedRow}
                focusFirst
            />
        </ScrollView>
    );
}

const PAD = IS_TV ? 14 : 12;
/** The list's side margin. TV: board page 7's 34, so a focused row's fill stays clear of the edge. */
const SIDE = IS_TV ? 34 : metrics.space.lg;
const styles = StyleSheet.create({
    flex: { flex: 1 },
    // The sheet pads its sides; the list scrolls edge to edge so a focused row's fill isn't clipped.
    scroll: { marginHorizontal: -metrics.space.lg },
    body: { paddingTop: metrics.space.sm, paddingBottom: metrics.space.xl, paddingHorizontal: SIDE },
    list: { gap: metrics.space.md },
    head: { flexDirection: 'row', alignItems: 'baseline', gap: metrics.space.sm },
    title: { fontSize: 20 * TV_SCALE, lineHeight: 26 * TV_SCALE, fontWeight: '700', letterSpacing: -0.3 },
    notice: { flexDirection: 'row', gap: metrics.space.md, alignItems: 'center', padding: metrics.space.md, borderRadius: metrics.radius.md },
    status: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.md },
    section: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm, paddingTop: metrics.space.xs, paddingBottom: 2 },
    sectionText: { fontSize: IS_TV ? 12 : 11, lineHeight: 16, fontWeight: '600', letterSpacing: 1 },
    sectionCount: { fontSize: IS_TV ? 12 : 11, lineHeight: 16, fontWeight: '500' },
    // Bleeds into the list's side padding, so the quality lines up with the headers.
    row: { marginHorizontal: -PAD, borderRadius: metrics.radius.md, minHeight: 56 },
    rowInner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: IS_TV ? 16 : 14, paddingVertical: 11, paddingHorizontal: PAD },
    divider: { position: 'absolute', top: 0, left: PAD, right: PAD, height: StyleSheet.hairlineWidth },
    dim: { opacity: 0.42 },
    quality: { width: IS_TV ? 70 : 58, fontSize: IS_TV ? 18 : 17, lineHeight: IS_TV ? 22 : 20, fontWeight: '700', letterSpacing: -0.3 },
    mid: { flex: 1, minWidth: 0, gap: 2 },
    // TV: the board's 16, not the 1.2× TV text size (which looked oversized in a half-width panel).
    feats: IS_TV ? { fontSize: 16, lineHeight: 21 } : {},
    second: { fontSize: 13, lineHeight: 17, fontVariant: ['tabular-nums'] },
    lastPlayed: { fontWeight: '500' },
    right: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    refresh: { width: 32 * TV_SCALE, height: 32 * TV_SCALE, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
    headRight: { alignSelf: 'flex-end', gap: 2 },
    saver: { borderRadius: 999, paddingVertical: 4, paddingLeft: 10, paddingRight: 6, marginRight: -6, alignSelf: 'flex-end' },
    track: { width: TRACK_W, height: KNOB + KNOB_GAP * 2, borderRadius: (KNOB + KNOB_GAP * 2) / 2, justifyContent: 'center' },
    knob: { width: KNOB, height: KNOB },
    bar: { flexGrow: 0, marginHorizontal: -SIDE },
    addonRule: { width: 1, height: 18, marginLeft: IS_TV ? 0 : 12 },
    addonList: { paddingBottom: metrics.space.lg },
    boneLines: { gap: 8 },
    boneF: { width: 150, height: 12, borderRadius: metrics.radius.xs },
    boneS: { width: 110, height: 10, borderRadius: metrics.radius.xs },
    nothing: { alignItems: 'center', gap: metrics.space.sm, paddingVertical: metrics.space.lg },
    center: { textAlign: 'center' },
    actions: { flexDirection: 'row', gap: metrics.space.sm, marginTop: metrics.space.sm },
});

// Sources for a video (docs/addons.md S6, S6b; docs/ux-overhaul.md §3, §12.8 part 2): every addon
// asked at once, Recommended, quality tabs, every source by addon in one row layout, Stop and Retry,
// "Open in another app". Inline under a film's Play on phones, a sheet for an episode; on TV the
// sheet is the "Choose a source" panel at the right, for films too.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import Feather from '@react-native-vector-icons/feather';
import { Button, Chip, focusColors, ListGroup, ListRow, Segmented, Sheet, showSnackbar, Touchable, type IconName } from '@/components/ui';
import { usePulseStyle } from '@/components/Skeleton';
import { joinMeta } from '@/components/VideoRow';
import { useTheme } from '@/hooks/useTheme';
import { AddonService } from '@/services/addons/AddonService';
import { checkedLinks, checkLinks, forgetLinks } from '@/services/addons/linkCheck';
import { useIsFocused } from '@react-navigation/native';
import { useAddonStore } from '@/store/addonStore';
import {
    autoPick, episodeLabel, externalLink, features, isChannel, isFilm, linksToCheck, qualityLabel, sourcesView, type Answer, type SourcesView,
} from '@/services/addons/play';
import type { RankContext } from '@/services/addons/rank';
import type { LastUsed, Source } from '@/services/addons/streams';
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
const kept = new Map<string, { at: number; answers: Answer[] }>();
const keptAnswers = (key: string) => {
    const k = kept.get(key);
    return k && Date.now() - k.at <= KEEP_ANSWERS_MS ? k.answers : undefined;
};

/**
 * Asks every addon for this video's sources while `enabled`; again when `round` changes (fresh
 * links: debrid links expire). `answers` is null until the engine names who it asks, [] when no
 * addon offers sources for it. With `ranking`, the top links are tried as they rank (§4).
 */
export function useSources(meta: Meta | MetaPreview, videoId: string, metaAddonId: string | undefined, enabled: boolean, round?: number, ranking?: RankContext) {
    const key = `${meta.type}/${videoId}`;
    const [answers, setAnswers] = useState<Answer[] | null>(() => keptAnswers(key) ?? null);
    // Shown from what was kept: the first ask is skipped (a new round still asks).
    const fromKept = useRef(answers ? key : undefined);
    const firstRound = useRef(round);
    const abort = useRef<AbortController | null>(null);
    // What the list shows on top and Play plays, per quality: kept while it stays good ([holdPicks]);
    // shared by the title page's Play and the list, and new with each round of answers.
    const [held] = useState(() => new Map<string, string>());
    // The meta by reference: a new copy of the same title (its details arriving) asked every addon a
    // second time, 300 ms after the first (2026-12-07).
    const metaRef = useRef(meta);
    useEffect(() => { metaRef.current = meta; }, [meta]);
    const video = videoOf(meta, videoId);

    // Answers land in the slot `onStart` made for their addon, so the order is the user's.
    const ask = useCallback((only?: string) => {
        const signal = abort.current?.signal;
        const m = metaRef.current;
        const answer = (a: Answer) => setAnswers(list => list?.map(x => (x.addonId === a.addonId ? a : x)) ?? null);
        if (!only) { held.clear(); }
        AddonService.streams(m.type, videoId, {
            meta: m,
            video: videoOf(m, videoId),
            metaAddonId,
            only,
            onStart: asked => setAnswers(list => (only ? list : asked.map(a => ({ ...a, state: 'loading' })))),
        }, r => answer('error' in r ? { ...r, state: 'error' } : { ...r, state: 'done' }), signal).catch(e => {
            if (!isAbortError(e) && !signal?.aborted) { console.warn('[Addons] Sources failed:', e); }
        });
    }, [videoId, metaAddonId, held]);

    useEffect(() => {
        if (!enabled) { return; }
        abort.current = new AbortController();
        if (fromKept.current === key && round === firstRound.current) { fromKept.current = undefined; } else { ask(); }
        return () => abort.current?.abort();
    }, [ask, enabled, round, key]);
    useEffect(() => {
        if (answers?.length && answers.every(a => a.state === 'done') && !kept.get(key)?.answers.includes(answers[0])) {
            kept.set(key, { at: Date.now(), answers });
        }
    }, [answers, key]);

    // Every link gets tried, best first, so dead ones and wrong labels show before a tap; each once.
    // Data saver too: testing only 3 left a quality on one slow copy, and 80 tests read ~5 MB.
    useEffect(() => {
        if (answers && ranking && !isChannel(meta)) {
            checkLinks(linksToCheck(answers, ranking), ranking.network ?? '');
        }
    }, [answers, ranking, meta]);
    // Left open: results past their keep time are tested again, checked each minute while the page
    // shows (owner, 2026-12-08: a page left open showed links that may have stopped working).
    const focused = useIsFocused();
    useEffect(() => {
        if (!focused || !answers || !ranking || isChannel(meta)) { return; }
        const t = setInterval(() => {
            const checked = checkedLinks(ranking.network ?? '');
            if ([...checked.values()].some(c => c.stale)) {
                checkLinks(linksToCheck(answers, { ...ranking, checked }), ranking.network ?? '');
            }
        }, 60_000);
        return () => clearInterval(t);
    }, [focused, answers, ranking, meta]);

    // After Stop the controller is spent: a Retry gets a new one.
    const fresh = () => {
        if (!abort.current || abort.current.signal.aborted) { abort.current = new AbortController(); }
    };
    const retry = useCallback((addonId: string) => {
        fresh();
        setAnswers(list => list?.map(x => (x.addonId === addonId ? { addonId, addonName: x.addonName, state: 'loading' } : x)) ?? null);
        ask(addonId);
    }, [ask]);
    const tryAgain = useCallback(() => {
        fresh();
        setAnswers(list => list?.map(x => ({ addonId: x.addonId, addonName: x.addonName, state: 'loading' })) ?? null);
        ask();
    }, [ask]);
    // Refresh: link and speed tests are kept 10 minutes; the user wants them now, so this title's
    // are forgotten and its addons asked again (fresh links) and tested again.
    const refresh = useCallback(() => {
        forgetLinks((answers ?? []).flatMap(a => (a.state === 'done' ? a.streams.flatMap(s => (s.url ? [s.url] : [])) : [])));
        tryAgain();
    }, [answers, tryAgain]);
    // Stop keeps what arrived; the addons still asked show "Not answering · Retry".
    const stop = useCallback(() => {
        abort.current?.abort();
        setAnswers(list => list?.map(x => (x.state === 'loading' ? { addonId: x.addonId, addonName: x.addonName, state: 'error' } : x)) ?? null);
    }, []);

    return { answers, video, retry, tryAgain, refresh, stop, held };
}

export type Sources = ReturnType<typeof useSources>;


interface ListProps {
    meta: Meta | MetaPreview;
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
    /** TV: the D-pad starts on the first Recommended source (the sheet and panel); inline, Play keeps it. */
    focusFirst?: boolean;
}

/** The sources themselves, with every state; the caller scrolls. */
export function SourceList({ meta, answers, held, last, ranking, notice, title, subtitle, onPlay, onRetry, onTryAgain, onRefresh, onStop, onManage, focusFirst }: ListProps) {
    const { colors } = useTheme();
    const [tab, setTab] = useState<string | null>(null);
    // The addon filter: All addons unless chosen; a new list (another title) starts at All.
    const [addon, setAddon] = useState<string | null>(null);
    const view = sourcesView(answers ?? [], tab, last, ranking, held, addon);
    // A channel's feeds: a plain list, nothing to recommend between.
    const live = isChannel(meta);
    const waiting = !answers || view.loading;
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
                        {(answers?.length ?? 0) > 1 && <AddonButton view={view} onChoose={setAddon} onRetry={onRetry} />}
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
            {!live && view.lastPlayed && (
                <View>
                    <Section title="Last played" />
                    <SourceRow
                        source={view.lastPlayed}
                        second={view.dim.get(view.lastPlayed.stream.url!) || joinMeta(view.lastPlayed.addonName, view.lastPlayed.size)}
                        dim={view.dim.has(view.lastPlayed.stream.url!)}
                        preferFocus={`last ${view.lastPlayed.stream.url}` === focusKey}
                        onPress={() => onPlay(view.lastPlayed!)}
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
                                    onPress={() => onPlay(s)}
                                />
                            ) : waiting || open ? <WaitingRow quality={quality} divider={i > 0} /> : <NoneRow quality={quality} divider={i > 0} />}
                        </View>
                    ))}
                </View>
            )}
            {!live && view.tabs.length > 0 && <QualityBar tabs={view.tabs} tab={view.tab} onTab={setTab} />}
            {view.list.map((s, i) => {
                const dim = view.dim.get(s.stream.url!);
                return (
                    <SourceRow
                        key={s.stream.url}
                        source={s}
                        // The addon starts the grey line: one list, so each row says where it came from.
                        second={dim || joinMeta(s.addonName, s.stream.filename ?? s.lines[0])}
                        right={s.size}
                        dim={dim !== undefined}
                        divider={i > 0}
                        preferFocus={`list ${s.stream.url}` === focusKey}
                        onPress={() => onPlay(s)}
                    />
                );
            })}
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
                const track = tvFocused ? '#161618' : on ? colors.text : 'rgba(255,255,255,0.16)';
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
    /** The thin line above it, between rows. */
    divider?: boolean;
    preferFocus?: boolean;
    onPress: () => void;
}

/** One source: quality in a fixed left column, features over `second`, the reason or size at the right. Flat, no box. */
export function SourceRow({ source, second, right, icon, dim, divider, preferFocus, onPress }: RowProps) {
    const { colors } = useTheme();
    const feats = features(source);
    const quality = qualityLabel(source.quality);
    return (
        <Touchable
            onPress={onPress}
            scaleTo={1}
            stateLayer
            preferFocus={preferFocus}
            accessibilityLabel={joinMeta(quality, feats, second, right)}
            style={styles.row}
        >
            {tvFocused => {
                const c = focusColors(colors, tvFocused);
                return (
                    <>
                        {divider && !tvFocused && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
                        <View style={[styles.rowInner, dim && !tvFocused && styles.dim]}>
                            <Text style={[styles.quality, { color: c.text }]} numberOfLines={1}>{quality}</Text>
                            <View style={styles.mid}>
                                <Text style={[type.row, { color: c.text }]} numberOfLines={1}>{feats}</Text>
                                <Text style={[styles.second, { color: c.textSecondary }]} numberOfLines={1}>{second}</Text>
                            </View>
                            {!!right && (
                                <View style={styles.right}>
                                    {icon && <Feather name={icon} size={13 * TV_SCALE} color={c.textSecondary} />}
                                    <Text style={[styles.second, { color: c.textSecondary }]}>{right}</Text>
                                </View>
                            )}
                        </View>
                    </>
                );
            }}
        </Touchable>
    );
}

/**
 * The quality filter (the lists rule, board page 7): All / 4K / 1080p … with counts as the pill bar;
 * over five options, the same colours as a chip row. TV: moving along it chooses (nothing loads).
 */
function QualityBar({ tabs, tab, onTab }: { tabs: SourcesView['tabs']; tab: string | null; onTab: (level: string | null) => void }) {
    const key = (level: string | null) => level ?? 'all';
    if (tabs.length <= 5) {
        return (
            <Segmented
                options={tabs.map(t => ({ key: key(t.level), label: t.label, n: t.n }))}
                value={key(tab)}
                onChange={k => onTab(k === 'all' ? null : k)}
                chooseOnFocus
                style={styles.bar}
            />
        );
    }
    return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bar} contentContainerStyle={styles.chips}>
            {tabs.map(t => <Chip key={key(t.level)} label={t.label} count={t.n} selected={t.level === tab} onPress={() => onTab(t.level)} />)}
        </ScrollView>
    );
}

/**
 * "All addons ▾" (board page 7): a small grey button in the header; the chosen addon's name in white
 * bold. It opens a short Addons list: All addons first, counts, the chosen one ticked; an addon not
 * answering reads "Not responding" with Retry. TV: the list opens on the ticked row.
 */
function AddonButton({ view, onChoose, onRetry }: { view: SourcesView; onChoose: (addonId: string | null) => void; onRetry: (addonId: string) => void }) {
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
            <Touchable
                onPress={() => setOpen(true)}
                scaleTo={1}
                accessibilityRole="button"
                accessibilityLabel={`Addon filter, ${label}`}
                style={[styles.addonButton, { backgroundColor: colors.strip }]}
            >
                {tvFocused => {
                    const fg = tvFocused ? colors.onPrimary : chosen ? colors.text : colors.textSecondary;
                    return (
                        <>
                            <Text style={[styles.addonText, { color: fg }, !!chosen && !tvFocused && styles.bold]} numberOfLines={1}>{label}</Text>
                            <Feather name="chevron-down" size={16 * TV_SCALE} color={fg} />
                        </>
                    );
                }}
            </Touchable>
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
    ranking?: RankContext;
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

function SheetBody({ request, meta, metaAddonId, last, ranking, sources, onPlay, onManage }: Omit<SheetProps, 'request' | 'onClose'> & { request: SheetRequest }) {
    const own = useSources(meta, request.videoId, metaAddonId, !sources, undefined, ranking);
    const { answers, video, retry, tryAgain, refresh, stop, held } = sources ?? own;
    const played = useRef(false);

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
                focusFirst
            />
        </ScrollView>
    );
}

const PAD = IS_TV ? 14 : 12;
const styles = StyleSheet.create({
    flex: { flex: 1 },
    // The sheet pads its sides; the list scrolls edge to edge so a focused row's fill isn't clipped.
    scroll: { marginHorizontal: -metrics.space.lg },
    body: { paddingTop: metrics.space.sm, paddingBottom: metrics.space.xl, paddingHorizontal: metrics.space.lg },
    list: { gap: metrics.space.md },
    head: { flexDirection: 'row', alignItems: 'baseline', gap: metrics.space.sm },
    title: { fontSize: 20 * TV_SCALE, lineHeight: 26 * TV_SCALE, fontWeight: '700', letterSpacing: -0.3 },
    notice: { flexDirection: 'row', gap: metrics.space.md, alignItems: 'center', padding: metrics.space.md, borderRadius: metrics.radius.md },
    status: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.md },
    section: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm, paddingTop: metrics.space.xs, paddingBottom: 2 },
    sectionText: { fontSize: 11 * TV_SCALE, lineHeight: 16 * TV_SCALE, fontWeight: '600', letterSpacing: 1 },
    sectionCount: { fontSize: 11 * TV_SCALE, lineHeight: 16 * TV_SCALE, fontWeight: '500' },
    // Bleeds into the list's side padding, so the quality lines up with the headers.
    row: { marginHorizontal: -PAD, borderRadius: metrics.radius.md, minHeight: 56 },
    rowInner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: IS_TV ? 16 : 14, paddingVertical: 11, paddingHorizontal: PAD },
    divider: { position: 'absolute', top: 0, left: PAD, right: PAD, height: StyleSheet.hairlineWidth },
    dim: { opacity: 0.42 },
    quality: { width: IS_TV ? 70 : 58, fontSize: 17 * TV_SCALE, lineHeight: 20 * TV_SCALE, fontWeight: '700', letterSpacing: -0.3 },
    mid: { flex: 1, minWidth: 0, gap: 2 },
    second: { fontSize: 13 * TV_SCALE, lineHeight: 17 * TV_SCALE, fontVariant: ['tabular-nums'] },
    right: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    refresh: { width: 32 * TV_SCALE, height: 32 * TV_SCALE, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
    // Three items on a narrow phone: they wrap under each other rather than squeeze the title.
    headRight: { alignSelf: 'flex-end', gap: 2, flexShrink: 1, flexWrap: 'wrap', justifyContent: 'flex-end' },
    saver: { borderRadius: 999, paddingVertical: 4, paddingLeft: 10, paddingRight: 6, marginRight: -6, alignSelf: 'flex-end' },
    track: { width: TRACK_W, height: KNOB + KNOB_GAP * 2, borderRadius: (KNOB + KNOB_GAP * 2) / 2, justifyContent: 'center' },
    knob: { width: KNOB, height: KNOB },
    bar: { flexGrow: 0 },
    chips: { gap: metrics.space.sm },
    addonButton: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 * TV_SCALE, paddingLeft: 12, paddingRight: 10, borderRadius: 999, maxWidth: 180 * TV_SCALE },
    addonText: { fontSize: 13 * TV_SCALE, lineHeight: 17 * TV_SCALE, fontWeight: '500', flexShrink: 1 },
    addonList: { paddingBottom: metrics.space.lg },
    bold: { fontWeight: '700' },
    boneLines: { gap: 8 },
    boneF: { width: 150, height: 12, borderRadius: metrics.radius.xs },
    boneS: { width: 110, height: 10, borderRadius: metrics.radius.xs },
    nothing: { alignItems: 'center', gap: metrics.space.sm, paddingVertical: metrics.space.lg },
    center: { textAlign: 'center' },
    actions: { flexDirection: 'row', gap: metrics.space.sm, marginTop: metrics.space.sm },
});

// The TV series page (board page 1b, docs/ux-overhaul.md §12.8 part 3), as Netflix and Peacock lay it
// out: on open the picture fills the right with the title, plot, Resume and Save at the left, the
// seasons and episodes peeking at the bottom. Down slides them up: the seasons in a column at the
// left (moving Up/Down chooses at once), the chosen season's episodes listed at the right.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Image, ScrollView, StyleSheet, Text, View, findNodeHandle, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect } from '@react-navigation/native';
import Feather from '@react-native-vector-icons/feather';
import { focusColors, Gradient, IconButton, ResumeButton, Touchable } from '@/components/ui';
import { useSideLine } from '@/components/LineTabs';
import { joinMeta } from '@/components/VideoRow';
import { useTheme } from '@/hooks/useTheme';
import { useLessMotion } from '@/hooks/useLessMotion';
import { tvFocus } from '@/hooks/video-player/useTvRemote';
import { imageSource } from '@/services/addons/http';
import { historyKey, seasonEpisodes, seasonLabel } from '@/services/addons/play';
import type { Meta, MetaPreview, Video } from '@/services/addons/types';
import type { VideoHistoryEntry } from '@/types';
import { motion } from '@/theme/theme';
import { isFinished, minutesLabel, minutesLeft } from '@/utils/playbackResume';

/** Board 960×540: the seasons sit 112 dp below the top of their band, and 428 dp down on open. */
const BAND_TOP = 112;
const PEEK = 540 - 428;

interface Props {
    meta: Meta | MetaPreview;
    info: string;
    picture?: string;
    button: { label: string; sub?: string; progress?: number } | null;
    loading: boolean;
    onMain: () => void;
    /** The main button takes the remote: once the page is seen. */
    preferFocus: boolean;
    saved: boolean;
    onToggleSaved: () => void;
    /** More (Start over, Mark as watched, Remove): once the show has been played. */
    onMore?: () => void;
    /** A round Start over after Resume (board 6), also once the show has been played. */
    onStartOver?: () => void;
    seasons: number[];
    season: number;
    onSeason: (s: number) => void;
    history: Map<string, VideoHistoryEntry>;
    onEpisode: (v: Video) => void;
}

export function TvSeries({ meta, info, picture, button, loading, onMain, preferFocus, saved, onToggleSaved, onMore, onStartOver, seasons, season, onSeason, history, onEpisode }: Props) {
    const { colors } = useTheme();
    const { height } = useWindowDimensions();
    const lessMotion = useLessMotion();
    const shift = height - PEEK - BAND_TOP;
    const [down, setDown] = useState(false);
    const at = useSharedValue(0);
    useEffect(() => {
        at.value = lessMotion ? (down ? 1 : 0) : withSpring(down ? 1 : 0, motion.spatial);
    }, [down, at, lessMotion]);
    const slide = useAnimatedStyle(() => ({ transform: [{ translateY: -shift * at.value }] }));
    const dim = useAnimatedStyle(() => ({ opacity: at.value }));
    const top = useAnimatedStyle(() => ({ opacity: 1 - at.value }));

    // Left from an episode and Down from the buttons land on the chosen season, never on the
    // nearest one (moving in the column chooses).
    const sideLine = useSideLine(season);
    const chosenRef = useRef<React.ComponentRef<typeof View>>(null);
    const resumeRef = useRef<React.ComponentRef<typeof View>>(null);
    const [chosenTag, setChosenTag] = useState<number>();
    const tagChosen = useCallback(() => {
        const tag = findNodeHandle(chosenRef.current);
        if (tag) { setChosenTag(tag); }
    }, []);
    // Back from the episodes goes back up to Resume first.
    useFocusEffect(useCallback(() => {
        if (!down) { return; }
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            tvFocus(resumeRef);
            setDown(false);
            return true;
        });
        return () => sub.remove();
    }, [down]));

    const episodes = seasonEpisodes(meta, season);
    // Specials first in the column (board: "the column scrolls, Specials first").
    const column = seasons.includes(0) ? [0, ...seasons.filter(s => s !== 0)] : seasons;
    const runtime = runtimeOf(meta);
    const count = episodes.length;

    return (
        <View style={[styles.flex, { backgroundColor: colors.background }]}>
            <View style={styles.picture}>
                {picture && <Image source={imageSource(picture)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
            </View>
            <Gradient horizontal colors={['#000', '#000', 'rgba(0,0,0,0.85)', 'rgba(0,0,0,0.25)', 'rgba(0,0,0,0)']} locations={[0, 0.19, 0.32, 0.62, 0.8]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            <Gradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)', '#000', '#000']} locations={[0.42, 0.66, 0.86, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            <Animated.View style={[StyleSheet.absoluteFill, dim]} pointerEvents="none">
                <View style={[StyleSheet.absoluteFill, styles.dim]} />
                <Gradient horizontal colors={['#000', '#000', 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0.3)']} locations={[0, 0.22, 0.45, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            </Animated.View>

            <Animated.View style={[StyleSheet.absoluteFill, slide]}>
                <Animated.View style={[styles.info, top]}>
                    <Text style={[styles.title, { color: colors.text }]} numberOfLines={2} accessibilityRole="header">{meta.name}</Text>
                    {!!info && <Text style={[styles.caption, { color: colors.textSecondary }]}>{info}</Text>}
                    {!!meta.description && <Text style={[styles.body, { color: colors.textSecondary }]} numberOfLines={4}>{meta.description}</Text>}
                    <View style={styles.buttons}>
                        {button && (
                            <ResumeButton
                                ref={resumeRef}
                                label={button.label}
                                sub={button.sub}
                                progress={button.progress}
                                loading={loading}
                                preferFocus={preferFocus}
                                onPress={onMain}
                                onFocus={() => setDown(false)}
                                nextFocusDown={chosenTag}
                            />
                        )}
                        {onStartOver && (
                            <IconButton icon="rotate-ccw" variant="filled" onPress={onStartOver} onFocus={() => setDown(false)} nextFocusDown={chosenTag} accessibilityLabel="Start over" size={60} iconSize={24} />
                        )}
                        <IconButton
                            icon="bookmark"
                            variant="filled"
                            active={saved}
                            onPress={onToggleSaved}
                            onFocus={() => setDown(false)}
                            nextFocusDown={chosenTag}
                            accessibilityLabel={saved ? 'Saved for later. Remove' : 'Save for later'}
                        />
                        {onMore && (
                            <IconButton icon="more-horizontal" variant="filled" onPress={onMore} onFocus={() => setDown(false)} nextFocusDown={chosenTag} accessibilityLabel="More" />
                        )}
                    </View>
                </Animated.View>

                <View style={[styles.band, { top: shift, height }]}>
                    <Animated.View style={[styles.bandHead, dim]}>
                        <Text style={[styles.bandTitle, { color: colors.text }]} numberOfLines={1}>{meta.name}</Text>
                        <Text style={[styles.caption, { color: colors.textSecondary }]}>{`${seasonLabel(season)} · ${count} episode${count === 1 ? '' : 's'}`}</Text>
                    </Animated.View>
                    <ScrollView style={styles.column} contentContainerStyle={styles.columnBody} showsVerticalScrollIndicator={false}>
                        {sideLine.line}
                        {column.map(s => {
                            const chosen = s === season;
                            return (
                                <Touchable
                                    key={s}
                                    ref={chosen ? chosenRef : undefined}
                                    tvFocus="none"
                                    scaleTo={1}
                                    onLayout={e => { sideLine.place(s, e.nativeEvent.layout.y, e.nativeEvent.layout.height); if (chosen) { tagChosen(); } }}
                                    onBlur={() => sideLine.held(s, false)}
                                    onPress={() => onSeason(s)}
                                    onFocus={() => {
                                        sideLine.held(s, true);
                                        setDown(true);
                                        if (!chosen) { onSeason(s); }
                                    }}
                                    accessibilityRole="tab"
                                    accessibilityState={{ selected: chosen }}
                                    accessibilityLabel={seasonLabel(s)}
                                    style={styles.season}
                                >
                                    <Text style={[styles.seasonText, { color: chosen ? colors.text : colors.textSecondary }]} numberOfLines={1}>{seasonLabel(s)}</Text>
                                </Touchable>
                            );
                        })}
                    </ScrollView>
                    <View style={styles.episodes}>
                        <FlashList
                            data={episodes}
                            keyExtractor={v => v.id}
                            extraData={[history, chosenTag]}
                            renderItem={({ item: v }) => (
                                <Episode
                                    video={v}
                                    entry={history.get(historyKey(meta.type, v.id))}
                                    runtime={runtime}
                                    leftTo={chosenTag}
                                    onFocus={() => setDown(true)}
                                    onPress={() => onEpisode(v)}
                                />
                            )}
                            contentContainerStyle={styles.episodesBody}
                            showsVerticalScrollIndicator={false}
                        />
                    </View>
                </View>
            </Animated.View>
        </View>
    );
}

/** "51 min" from the addon's runtime ("51 min", "51min"); undefined for any other form. */
export const runtimeOf = (meta: Meta | MetaPreview) =>
    'runtime' in meta && meta.runtime && /^\d+\s*min/i.test(meta.runtime) ? minutesLabel(parseInt(meta.runtime, 10) * 60) : undefined;

/** One episode: picture, "2. Name", length and time left (or Watched), two lines of story. */
function Episode({ video: v, entry: e, runtime, leftTo, onFocus, onPress }: {
    video: Video; entry?: VideoHistoryEntry; runtime?: string; leftTo?: number; onFocus: () => void; onPress: () => void;
}) {
    const { colors } = useTheme();
    const watched = !!e && isFinished(e.lastPausedPosition, e.duration);
    const length = e && e.duration > 0 ? minutesLabel(e.duration) : runtime;
    const left = e && !watched ? minutesLeft(e.lastPausedPosition, e.duration) : undefined;
    const progress = watched ? 1 : left && e ? e.lastPausedPosition / e.duration : 0;
    const year = !length && v.released ? /^\d{4}/.exec(v.released)?.[0] : undefined;
    const name = v.episode !== undefined ? `${v.episode}. ${v.title}` : v.title;
    return (
        <Touchable
            onPress={onPress}
            onFocus={onFocus}
            nextFocusLeft={leftTo}
            scaleTo={1}
            accessibilityLabel={name}
            accessibilityHint={joinMeta(watched && 'Watched', length, left)}
            style={styles.episode}
        >
            {tvFocused => {
                const c = focusColors(colors, tvFocused);
                return (<>
                    <View style={[styles.thumb, { backgroundColor: colors.surfaceVariant }]}>
                        {v.thumbnail
                            ? <Image source={imageSource(v.thumbnail)} resizeMethod="resize" resizeMode="cover" style={[StyleSheet.absoluteFill, watched && styles.grey]} accessibilityIgnoresInvertColors />
                            : <Feather name="film" size={22} color={colors.textTertiary} />}
                        {watched && <View style={[StyleSheet.absoluteFill, styles.watchedShade]} />}
                        {watched && (
                            <View style={styles.tick}>
                                <Feather name="check" size={18} color="#000" />
                            </View>
                        )}
                        {progress > 0 && <View style={[styles.bar, { width: `${progress * 100}%`, backgroundColor: tvFocused ? '#000' : '#fff' }]} />}
                    </View>
                    <View style={styles.flex}>
                        <Text style={[styles.epTitle, { color: c.text }]} numberOfLines={1}>{name}</Text>
                        <Text style={[styles.epMeta, { color: c.textSecondary }]} numberOfLines={1}>
                            {watched && <Text style={styles.semibold}>Watched</Text>}
                            {watched ? (length ? ` · ${length}` : '') : joinMeta(length, left, year)}
                        </Text>
                        {!!v.overview && <Text style={[styles.epText, { color: c.textSecondary }]} numberOfLines={2}>{v.overview}</Text>}
                    </View>
                </>);
            }}
        </Touchable>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    picture: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '81%' },
    dim: { backgroundColor: 'rgba(0,0,0,0.72)' },
    info: { position: 'absolute', left: 48, top: 80, width: 440, gap: 12 },
    title: { fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -1 },
    caption: { fontSize: 14, lineHeight: 19 },
    body: { fontSize: 16, lineHeight: 22 },
    buttons: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 },
    band: { position: 'absolute', left: 0, right: 0 },
    bandHead: { position: 'absolute', left: 48, top: 30, gap: 4 },
    bandTitle: { fontSize: 26, lineHeight: 32, fontWeight: '700', letterSpacing: -0.4 },
    column: { position: 'absolute', left: 48, top: BAND_TOP, width: 198, bottom: 0 },
    columnBody: { gap: 4, paddingBottom: 27 },
    season: { height: 44, paddingHorizontal: 18, justifyContent: 'center' },
    seasonText: { fontSize: 18, fontWeight: '600' },
    semibold: { fontWeight: '600' },
    episodes: { position: 'absolute', left: 268, right: 36, top: BAND_TOP - 12, bottom: 0 },
    episodesBody: { paddingBottom: 27 },
    episode: { flexDirection: 'row', alignItems: 'flex-start', gap: 18, padding: 10, borderRadius: 16, marginBottom: 6 },
    thumb: { width: 176, height: 99, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
    grey: { filter: [{ grayscale: 1 }] },
    watchedShade: { backgroundColor: 'rgba(0,0,0,0.55)' },
    tick: {
        position: 'absolute', left: '50%', top: '50%', width: 34, height: 34, marginLeft: -17, marginTop: -17,
        borderRadius: 17, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
    },
    bar: { position: 'absolute', left: 0, bottom: 0, height: 4 },
    epTitle: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
    epMeta: { fontSize: 14, lineHeight: 19, marginTop: 2 },
    epText: { fontSize: 14.5, lineHeight: 20, marginTop: 6 },
});

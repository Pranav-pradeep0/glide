// src/screens/PlayerDetailScreen.tsx
// The video page for a film or episode on the device (board page 6, tv/phone-detail): the picture
// with the title and details, Resume (or Play), then Start over / Recap / Haptics, the plot, the
// credits and the file.
import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, Image, ScrollView, useWindowDimensions } from 'react-native';
import { RouteProp, useRoute, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Feather from '@react-native-vector-icons/feather';
import Svg, { Path, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../hooks/useTheme';
import { PictureClock } from '@/components/PictureClock';
import { useThumbnail } from '@/hooks/useThumbnails';
import { useAppStore } from '@/store/appStore';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';
import { ContentDetector } from '../services/ContentDetector';
import { OMDBResult } from '../services/OMDBService';
import { qualityOfSize } from '@/services/addons/mkv';
import { RootStackParamList } from '../types';
import { ImdbIcon } from '../components/VideoPlayer/PlayerIcons';
import { joinMeta } from '@/components/VideoRow';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming, cancelAnimation } from 'react-native-reanimated';
import { useLessMotion } from '@/hooks/useLessMotion';
import { Button, Gradient, IconButton, ResumeButton, Touchable } from '@/components/ui';
import { metrics, type } from '@/theme/theme';
import { RECAP_AVAILABLE } from '@/utils/constants';
import { clockTime, formatFileSize } from '@/utils/formatUtils';
import { getResumablePosition, minutesLabel, minutesLeft, resumeProgress } from '@/utils/playbackResume';
import { IS_TV } from '@/utils/tv';

type DetailRouteProp = RouteProp<RootStackParamList, 'PlayerDetail'>;
type NavigationProp = NativeStackNavigationProp<RootStackParamList>;

const LOG_PREFIX = '[PlayerDetail]';

const known = (value?: string) => (value && value !== 'N/A' ? value : undefined);
// Replaces _SX300.jpg, _SY1000.jpg, _CR0,0,0,0.jpg etc with .jpg: the poster at full size.
const highRes = (url: string) => url.replace(/_S[XY]\d+(?:_CR\d+,\d+,\d+,\d+)?.*?\.jpg$/i, '.jpg');

export default function PlayerDetailScreen() {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    // Phone: scrolled past the clock, which goes back to the theme's own colour.
    const [pictureGone, setPictureGone] = useState(false);
    const route = useRoute<DetailRouteProp>();
    const navigation = useNavigation<NavigationProp>();
    const hapticsEnabled = useAppStore((state) => state.settings.hapticSettings.enabled);
    const { width, height } = useWindowDimensions();

    const { videoPath, videoName, albumName, bucketId, videoSort, startPosition, external, file } = route.params;

    const [movieDetails, setMovieDetails] = useState<OMDBResult | null>(null);
    // The lookup has ended (found or not): until then the picture is a loader, never the frame grab.
    const [lookedUp, setLookedUp] = useState(false);
    useEffect(() => {
        let live = true;
        setMovieDetails(null);
        setLookedUp(false);
        ContentDetector.classify(videoName, true)
            .then(c => { if (live && c.omdbData) { setMovieDetails(c.omdbData); } })
            .catch(error => console.warn(`${LOG_PREFIX} Failed to load details:`, error))
            .finally(() => { if (live) { setLookedUp(true); } });
        return () => { live = false; };
    }, [videoName]);

    // Where it stopped, as the player will resume it.
    const entry = useVideoHistoryStore(s => s.getVideoHistory(videoPath, videoName));
    const at = entry ? getResumablePosition(entry.lastPausedPosition, entry.duration) : null;

    // With haptics, the player looks for an SDH subtitle in the background; its tags only shape them.
    const play = (opts: { haptics?: boolean; startOver?: boolean; recap?: boolean } = {}) => {
        navigation.navigate('VideoPlayer', {
            videoPath,
            videoName,
            cleanTitle: movieDetails?.Title,
            albumName,
            bucketId,
            videoSort,
            imdbId: movieDetails?.imdbID,
            playMode: opts.haptics ? 'with-haptics' : 'normal',
            startPosition,
            external,
            startOver: opts.startOver,
            recap: opts.recap,
        });
    };

    const [plotOpen, setPlotOpen] = useState(false);
    const [plotClamped, setPlotClamped] = useState(false);
    const onPlotLayout = useCallback((lines: number) => { if (!plotOpen) { setPlotClamped(lines > 4); } }, [plotOpen]);

    // The poster, else (only once the lookup is over) the video's own frame. A poster that fails to load falls back to the frame.
    const [badPoster, setBadPoster] = useState<string>();
    const [shownPoster, setShownPoster] = useState<string>();
    const posterUrl = known(movieDetails?.Poster);
    const poster = posterUrl && posterUrl !== badPoster ? highRes(posterUrl) : undefined;
    const { thumbnail, loading: thumbLoading } = useThumbnail(lookedUp && !poster ? videoPath : undefined);
    const picture = poster ?? (lookedUp ? thumbnail ?? undefined : undefined);
    const pictureLoading = !lookedUp || (poster ? shownPoster !== poster : !thumbnail && thumbLoading);
    const pictureImage = !!picture && (
        <Image
            source={{ uri: picture }}
            resizeMethod="resize"
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
            onLoad={poster ? () => setShownPoster(poster) : undefined}
            onError={poster ? () => setBadPoster(posterUrl) : undefined}
            accessibilityIgnoresInvertColors
        />
    );
    // Over the picture while it isn't ready: a soft light sweep, not a grey block.
    const loader = pictureLoading && <PictureLoader />;
    const title = movieDetails?.Title ?? videoName;
    const plot = known(movieDetails?.Plot);
    const imdbRating = known(movieDetails?.imdbRating);
    const info = movieDetails
        ? joinMeta(known(movieDetails.Year), runtimeLabel(known(movieDetails.Runtime)), known(movieDetails.Genre)?.split(',').map(g => g.trim()).join(', '))
        : '';
    const director = known(movieDetails?.Director);
    const starring = known(movieDetails?.Actors);
    const fileLine = joinMeta(albumName, !!file?.width && !!file?.height && qualityOfSize(file.width, file.height), !!file?.size && formatFileSize(file.size));
    // Recap as the player offers it: far enough in, and a title or folder to look the story up by.
    const canRecap = RECAP_AVAILABLE && at !== null && at > 120 && (!!movieDetails?.imdbID || !!albumName);

    const main = at !== null && entry ? (
        <ResumeButton
            label="Resume"
            sub={`${minutesLeft(at, entry.duration)} · from ${clockTime(at)}`}
            progress={resumeProgress(at, entry.duration) ?? 0}
            onPress={() => play()}
            preferFocus
            block={!IS_TV}
        />
    ) : (
        <Button label="Play" icon="play" variant="primary" size="lg" block={!IS_TV} preferFocus onPress={() => play()} style={IS_TV && styles.tvButton} />
    );

    const infoLine = (!!info || !!imdbRating) && (
        <View style={styles.infoLine}>
            {!!info && <Text style={[type.caption, styles.infoText]} numberOfLines={1}>{info}</Text>}
            {!!imdbRating && (
                <View style={styles.rating} accessibilityLabel={`IMDb ${imdbRating}`}>
                    <ImdbIcon size={16} />
                    <Text style={[type.caption, styles.infoText]}>{imdbRating}</Text>
                </View>
            )}
        </View>
    );

    if (IS_TV) {
        return (
            <View style={styles.flex}>
                <View style={styles.tvPicture}>
                    {pictureImage}
                    {loader}
                </View>
                <Gradient horizontal colors={['#000', '#000', 'rgba(0,0,0,0.85)', 'rgba(0,0,0,0.25)', 'rgba(0,0,0,0)']} locations={[0, 0.19, 0.32, 0.62, 0.8]} style={StyleSheet.absoluteFill} pointerEvents="none" />
                <Gradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.85)']} locations={[0.6, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
                <View style={styles.tvInfo}>
                    <Text style={[styles.tvTitle, { color: colors.text }]} numberOfLines={2} accessibilityRole="header">{title}</Text>
                    {infoLine}
                    {!!plot && <Text style={[type.body, styles.tvPlot]} numberOfLines={3}>{plot}</Text>}
                    <View style={styles.tvButtons}>
                        {main}
                        {at !== null && <Button label="Start over" icon="rotate-ccw" onPress={() => play({ startOver: true })} style={styles.tvButton} />}
                        {canRecap && <Button label="Recap" icon="file-text" onPress={() => play({ recap: true })} style={styles.tvButton} />}
                    </View>
                    {(!!director || !!starring) && <Text style={[type.caption, styles.tvCredits, { color: colors.textTertiary }]} numberOfLines={1}>{joinMeta(director, starring)}</Text>}
                    {!!fileLine && <Text style={[type.caption, { color: colors.textTertiary }]} numberOfLines={1}>{fileLine}</Text>}
                </View>
            </View>
        );
    }

    const tiles = [
        at !== null && { label: 'Start over', icon: 'rotate-ccw' as const, onPress: () => play({ startOver: true }) },
        canRecap && { label: 'Recap', icon: 'file-text' as const, onPress: () => play({ recap: true }) },
        // "Haptics" alone and a pulse line read as nothing (owner, 2026-12-09): say it plays, draw a shaking phone.
        hapticsEnabled && { label: 'Play with haptics', icon: 'vibrate' as const, onPress: () => play({ haptics: true }) },
    ].filter(t => !!t);
    const hapticsOnly = !IS_TV && tiles.length === 1 && tiles[0].icon === 'vibrate';
    const pictureHeight = Math.min(width * 470 / 390, 560, height);
    const credits = [
        { label: 'Director', value: director },
        { label: 'Starring', value: starring },
        { label: 'File', value: fileLine, faint: true },
    ].filter(c => c.value);

    return (
        <View style={[styles.flex, { backgroundColor: colors.background }]}>
            <ScrollView contentContainerStyle={{ paddingBottom: metrics.space.xxl + insets.bottom }} showsVerticalScrollIndicator={false} onScroll={e => setPictureGone(e.nativeEvent.contentOffset.y > pictureHeight - insets.top)} scrollEventThrottle={100}>
                <View style={{ height: pictureHeight, backgroundColor: colors.surfaceVariant }}>
                    {pictureImage}
                    {loader}
                    {!picture && !pictureLoading && <View style={styles.placeholder}><Feather name="film" size={48} color={colors.textTertiary} /></View>}
                    <Gradient colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.85)', '#000']} locations={[0, 0.22, 0.45, 0.8, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
                    <View style={styles.name}>
                        <Text style={styles.title} accessibilityRole="header">{title}</Text>
                        {infoLine}
                    </View>
                </View>
                <View style={styles.body}>
                    {/* Nothing to resume and no Recap: Play and Play with haptics share one row (owner, 2026-12-09). */}
                    {hapticsOnly ? (
                        <View style={styles.inlineRow}>
                            <View style={styles.flex}>{main}</View>
                            <Touchable onPress={tiles[0].onPress} accessibilityLabel={tiles[0].label} style={[styles.inlineHaptics, { backgroundColor: colors.fill }]}>
                                <VibrateIcon color={colors.text} size={18} />
                                <Text style={[type.label, { color: colors.text }]} numberOfLines={1}>{tiles[0].label}</Text>
                            </Touchable>
                        </View>
                    ) : main}
                    {tiles.length > 0 && !hapticsOnly && (
                        <View style={styles.tiles}>
                            {tiles.map(t => (
                                <Touchable key={t.label} onPress={t.onPress} accessibilityLabel={t.label} style={[styles.tile, { backgroundColor: colors.fill }]}>
                                    {t.icon === 'vibrate' ? <VibrateIcon color={colors.text} /> : <Feather name={t.icon} size={20} color={colors.text} />}
                                    <Text style={[type.caption, styles.tileLabel, { color: colors.text }]}>{t.label}</Text>
                                </Touchable>
                            ))}
                        </View>
                    )}
                    {!!plot && (
                        <View>
                            <Text
                                style={[type.body, styles.plot, { color: colors.textSecondary }]}
                                numberOfLines={plotOpen ? undefined : 4}
                                onTextLayout={e => onPlotLayout(e.nativeEvent.lines.length)}
                            >
                                {plot}
                            </Text>
                            {(plotClamped || plotOpen) && (
                                <Button variant="ghost" label={plotOpen ? 'Less' : 'More'} onPress={() => setPlotOpen(o => !o)} style={styles.more} />
                            )}
                        </View>
                    )}
                    {credits.length > 0 && (
                        <View style={styles.credits}>
                            {credits.map(c => (
                                <View key={c.label} style={styles.creditRow}>
                                    <Text style={[type.caption, styles.creditLabel, { color: colors.textTertiary }]}>{c.label}</Text>
                                    <Text style={[type.body, styles.creditValue, { color: c.faint ? colors.textSecondary : colors.text }]}>{c.value}</Text>
                                </View>
                            ))}
                        </View>
                    )}
                </View>
            </ScrollView>
            <PictureClock over={!pictureGone} />
            <IconButton
                icon="arrow-left"
                onPress={navigation.goBack}
                accessibilityLabel="Back"
                color="#fff"
                fill="rgba(0,0,0,0.45)"
                style={[styles.back, { top: insets.top + metrics.space.sm }]}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    back: { position: 'absolute', left: metrics.space.sm },
    placeholder: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
    name: { position: 'absolute', left: metrics.gutter, right: metrics.gutter, bottom: 8, gap: 8 },
    title: { fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.6, color: '#fff' },
    infoLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    infoText: { color: 'rgba(255,255,255,0.78)', flexShrink: 1 },
    rating: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    body: { gap: 12, paddingHorizontal: metrics.gutter, paddingTop: 14 },
    tiles: { flexDirection: 'row', gap: 8 },
    inlineRow: { flexDirection: 'row', gap: 8 },
    inlineHaptics: { flex: 1, height: 48, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
    tile: { flex: 1, height: 64, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 6 },
    tileLabel: { fontWeight: '500', textAlign: 'center' },
    plot: { marginTop: 6, lineHeight: 21 },
    more: { alignSelf: 'flex-start', marginLeft: -metrics.space.lg },
    credits: { gap: 10, marginTop: 4 },
    creditRow: { flexDirection: 'row', gap: 12, alignItems: 'baseline' },
    creditLabel: { width: 72 },
    creditValue: { flex: 1 },
    // TV (board tv-detail): picture at the right, the title, details and buttons at the left.
    tvPicture: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '81%' },
    tvInfo: { position: 'absolute', left: 48, top: 70, width: 560, gap: 12 },
    tvTitle: { fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -1 },
    tvPlot: { color: 'rgba(255,255,255,0.75)' },
    tvButtons: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
    tvButton: { height: 60, paddingHorizontal: 24 },
    tvCredits: { marginTop: 14 },
});

/** A phone with shake lines either side (Feather has no vibration glyph), drawn like Feather's: 24 grid, 2 stroke. */
function VibrateIcon({ color, size = 20 }: { color: string; size?: number }) {
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <Rect x={8} y={3} width={8} height={18} rx={2} />
            <Path d="M4 8v8M1.5 10v4M20 8v8M22.5 10v4" />
        </Svg>
    );
}

/** OMDB's "139 min" as "2 h 19 min", like the rest of the app; other forms as given. */
const runtimeLabel = (r?: string) => (r && /^\d+\s*min$/i.test(r) ? minutesLabel(parseInt(r, 10) * 60) : r);

/** Sweep: one pass of the light band, then a short rest. */
const SWEEP_MS = 1400;
const SWEEP_REST_MS = 400;

/**
 * The picture's place while it loads: the picture area's own dark tone, a faint film mark, and a
 * soft band of light gliding across (UI thread only: one translateX). Fades in after 300 ms so a quick
 * lookup shows nothing; still when motion is reduced.
 */
function PictureLoader() {
    const { colors } = useTheme();
    const lessMotion = useLessMotion();
    const [w, setW] = useState(0);
    const shown = useSharedValue(0);
    const x = useSharedValue(0);
    useEffect(() => {
        shown.value = withDelay(300, withTiming(1, { duration: lessMotion ? 0 : 250 }));
        if (!lessMotion) {
            x.value = withDelay(300, withRepeat(withDelay(SWEEP_REST_MS, withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.cubic) })), -1));
        }
        return () => { cancelAnimation(shown); cancelAnimation(x); };
    }, [lessMotion, shown, x]);
    const fade = useAnimatedStyle(() => ({ opacity: shown.value }));
    // The band is as wide as the area and travels from fully left of it to fully right.
    const sweep = useAnimatedStyle(() => ({ transform: [{ translateX: (x.value * 2 - 1) * w }] }), [w]);
    return (
        <Animated.View
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.surfaceVariant, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, fade]}
            onLayout={e => setW(e.nativeEvent.layout.width)}
            pointerEvents="none"
        >
            <Feather name="film" size={40} color={colors.textTertiary} style={{ opacity: 0.5 }} />
            {!lessMotion && w > 0 && (
                <Animated.View style={[StyleSheet.absoluteFill, sweep]}>
                    <Gradient horizontal colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.07)', 'rgba(255,255,255,0)']} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
                </Animated.View>
            )}
        </Animated.View>
    );
}

// Recents' lead (board page 6 tv/phone-recents): the last unfinished video with the Resume button
// and Start over. Phone: a large card. TV: the TV page layout (picture at the right, the title and
// buttons at the left), with "Recently watched" as a row of cards below.
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Feather from '@react-native-vector-icons/feather';
import { FlashList } from '@shopify/flash-list';
import { focusColors, Gradient, IconButton, PictureRow, ResumeButton, Touchable } from '@/components/ui';
import { getRelativeTime, joinMeta, prettyTitle } from '@/components/VideoRow';
import { useTheme } from '@/hooks/useTheme';
import { useThumbnail } from '@/hooks/useThumbnails';
import { imageSource } from '@/services/addons/http';
import type { VideoHistoryEntry } from '@/types';
import { metrics, type } from '@/theme/theme';
import { isFinished, minutesLabel, minutesLeft, resumeProgress } from '@/utils/playbackResume';
import { sourceOf } from '@/utils/videoSource';

/** Where it came from: the folder for a file on the device ("Movies"), else the source ("Telegram"). */
function whereFrom(path: string) {
    const s = sourceOf(path);
    const folder = s.kind === 'device' ? path.split('/').slice(-2, -1)[0] : undefined;
    return { icon: s.icon, label: folder || s.label };
}

/** The entry's picture: an addon title's own, else a frame of the video. */
function usePicture(e: VideoHistoryEntry): string | undefined {
    const { thumbnail } = useThumbnail(e.addon ? undefined : e.videoPath, e.stopFrameMs);
    return e.addon?.background ?? e.addon?.poster ?? thumbnail ?? undefined;
}

const nameOf = (e: VideoHistoryEntry) => e.addon?.title ?? prettyTitle(e.videoName).title;
/** "4 min left", or Watched. */
export const leftLine = (e: VideoHistoryEntry) =>
    (isFinished(e.lastPausedPosition, e.duration) ? 'Watched' : minutesLeft(e.lastPausedPosition, e.duration));

interface HeroProps {
    entry: VideoHistoryEntry;
    onResume: () => void;
    onStartOver: () => void;
    onMore: () => void;
}

/** Phone: the large card. */
export function RecentsHero({ entry, onResume, onStartOver, onMore }: HeroProps) {
    const picture = usePicture(entry);
    const from = whereFrom(entry.videoPath);
    return (
        // The whole card plays from where you stopped, as Resume does (owner 2026-12-12).
        <Touchable onPress={onResume} scaleTo={0.985} accessibilityLabel={`Resume ${nameOf(entry)}`} style={styles.card}>
            {!!picture && <Image source={entry.addon ? imageSource(picture) : { uri: picture }} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
            <Gradient colors={['rgba(0,0,0,0.25)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.92)']} locations={[0, 0.3, 0.6, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            <View style={styles.from}>
                <Feather name={from.icon} size={11} color="#fff" />
                <Text style={styles.fromText} numberOfLines={1}>{from.label}</Text>
            </View>
            <IconButton icon="more-horizontal" onPress={onMore} accessibilityLabel={`More options for ${nameOf(entry)}`} color="#fff" fill="rgba(0,0,0,0.45)" size={36} iconSize={18} style={styles.more} />
            <View style={styles.cardFoot}>
                <View>
                    <Text style={[type.caption, styles.caption]}>Continue watching</Text>
                    <Text style={styles.cardTitle} numberOfLines={2}>{nameOf(entry)}</Text>
                </View>
                <View style={styles.buttons}>
                    <ResumeButton label="Resume" sub={leftLine(entry)} progress={resumeProgress(entry.lastPausedPosition, entry.duration) ?? 0} onPress={onResume} compact onPlayer />
                    <IconButton icon="rotate-ccw" onPress={onStartOver} accessibilityLabel="Start over" color="#fff" fill="rgba(255,255,255,0.16)" size={50} iconSize={20} />
                </View>
            </View>
        </Touchable>
    );
}

/** TV: the page layout, then "Recently watched" as a row of cards. */
export function TvRecents({ entry, rest, onResume, onStartOver, onMore, onOpen, onMoreFor }: HeroProps & {
    rest: VideoHistoryEntry[];
    onOpen: (e: VideoHistoryEntry) => void;
    onMoreFor: (e: VideoHistoryEntry) => void;
}) {
    const { colors } = useTheme();
    const picture = usePicture(entry);
    const from = whereFrom(entry.videoPath);
    const details = joinMeta(entry.duration > 0 && minutesLabel(entry.duration), `Watched ${getRelativeTime(entry.lastWatchedTime).replace(/^1 day ago$/, 'yesterday')}`);
    return (
        <View style={styles.flex}>
            <View style={styles.tvPicture}>
                {!!picture && <Image source={entry.addon ? imageSource(picture) : { uri: picture }} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
            </View>
            <Gradient horizontal colors={[colors.background, colors.background, 'rgba(0,0,0,0.85)', 'rgba(0,0,0,0.25)', 'rgba(0,0,0,0)']} locations={[0, 0.19, 0.32, 0.62, 0.8]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            <Gradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.4)', colors.background, colors.background]} locations={[0.34, 0.5, 0.74, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            <View style={styles.tvInfo}>
                <View style={styles.tvCaption}>
                    <Feather name={from.icon} size={14} color={colors.textSecondary} />
                    <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>{`Continue watching · ${from.label}`}</Text>
                </View>
                <Text style={[styles.tvTitle, { color: colors.text }]} numberOfLines={2}>{nameOf(entry)}</Text>
                <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>{details}</Text>
                <View style={styles.tvButtons}>
                    <ResumeButton label="Resume" sub={leftLine(entry)} progress={resumeProgress(entry.lastPausedPosition, entry.duration) ?? 0} onPress={onResume} preferFocus />
                    <IconButton icon="rotate-ccw" variant="filled" onPress={onStartOver} accessibilityLabel="Start over" size={60} iconSize={24} />
                    <IconButton icon="more-horizontal" variant="filled" onPress={onMore} accessibilityLabel={`More options for ${nameOf(entry)}`} size={60} iconSize={24} />
                </View>
            </View>
            {rest.length > 0 && (
                <View style={styles.tvRow}>
                    <Text style={[type.section, styles.tvRowTitle, { color: colors.text }]} accessibilityRole="header">Recently watched</Text>
                    <PictureRow>
                        <FlashList
                            horizontal
                            data={rest}
                            keyExtractor={e => e.videoPath}
                            renderItem={({ item }) => <RecentCard entry={item} onPress={() => onOpen(item)} onLongPress={() => onMoreFor(item)} />}
                            ItemSeparatorComponent={Gap}
                            contentContainerStyle={styles.tvRowBody}
                            showsHorizontalScrollIndicator={false}
                        />
                    </PictureRow>
                </View>
            )}
        </View>
    );
}

const Gap = () => <View style={styles.gap} />;

/** TV: one recent video, picture with its progress, name and time left. */
function RecentCard({ entry, onPress, onLongPress }: { entry: VideoHistoryEntry; onPress: () => void; onLongPress: () => void }) {
    const { colors } = useTheme();
    const picture = usePicture(entry);
    const watched = isFinished(entry.lastPausedPosition, entry.duration);
    const progress = watched ? 1 : entry.duration > 0 ? entry.lastPausedPosition / entry.duration : 0;
    return (
        <Touchable onPress={onPress} onLongPress={onLongPress} tvFocus="picture" accessibilityLabel={nameOf(entry)} accessibilityHint={leftLine(entry)} style={styles.recent}>
            {tvFocused => (<>
                {/* No picture: the box itself takes the focus fill, so the card reads as chosen. */}
                <View style={[styles.recentPicture, { backgroundColor: !picture && tvFocused ? focusColors(colors, true).fill : colors.surfaceVariant }]}>
                    {!picture && <Feather name="film" size={32} color={tvFocused ? colors.onPrimaryMuted : colors.textTertiary} style={styles.noPicture} />}
                    {!!picture && <Image source={entry.addon ? imageSource(picture) : { uri: picture }} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
                    <View style={styles.track}><View style={[styles.fill, { width: `${progress * 100}%` }]} /></View>
                </View>
                <Text style={[styles.recentName, { color: focusColors(colors, false).text }, tvFocused && styles.bold]} numberOfLines={1}>{nameOf(entry)}</Text>
                {!!leftLine(entry) && <Text style={[type.caption, styles.recentLine, { color: colors.textSecondary }]} numberOfLines={1}>{leftLine(entry)}</Text>}
            </>)}
        </Touchable>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    bold: { fontWeight: '700' },
    noPicture: { alignSelf: 'center', marginTop: 'auto', marginBottom: 'auto' },
    card: { height: 300, borderRadius: 24, overflow: 'hidden', marginHorizontal: metrics.gutter, marginTop: 4 },
    from: {
        position: 'absolute', left: 14, top: 14, flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingHorizontal: 10, paddingVertical: 4, borderRadius: metrics.radius.pill, backgroundColor: 'rgba(0,0,0,0.45)', maxWidth: '60%',
    },
    fromText: { ...type.micro, color: '#fff' },
    more: { position: 'absolute', right: 4, top: 4 },
    cardFoot: { position: 'absolute', left: 16, right: 16, bottom: 16, gap: 12 },
    caption: { color: 'rgba(255,255,255,0.7)' },
    cardTitle: { fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.3, color: '#fff' },
    buttons: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    tvPicture: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '81%' },
    tvInfo: { position: 'absolute', left: metrics.gutter, top: 52, width: 520, gap: 10 },
    tvCaption: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    tvTitle: { fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -1 },
    tvButtons: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
    // Board 330; raised so the cards don't crowd the screen's foot (owner, 2026-12-10).
    tvRow: { position: 'absolute', left: 0, right: 0, top: 290, bottom: 0, gap: 12 },
    tvRowTitle: { paddingHorizontal: metrics.gutter },
    tvRowBody: { paddingHorizontal: metrics.gutter, paddingVertical: 10 },
    gap: { width: 20 },
    recent: { width: 200, gap: 8 },
    recentPicture: { height: 112, borderRadius: 12, overflow: 'hidden' },
    track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: 'rgba(255,255,255,0.25)' },
    fill: { height: 4, backgroundColor: '#fff' },
    recentName: { fontSize: 16, lineHeight: 21, fontWeight: '500' },
    recentLine: { marginTop: -4 },
});

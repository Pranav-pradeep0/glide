// src/components/VideoOptionsBottomSheet.tsx
import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, Image, NativeModules } from 'react-native';
import Feather from '@react-native-vector-icons/feather';
import { useTheme } from '@/hooks/useTheme';
import { VideoFile, VideoHistoryEntry } from '@/types';
import { clockTime, formatDuration, formatFileSize } from '@/utils/formatUtils';
import { useThumbnail } from '@/hooks/useThumbnails';
import { ListGroup, ListRow, Sheet, showDialog } from '@/components/ui';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';
import { getResumablePosition, isFinished, minutesLeft } from '@/utils/playbackResume';
import { metrics, type } from '@/theme/theme';
import { IS_TV } from '@/utils/tv';
import { isTelegram, TelegramService, useTelegramSaves } from '@/services/TelegramService';
import { isAddonKey } from '@/services/addons/play';

/** One addon title's type, as a word. */
const ADDON_TYPES: Record<string, string> = { movie: 'Movie', series: 'Series', channel: 'Channel', tv: 'TV', anime: 'Anime' };

interface VideoOptionsProps {
    visible: boolean;
    video: VideoFile | VideoHistoryEntry | null;
    onClose: () => void;
    onPlay: () => void;
    /** Left out where the file isn't on this device (a network share): no Share or Delete row. */
    onShare?: () => void;
    onDelete?: () => void;
    onClearHistory?: () => void;
    /** Opened from Saved for later: Remove takes it off that list and leaves its place in the film. */
    fromSaved?: boolean;
    /** Start over: plays from the beginning. Left out: the saved place goes to 0, then Play. */
    onStartOver?: () => void;
}

interface ExtendedMeta {
    bitrate?: string;
    video?: string;
    audio?: string;
    subtitles?: string;
    loading: boolean;
}


/** Remove from Recents, or from Saved for later, asking first (Recents' own words). */
export function confirmRemove(path: string, name: string, fromSaved = false) {
    const store = useVideoHistoryStore.getState();
    showDialog(`Remove "${name}" from ${fromSaved ? 'Saved for later' : 'Recents'}?`, undefined, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => (fromSaved ? store.setSaved(path, name, undefined, false) : store.clearVideoHistory(path)) },
    ]);
}

/** Delete or cancel a Telegram download, asking first. Shared with the player's download button. */
export function confirmUnsave(path: string, saved: boolean) {
    showDialog(
        saved ? 'Delete download' : 'Cancel download',
        saved ? 'The downloaded copy is deleted from this device. The film stays in Telegram.' : 'The download stops.',
        [
            { text: 'Keep', style: 'cancel' },
            { text: saved ? 'Delete' : 'Stop', style: 'destructive', onPress: () => { TelegramService.unsave(path).catch(() => {}); } },
        ],
    );
}

/**
 * Built on first opening: it follows the watch history, and one never opened, on the page behind the
 * player, redrew for 150-190 ms at every pause on a TV.
 */
export const VideoOptionsBottomSheet: React.FC<VideoOptionsProps> = props => {
    const [used, setUsed] = useState(props.visible);
    if (props.visible && !used) { setUsed(true); }
    return used ? <OptionsSheet {...props} /> : null;
};

const OptionsSheet: React.FC<VideoOptionsProps> = ({
    visible,
    video,
    onClose,
    onPlay,
    onShare,
    onDelete,
    onClearHistory,
    fromSaved,
    onStartOver,
}) => {
    const { colors } = useTheme();

    const path = video ? ('path' in video ? video.path : video.videoPath) : '';
    const name = video ? ('name' in video ? video.name : video.videoName) : '';
    const duration = video ? video.duration : 0;
    const size = video && 'size' in video ? video.size : (video && 'fileSize' in video ? video.fileSize : 0);
    const date = video && 'modifiedDate' in video ? video.modifiedDate : (video && 'lastWatchedTime' in video ? video.lastWatchedTime : 0);
    const dateLabel = video && 'lastWatchedTime' in video ? 'Watched' : 'Modified';
    const resolution = video && 'width' in video && video.width && video.height ? `${video.width} × ${video.height}` : null;
    const smb = path.startsWith('smb://');
    // An app's link: its "folder" is a server path (a debrid token, say), and secure_uri hides it anyway.
    const link = /^https?:/.test(path);
    // Telegram: the "folder" is a chat id, and reading metadata would download part of the film.
    const tg = isTelegram(path);
    // An addon title: the "folder" is its type ("movie"), shown as a word ("Movie").
    const addon = isAddonKey(path);
    const addonType = addon ? ADDON_TYPES[path.split('/')[2]] : undefined;
    const folder = link || tg || isAddonKey(path) ? undefined : path.split('/').slice(0, -1).pop();
    const saves = useTelegramSaves();
    const saved = tg ? saves.find(s => s.uri === path) : undefined;

    // The store, not `video`: a Recents entry handed in is a snapshot.
    const entry = useVideoHistoryStore((s) => (path ? s.getVideoHistory(path) : null));
    const setWatchedPosition = useVideoHistoryStore((s) => s.setWatchedPosition);
    const watchedDuration = entry?.duration || duration;
    const position = entry?.lastPausedPosition ?? 0;
    const resumeAt = getResumablePosition(position, watchedDuration);
    const finished = isFinished(position, watchedDuration);
    const setPosition = (seconds: number) => setWatchedPosition(path, name, seconds, watchedDuration);

    // From Recents, the same stop frame the row shows.
    const { thumbnail } = useThumbnail(path, video && 'videoPath' in video ? video.stopFrameMs : undefined);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const [extendedMeta, setExtendedMeta] = useState<ExtendedMeta>({ loading: false });

    useEffect(() => {
        if (!visible) {
            setDetailsOpen(false);
            return;
        }
        if (!path) {return;}
        // Details or ⋯ usually comes before Play: start the film's head and tail now.
        if (tg) {TelegramService.prefetch(path);}
        let cancelled = false;
        setExtendedMeta({ loading: true });

        const syncModule = NativeModules.SubtitleSyncModule;
        // It reads local files only.
        if (syncModule?.getVideoMetadata && !smb && !link && !tg) {
            syncModule.getVideoMetadata(path).then((data: any) => {
                if (cancelled) {return;}
                if (!data) {
                    setExtendedMeta({ loading: false });
                    return;
                }

                const subtitlesList = data.subtitles as { lang: string; codec: string }[] | undefined;
                const subtitles = subtitlesList && subtitlesList.length > 0
                    ? `${[...new Set(subtitlesList.map(t => t.lang))].join(', ')} · ${[...new Set(subtitlesList.map(t => t.codec))].join(' / ')}`
                    : undefined;

                setExtendedMeta({
                    bitrate: data.bitrate || undefined,
                    video: data.video || undefined,
                    audio: data.audio || undefined,
                    subtitles,
                    loading: false,
                });
            }).catch(() => {
                if (!cancelled) {setExtendedMeta({ loading: false });}
            });
        } else {
            setExtendedMeta({ loading: false });
        }

        return () => { cancelled = true; };
    }, [visible, path, smb, link, tg]);

    const formattedDate = useMemo(() => {
        if (!date) { return null; }
        return new Date(date).toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    }, [date]);


    if (!video) { return null; }

    const handleAction = (action: () => void) => {
        onClose();
        setTimeout(action, 250);
    };

    const folderLabel = folder && smb ? decodeURIComponent(folder) : folder;
    // An addon title part-watched: where it is, as its Resume button says ("S1 E2 · 6 min left", "9 min left · from 6:12").
    const left = addon && resumeAt !== null ? minutesLeft(position, watchedDuration) : undefined;
    const ep = entry?.addon?.episode !== undefined ? `S${entry.addon.season ?? 1} E${entry.addon.episode}` : undefined;
    const metaLine = left ? (ep ? `${ep} · ${left}` : `${left} · from ${clockTime(position)}`)
        : [duration ? formatDuration(duration) : null, size ? formatFileSize(size) : null, folderLabel ?? addonType].filter(Boolean).join(' · ');

    const details: [string, string | null | undefined][] = [
        ['Duration', duration ? formatDuration(duration) : null],
        ['Size', size ? formatFileSize(size) : null],
        [dateLabel, formattedDate],
        ['Resolution', resolution],
        ['Video', extendedMeta.video],
        ['Audio', extendedMeta.audio],
        ['Bitrate', extendedMeta.bitrate],
        ['Subtitles', extendedMeta.subtitles],
        ['Folder', folderLabel],
    ];

    return (
        <Sheet visible={visible} onClose={onClose} side={addon}>
            <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.header}>
                    <View style={[styles.thumbnail, { backgroundColor: colors.surfaceVariant }]}>
                        {thumbnail ? (
                            <Image source={{ uri: thumbnail }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                        ) : (
                            <Feather name="film" size={20} color={colors.textTertiary} />
                        )}
                    </View>
                    <View style={styles.headerText}>
                        <Text style={[type.heading, { color: colors.text }]} numberOfLines={2}>{name}</Text>
                        {!!metaLine && (
                            <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>{metaLine}</Text>
                        )}
                    </View>
                </View>

                <ListGroup inset>
                    {/* An addon title (board 6, More on addon films and series): Start over, Mark as watched, Remove. */}
                    {!addon && <ListRow icon="play" title={resumeAt !== null ? `Resume from ${formatDuration(resumeAt)}` : 'Play'} onPress={() => handleAction(onPlay)} preferFocus />}
                    {resumeAt !== null && (
                        <ListRow icon="rotate-ccw" title="Start over" onPress={() => handleAction(onStartOver ?? (() => { setPosition(0); onPlay(); }))} preferFocus={addon} />
                    )}
                    {watchedDuration > 0 && (finished
                        ? <ListRow icon="eye-off" title="Mark as unwatched" onPress={() => handleAction(() => setPosition(0))} />
                        : <ListRow icon="check-circle" title="Mark as watched" onPress={() => handleAction(() => setPosition(watchedDuration))} />
                    )}
                    {tg && saved && saved.state !== 'saved' && (
                        <ListRow
                            icon={saved.state === 'paused' ? 'play' : 'pause'}
                            title={saved.state === 'paused' ? 'Resume' : 'Pause'}
                            onPress={() => handleAction(() => { (saved.state === 'paused' ? TelegramService.resumeSave(path) : TelegramService.pauseSave(path)).catch(() => {}); })}
                        />
                    )}
                    {tg && (saved
                        ? <ListRow
                            icon={saved.state === 'saved' ? 'trash-2' : 'x-circle'}
                            title={saved.state === 'saved' ? 'Delete download' : 'Cancel download'}
                            destructive={saved.state === 'saved'}
                            onPress={() => handleAction(() => confirmUnsave(path, saved.state === 'saved'))}
                        />
                        : <ListRow icon="download" title="Download" onPress={() => handleAction(() => { TelegramService.save(path, { name, duration }).catch(() => {}); })} />
                    )}
                    {onShare && !IS_TV && <ListRow icon="share-2" title="Share" onPress={() => handleAction(onShare)} />}
                    {onClearHistory && (
                        <ListRow icon="x-circle" title={`Remove from ${fromSaved ? 'Saved for later' : 'Recents'}`} onPress={() => handleAction(onClearHistory)} />
                    )}
                    {onDelete && <ListRow icon="trash-2" title="Delete from device" destructive onPress={() => handleAction(onDelete)} />}
                </ListGroup>

                {!addon && <ListGroup inset style={styles.details}>
                    <ListRow
                        title="Details"
                        onPress={() => setDetailsOpen(open => !open)}
                        trailing={<Feather name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />}
                    />
                    {detailsOpen && details.filter(([, value]) => !!value).map(([label, value]) => (
                        <ListRow key={label} title={label} value={value ?? undefined} />
                    ))}
                    {detailsOpen && extendedMeta.loading && <ListRow title="Reading file…" />}
                </ListGroup>}
            </ScrollView>
        </Sheet>
    );
};

const styles = StyleSheet.create({
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: metrics.space.md,
        paddingBottom: metrics.space.lg,
    },
    thumbnail: {
        width: 96,
        aspectRatio: 16 / 9,
        borderRadius: metrics.radius.sm,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerText: { flex: 1, gap: 4 },
    details: { marginTop: metrics.space.md },
});

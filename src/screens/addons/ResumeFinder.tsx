// Resume from Continue watching or Recents: the player opens at the tap, finds last time's source
// here, then turns into the player in place. One Resuming screen from the tap to the first frame.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SLOW_MS, useAfter, WaitingScreen } from '@/components/VideoPlayer/PlayerMessages';
import { progressOf } from '@/components/VideoRow';
import { formatTime } from '@/hooks/video-player/types';
import { usePlayerActivity } from '@/navigation/ExternalPlayerContext';
import VideoPlayerScreen from '@/screens/VideoPlayerScreen';
import { AddonService } from '@/services/addons/AddonService';
import { filmVideoId, historyKey, lastUsedFor, mainAction, nextSources, playerParams } from '@/services/addons/play';
import { rankContext } from '@/services/addons/playRecord';
import type { Meta, MetaPreview } from '@/services/addons/types';
import { VideoOrientationService } from '@/services/VideoOrientationService';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';
import type { RootStackParamList } from '@/types';

type Props = NativeStackScreenProps<RootStackParamList, 'VideoPlayer'>;

/** The VideoPlayer route: finding a source first when it was opened to resume one. */
export default function PlayerRoute(props: Props) {
    return props.route.params.find ? <ResumeFinder {...props} /> : <VideoPlayerScreen {...props} />;
}

function ResumeFinder({ navigation, route }: Props) {
    const { type, id, preview } = route.params.find!;
    const [found, setFound] = useState<{ meta: Meta | MetaPreview; addonId?: string } | null>(null);
    // '' (Discover's Play): the title's main video, as its page's Play would pick, once the details come.
    const [videoId, setVideoId] = useState(route.params.find!.videoId);
    const e = useMemo(() => (videoId ? useVideoHistoryStore.getState().history.get(historyKey(type, videoId)) : undefined), [type, videoId]);
    const meta = found?.meta;
    const video = meta && 'videos' in meta ? meta.videos.find(v => v.id === videoId) : undefined;

    // Turns with the phone from the tap, as the player will, so it doesn't rotate halfway through.
    // Handed to the player: it keeps the rotation (its own mount sets the same).
    const activity = usePlayerActivity();
    const handedOver = useRef(false);
    useEffect(() => {
        VideoOrientationService.enableAuto(activity);
        return () => { if (!handedOver.current) { VideoOrientationService.release(activity); } };
    }, [activity]);

    // No source after all: the title's source list, so the user chooses.
    const list = () => navigation.popTo('Title', { type, id, preview, sheet: videoId ? { videoId, at: Date.now() } : undefined });

    useEffect(() => {
        const abort = new AbortController();
        (async () => {
            const r = await AddonService.meta(type, id, abort.signal).catch(() => null);
            if (abort.signal.aborted) { return; }
            const m: Meta | MetaPreview = r?.meta ?? preview;
            setFound({ meta: m, addonId: r?.addonId });
            const entries = [...useVideoHistoryStore.getState().history.values()];
            const vid = videoId || mainAction(m, entries)?.videoId || filmVideoId(m);
            setVideoId(vid);
            const v = r?.meta.videos?.find(x => x.id === vid);
            const picked = await AddonService.pick(m, v, lastUsedFor(entries, m), r?.addonId, abort.signal, rankContext(m));
            if (abort.signal.aborted) { return; }
            if (!picked) { list(); return; }
            // Turns this route into the player; its Resuming screen is drawn the same, at once.
            handedOver.current = true;
            navigation.setParams({
                ...playerParams(m, v, picked.source, nextSources(picked.answers, picked.source, rankContext(m))),
                find: undefined,
            });
        })();
        return () => abort.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per resume
    }, [type, id, videoId]);

    const slow = useAfter(true, SLOW_MS);
    const a = e?.addon;
    const at = route.params.startOver ? 0 : e?.lastPausedPosition ?? 0;
    const season = video?.season ?? a?.season;
    const episode = video?.episode ?? a?.episode;
    return (
        <View style={styles.screen}>
            <WaitingScreen
                instant
                // The player's picture (an episode's still, else the title's wide one); last time's until the details come.
                picture={video?.thumbnail ?? meta?.background ?? a?.background}
                title={meta?.name ?? preview.name}
                resuming={at > 0 ? {
                    line: [episode !== undefined ? `S${season ?? 1} E${episode}` : undefined, video?.title ?? a?.episodeTitle, at > 0 ? formatTime(at) : undefined]
                        .filter(Boolean).join(' · '),
                    progress: e?.duration ? progressOf(e.duration, at) : undefined,
                } : undefined}
                slow={slow}
                onAllSources={list}
                onCancel={() => navigation.goBack()}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: '#000' },
});

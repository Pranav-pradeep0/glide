import { ContentDetector } from './ContentDetector';
import { CommonActions } from '@react-navigation/native';
import { DeepLinkService } from './DeepLinkService';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';
import { isAddonKey, isChannel, titleRoute } from './addons/play';
import { ADDONS_ENABLED } from '@/utils/constants';

export class NavigationService {
    /**
     * Check if the path is a network stream
     */
    static isNetworkStream(videoPath: string): boolean {
        return videoPath.startsWith('http://') ||
            videoPath.startsWith('https://') ||
            videoPath.startsWith('rtsp://') ||
            videoPath.startsWith('smb://') ||
            videoPath.startsWith('tg://') ||
            isAddonKey(videoPath);
    }

    /**
     * Handles navigation to the video player or details screen based on content type.
     *
     * @param navigation The navigation object from useNavigation
     * @param videoPath The absolute path to the video file
     * @param extraParams Optional extra parameters to pass to the screens (e.g. videoName, isExternalOpen)
     */
    static async handleVideoNavigation(
        navigation: any,
        videoPath: string,
        extraParams: any = {}
    ) {
        if (!videoPath) {
            console.warn('[NavigationService] No video path provided');
            return;
        }

        // An addon title (docs/addons.md 8.4): its page fetches sources again and resumes.
        if (isAddonKey(videoPath)) {
            const entry = useVideoHistoryStore.getState().history.get(videoPath);
            if (ADDONS_ENABLED && entry?.addon) {
                const r = titleRoute({ ...entry, addon: entry.addon });
                // Resuming (not a live channel): straight to the player, which finds last time's source.
                if (r.sheet && !isChannel(entry.addon)) {
                    // The film page goes under it, so Back (and Cancel) land there, as before.
                    navigation.navigate('Title', { ...r, sheet: undefined });
                    navigation.navigate('VideoPlayer', { videoPath: '', videoName: entry.addon.title, startOver: extraParams.startOver, find: { type: r.type, id: r.id, videoId: r.sheet.videoId, preview: r.preview } });
                } else {
                    navigation.navigate('Title', r);
                }
            }
            return;
        }

        // For network streams, always go directly to VideoPlayer (skip PlayerDetail)
        if (this.isNetworkStream(videoPath)) {
            if (__DEV__) {console.log('[NavigationService] Network stream detected, skipping PlayerDetail');}
            const derivedName = DeepLinkService.getVideoNameFromUri(videoPath);
            navigation.navigate('VideoPlayer', {
                videoPath,
                videoName: extraParams.videoName || derivedName || 'Stream',
                playMode: 'normal', // No haptics for streams
                ...extraParams,
            });
            return;
        }

        // Use synchronous classification for immediate UI response
        const classification = ContentDetector.classifySync(videoPath);
        if (__DEV__) {console.log('[NavigationService] Classified video:', { path: videoPath, classification });}

        const isProfessionalContent =
            classification.contentType === 'movie' ||
            classification.contentType === 'series';

        if (isProfessionalContent) {
            // It's a Movie or TV Show -> Go to Detail Screen (Haptics, Metadata, Subtitles)
            navigation.navigate('PlayerDetail', {
                videoPath,
                videoName: extraParams.videoName,
                ...extraParams,
            });
        } else {
            // It's a Home Video / Unknown -> Play Directly
            navigation.navigate('VideoPlayer', {
                videoPath,
                videoName: extraParams.videoName,
                ...extraParams,
            });
        }
    }
}



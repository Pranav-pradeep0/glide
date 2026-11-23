import { useEffect, useState } from 'react';
import * as RNFS from '@dr.pogodin/react-native-fs';
import { ADDONS_ENABLED } from '@/utils/constants';
import { useAddonStore } from '@/store/addonStore';
import { capabilities } from '@/services/addons/route';
import { AddonService } from '@/services/addons/AddonService';
import { localVideoId, subtitleEntries, type AddonSubtitleEntry } from '@/services/addons/subtitles';
import type { AddonPlayContext } from '@/services/addons/types';
import { ContentDetector } from '@/services/ContentDetector';
import { SmbService } from '@/services/SmbService';
import { isAbortError } from '@/utils/network';

/** A switched-on subtitles addon is installed (known without opening any link). */
function hasSubtitlesAddon(): boolean {
    const { addons, allowAdult } = useAddonStore.getState();
    return addons.some(a => a.enabled && (allowAdult || !a.manifest.adult) && capabilities(a.manifest).subtitles);
}

/** Size of a file on the phone or a share, for addons that match subtitles by it. Telegram: unknown. */
async function fileSize(path: string): Promise<number | undefined> {
    try {
        if (path.startsWith('smb://')) {
            const cut = path.lastIndexOf('/');
            const name = decodeURIComponent(path.slice(cut + 1));
            return (await SmbService.list(path.slice(0, cut))).find(e => e.name === name)?.size;
        }
        if (path.startsWith('/') || path.startsWith('file://')) {
            return (await RNFS.stat(path.replace('file://', ''))).size;
        }
        return undefined;
    } catch {
        return undefined;
    }
}

/**
 * The player's "Addons" subtitle choices (docs/addons.md 8.3, S7), asked once per video:
 * - addon plays: the source's own subtitles, then subtitle addons for its video id (or its IMDb form);
 * - films from the phone, a share or Telegram: subtitle addons for the IMDb id (the route's, else
 *   looked up from the file name the way the details screen does) as `tt…` or `tt…:{s}:{e}`.
 * Empty, and nothing is looked up, without a switched-on subtitles addon.
 */
export function useAddonSubtitles(videoPath: string, videoName: string, imdbId: string | undefined, addon: AddonPlayContext | undefined): AddonSubtitleEntry[] {
    const [entries, setEntries] = useState<AddonSubtitleEntry[]>([]);

    useEffect(() => {
        const own = addon?.subtitles ?? [];
        const ask = ADDONS_ENABLED && hasSubtitlesAddon();
        if (!ADDONS_ENABLED || (!ask && own.length === 0)) { return; }
        const abort = new AbortController();
        (async () => {
            const ownName = useAddonStore.getState().addons.find(a => a.id === addon?.addonId)?.manifest.name ?? '';
            let asked: Awaited<ReturnType<typeof AddonService.subtitles>> = [];
            if (ask) {
                const target = addon
                    ? { type: addon.type, id: addon.videoId }
                    : localVideoId(imdbId ?? (await ContentDetector.classify(videoName, true)).imdbId, videoName);
                if (target && !abort.signal.aborted) {
                    // An addon play: the title's details (cached since its page), so addons that
                    // only know IMDb ids still answer for a tmdb:/kitsu: title (5.3).
                    const meta = addon && (await AddonService.meta(addon.type, addon.metaId, abort.signal).catch(() => null))?.meta;
                    const file = addon
                        ? { filename: addon.filename, videoSize: addon.videoSize, videoHash: addon.videoHash, meta: meta ?? undefined, video: meta?.videos.find(v => v.id === addon.videoId) }
                        : { filename: videoName, videoSize: await fileSize(videoPath) };
                    asked = await AddonService.subtitles(target.type, target.id, file, abort.signal);
                }
            }
            if (!abort.signal.aborted) {
                setEntries(subtitleEntries([...own.map(s => ({ ...s, addonName: ownName })), ...asked]));
            }
        })().catch(error => {
            if (!isAbortError(error)) { console.warn('[Addons] Subtitles failed:', error); }
        });
        return () => abort.abort();
    }, [videoPath, videoName, imdbId, addon]);

    return entries;
}

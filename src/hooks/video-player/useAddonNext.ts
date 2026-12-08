import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddonService, type Picked } from '@/services/addons/AddonService';
import { historyKey, nextVideo, playName } from '@/services/addons/play';
import { rankContext } from '@/services/addons/playRecord';
import type { AddonPlayContext, Meta, Video } from '@/services/addons/types';

export interface AddonNext {
    meta: Meta;
    video: Video;
    /** Up next's name and history key. */
    name: string;
    path: string;
    /** Its source, looked for once (Up next starts it, Play waits for it); null: let the user choose. */
    find(): Promise<Picked | null>;
}

/**
 * The next episode of an addon show (docs/addons.md 8.2): the title's order without Specials,
 * played with the same `bingeGroup`, else the same addon and quality. Null for films, the last
 * episode, or when no addon gives the show's details.
 */
export function useAddonNext(addon: AddonPlayContext | undefined): AddonNext | null {
    const [found, setFound] = useState<{ meta: Meta; video: Video; addonId: string } | null>(null);
    const abort = useRef(new AbortController());
    const pending = useRef<Promise<Picked | null> | null>(null);

    useEffect(() => {
        if (!addon || addon.videoId === addon.metaId) { return; }
        AddonService.meta(addon.type, addon.metaId, abort.current.signal).then(r => {
            const video = r && nextVideo(r.meta, addon.videoId);
            if (r && video) { setFound({ meta: r.meta, video, addonId: r.addonId }); }
        }, () => {});
    }, [addon]);
    useEffect(() => {
        const a = abort.current;
        return () => a.abort();
    }, []);

    const find = useCallback(() => {
        if (!found || !addon) { return Promise.resolve(null); }
        const last = { addonId: addon.addonId, bingeGroup: addon.bingeGroup, quality: addon.quality };
        // Nothing found, or the search failed: the next press searches again (a cached failure left Next dead).
        pending.current ??= AddonService.pick(found.meta, found.video, last, found.addonId, abort.current.signal, rankContext(found.meta))
            .then(p => { if (!p) { pending.current = null; } return p; }, () => { pending.current = null; return null; });
        return pending.current;
    }, [found, addon]);

    return useMemo(() => (!found || !addon ? null : {
        meta: found.meta,
        video: found.video,
        name: playName(found.meta, found.video),
        path: historyKey(addon.type, found.video.id),
        find,
    }), [found, addon, find]);
}

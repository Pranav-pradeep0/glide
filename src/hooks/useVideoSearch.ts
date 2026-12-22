import { useState, useEffect, useMemo, useCallback } from 'react';
import { useVideoIndexStore } from '@/store/videoIndexStore';
import { VideoFile } from '@/types';
import { foldName, typoMatches } from '@/utils/typoMatch';

// The names made ready for typo matching: once per index, on the first search that finds nothing.
let folded: { videos: VideoFile[]; names: string[] } | null = null;
function foldedNames(videos: VideoFile[]): string[] {
    if (folded?.videos !== videos) { folded = { videos, names: videos.map(v => foldName(v.name)) }; }
    return folded.names;
}

interface UseVideoSearchResult {
    query: string;
    setQuery: (query: string) => void;
    results: VideoFile[];
    isIndexReady: boolean;
    isIndexing: boolean;
    /** The typed query has not been searched yet (debounce still running). */
    isPending: boolean;
    /** Search this at once, without the typing pause. */
    searchNow: (query: string) => void;
    clearSearch: () => void;
    forceRefresh: () => Promise<void>;
}

/**
 * Hook for searching videos with debouncing.
 * Uses the video index store for instant in-memory search.
 *
 * Names with the words as typed come first and alone; only when there are none, names a typo away.
 *
 * @param debounceMs - Debounce delay in milliseconds (default: 300)
 * @param within - Search only these videos (keep the function stable)
 */
export function useVideoSearch(
    debounceMs = 300,
    { initialQuery = '', within }: { initialQuery?: string; within?: (video: VideoFile) => boolean } = {},
): UseVideoSearchResult {
    const [query, setQuery] = useState(initialQuery);
    const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);

    // One field per subscription: the whole store includes the video list, so subscribing
    // to all of it re-ran the search on every index change.
    const searchVideos = useVideoIndexStore(s => s.searchVideos);
    const indexedVideos = useVideoIndexStore(s => s.videos);
    const isIndexReady = useVideoIndexStore(s => s.isIndexReady);
    const isIndexing = useVideoIndexStore(s => s.isIndexing);
    const forceFullSync = useVideoIndexStore(s => s.forceFullSync);

    // Debounce the query
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedQuery(query);
        }, debounceMs);

        return () => clearTimeout(timer);
    }, [query, debounceMs]);

    // Search results (instant once index is ready)
    const results = useMemo(() => {
        if (!isIndexReady || !debouncedQuery.trim()) {
            return [];
        }
        const found = searchVideos(debouncedQuery);
        const exact = within ? found.filter(within) : found;
        if (exact.length > 0) { return exact; }
        const close = typoMatches(foldedNames(indexedVideos), debouncedQuery).map(i => indexedVideos[i]);
        return within ? close.filter(within) : close;
    }, [debouncedQuery, isIndexReady, searchVideos, indexedVideos, within]);

    const searchNow = useCallback((next: string) => {
        setQuery(next);
        setDebouncedQuery(next);
    }, []);
    const clearSearch = useCallback(() => searchNow(''), [searchNow]);

    const forceRefresh = useCallback(async () => {
        await forceFullSync();
    }, [forceFullSync]);

    return {
        query,
        setQuery,
        results,
        isIndexReady,
        isIndexing,
        isPending: query.trim() !== debouncedQuery.trim(),
        searchNow,
        clearSearch,
        forceRefresh,
    };
}

import { afterAll, describe, expect, it, jest } from '@jest/globals';

const mockStore = new Map<string, string>();
jest.mock('react-native-mmkv', () => ({
    createMMKV: () => ({
        set: (k: string, v: string) => mockStore.set(k, v),
        getString: (k: string) => mockStore.get(k),
        remove: (k: string) => mockStore.delete(k),
    }),
}));

import { prune, useVideoHistoryStore } from '../src/store/videoHistoryStore';
import { VideoHistoryEntry } from '../src/types';
import { isFinished } from '../src/utils/playbackResume';

// The whole history is rewritten on every save, so its size is the cost of saving a
// resume position. Nothing ever removed an entry before this.

function entry(i: number, bookmarks = 0): VideoHistoryEntry {
    return {
        videoPath: `/videos/${i}.mp4`,
        videoName: `${i}.mp4`,
        videoId: `${i}.mp4`,
        lastWatchedTime: i,
        lastPausedPosition: 0,
        duration: 100,
        viewCount: 1,
        bookmarks: Array.from({ length: bookmarks }, (_, b) => ({
            id: `${i}-${b}`,
            timestamp: b,
            createdAt: 0,
        })),
    };
}

function asMap(entries: VideoHistoryEntry[]) {
    return new Map(entries.map((e) => [e.videoPath, e]));
}

describe('video history prune', () => {
    it('leaves a history under the cap exactly as it is', () => {
        const all = Array.from({ length: 10 }, (_, i) => entry(i));
        expect(prune(asMap(all))).toHaveLength(10);
    });

    it('drops the oldest once over the cap', () => {
        const all = Array.from({ length: 600 }, (_, i) => entry(i));
        const kept = prune(asMap(all));

        expect(kept).toHaveLength(500);
        // lastWatchedTime is the index here, so the newest 500 are 100..599.
        expect(Math.min(...kept.map((e) => e.lastWatchedTime))).toBe(100);
    });

    it('copes with an old entry saved without a bookmarks array', () => {
        const all = Array.from({ length: 600 }, (_, i) => entry(i));
        delete (all[599] as Partial<VideoHistoryEntry>).bookmarks;
        expect(prune(asMap(all))).toHaveLength(500);
    });

    it('keeps a bookmarked video however old it is', () => {
        const all = Array.from({ length: 600 }, (_, i) => entry(i, i === 0 ? 1 : 0));
        const kept = prune(asMap(all));

        expect(kept).toHaveLength(500);
        expect(kept.some((e) => e.videoPath === '/videos/0.mp4')).toBe(true);
    });

    it('keeps every title saved for later, outside the cap', () => {
        const all = Array.from({ length: 600 }, (_, i) => ({ ...entry(i), saved: i < 50 }));
        const kept = prune(asMap(all));

        expect(kept).toHaveLength(550);
        expect(kept.filter((e) => e.saved)).toHaveLength(50);
        expect(Math.min(...kept.filter((e) => !e.saved).map((e) => e.lastWatchedTime))).toBe(100);
    });
});

describe('video history stop frame', () => {
    // Flush the debounced save, so its timer does not fire after the test environment is gone.
    afterAll(() => useVideoHistoryStore.getState().persistNow());

    it('sets the frame on the existing entry without touching when it was watched', () => {
        const store = useVideoHistoryStore.getState();
        store.incrementViewCount('/videos/a.mp4', 'a.mp4');
        const watched = store.getVideoHistory('/videos/a.mp4')!.lastWatchedTime;
        useVideoHistoryStore.getState().setStopFrame('/videos/a.mp4', 'a.mp4', 61500);
        const after = useVideoHistoryStore.getState().getVideoHistory('/videos/a.mp4')!;
        expect(after.stopFrameMs).toBe(61500);
        expect(after.lastWatchedTime).toBe(watched);
        useVideoHistoryStore.getState().setStopFrame('/videos/a.mp4', 'a.mp4', undefined);
        expect(useVideoHistoryStore.getState().getVideoHistory('/videos/a.mp4')!.stopFrameMs).toBeUndefined();
    });

    it('never creates an entry', () => {
        useVideoHistoryStore.getState().setStopFrame('/videos/none.mp4', 'none.mp4', 1000);
        expect(useVideoHistoryStore.getState().getVideoHistory('/videos/none.mp4')).toBeNull();
    });
});

describe('setWatchedPosition', () => {
    afterAll(() => useVideoHistoryStore.getState().persistNow());

    it('marks a video watched without moving it up Recents', () => {
        const old = { ...entry(7), stopFrameMs: 30_000 };
        useVideoHistoryStore.setState({ history: new Map([[old.videoPath, old]]) });
        useVideoHistoryStore.getState().setWatchedPosition(old.videoPath, old.videoName, 100, 100);

        const saved = useVideoHistoryStore.getState().getVideoHistory(old.videoPath)!;
        expect(saved.lastPausedPosition).toBe(100);
        expect(saved.lastWatchedTime).toBe(7);
        expect(saved.stopFrameMs).toBeUndefined();
        expect(isFinished(saved.lastPausedPosition, saved.duration)).toBe(true);
        expect(isFinished(98, 100)).toBe(false);
    });
});

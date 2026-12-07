import { describe, expect, it } from '@jest/globals';
import { short, tag } from '@/utils/trace';

describe('link tags in the logs', () => {
    it('match the player side (Trace.kt, TraceTagTest)', () => {
        expect(tag('https://free.flixnest.app/a/video.mkv?t=1')).toBe('xqdb');
        expect(tag('https://free.flixnest.app/b/video.mkv?t=1')).toBe('28xm');
        expect(tag('héllo')).toBe('8t3z');
    });

    it('tell apart links with the same host and name, without their tokens', () => {
        const a = short('https://free.flixnest.app/a/video.mkv?token=secret');
        expect(a).toMatch(/^free\.flixnest\.app\/video\.mkv#[0-9a-z]{4}$/);
        expect(a).not.toBe(short('https://free.flixnest.app/b/video.mkv?token=secret'));
    });
});

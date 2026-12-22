import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { withFacts } from '../../src/services/addons/rank';
import { describe as describeSource } from '../../src/services/addons/streams';
import { qualityOfSize } from '../../src/services/addons/mkv';

// A fake native checker: the test plays its events.
let mockSend: (r: Record<string, Record<string, Record<string, unknown>>>) => void = () => {};
const mockNative = { checkLinks: jest.fn(), cancelWaiting: jest.fn(), forgetLinks: jest.fn(), markFailed: jest.fn(), holdChecks: jest.fn(), releaseChecks: jest.fn(), linkResults: () => ({}) };
jest.mock('@/native/GlideNative', () => ({ linkNative: mockNative, onLinkChecks: (h: typeof mockSend) => { mockSend = h; return () => {}; } }));

type Bridge = typeof import('../../src/services/addons/linkCheck');
let bridge: Bridge;
beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    bridge = require('../../src/services/addons/linkCheck');
});

describe('quality from the picture size', () => {
    it.each([[1920, 800, '1080p'], [1280, 534, '720p'], [1482, 620, '720p'], [3840, 1608, '4K'], [720, 302, 'SD']])(
        '%i×%i is %s', (w, h, q) => expect(qualityOfSize(w, h)).toBe(q));
});

it('Dolby Vision with no HDR10 picture under it is tagged DV, not HDR, so a screen without Dolby Vision rules it out', () => {
    const s = withFacts(describeSource('a', 'A', { url: 'https://x/1', name: '4K', description: 'Film.2160p.HDR.mkv', subtitles: [] } as never), { quality: '4K', codec: 'HEVC', hdr: true, dvOnly: true });
    expect(s.tags).toContain('DV');
    expect(s.tags).not.toContain('HDR');
});

describe('the bridge to the native link checker', () => {
    it('hands links over in order and mirrors results: quality from the size, the same Map until the next event', () => {
        const heard = jest.fn();
        bridge.LinkChecks.subscribe(heard);
        bridge.checkLinks([{ url: 'https://x/1' }, { url: 'https://x/2', kind: 'hls' }], 'wifi');
        expect(mockNative.checkLinks).toHaveBeenCalledWith('wifi', [{ url: 'https://x/1' }, { url: 'https://x/2', kind: 'hls' }]);
        mockSend({ wifi: { 'https://x/1': { ok: true, startMs: 900, width: 1920, height: 800, ms: 3000 } } });
        const first = bridge.checkedLinks('wifi');
        expect(first.get('https://x/1')).toEqual({ ok: true, startMs: 900, quality: '1080p' });
        expect(bridge.checkedLinks('wifi')).toBe(first);
        expect(heard).toHaveBeenCalledTimes(1);
        mockSend({ wifi: { 'https://x/2': {} } });
        expect(bridge.checkedLinks('wifi')).not.toBe(first);
        expect(bridge.checkedLinks('wifi').get('https://x/2')).toEqual({});
        expect(bridge.checkedLinks('mobile').size).toBe(0);
    });

    it("a server past its limit: every link on it reads refused; a failed play and a forget show at once", () => {
        bridge.checkedLinks('home');
        mockSend({ home: { 'https://lim:8080/f/A': { ok: true, startMs: 900 } } });
        mockSend({ home: { 'https://lim:8080/f/B': { ok: false, refused: true, limited: 'lim' } } });
        expect(bridge.checkedLinks('home').get('https://lim:8080/f/A')).toMatchObject({ ok: false, refused: true });
        expect([bridge.isResting('https://lim:8080/f/new'), bridge.isResting('https://other/f')]).toEqual([true, false]);
        bridge.markFailed('https://f/1', 'home');
        expect(bridge.checkedLinks('home').get('https://f/1')).toMatchObject({ ok: false, refused: true });
        expect(mockNative.markFailed).toHaveBeenCalledWith('https://f/1', 'home', undefined);
        bridge.forgetLinks(['https://f/1']);
        expect(bridge.checkedLinks('home').has('https://f/1')).toBe(false);
        bridge.markNoSeek('https://n/1');
        expect(bridge.checkedLinks('home').get('https://n/1')).toEqual({ noIndex: true });
    });

    it('a hold is counted in native and released once', () => {
        const release = bridge.LinkChecks.hold();
        release(); release();
        expect(mockNative.holdChecks).toHaveBeenCalledTimes(1);
        expect(mockNative.releaseChecks).toHaveBeenCalledTimes(1);
    });
});

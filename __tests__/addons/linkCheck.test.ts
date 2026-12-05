import { describe, expect, it, jest } from '@jest/globals';
import { checkLink } from '../../src/services/addons/linkCheck';
import { qualityOfSize, readMkv } from '../../src/services/addons/mkv';

// A tiny Matroska file: header, then a Segment holding Tracks (and a Cluster after, like real files).
const size = (n: number) => (n < 0x7F ? [0x80 | n] : [0x40 | (n >> 8), n & 0xFF]);
const el = (id: number[], body: number[]) => [...id, ...size(body.length), ...body];
const str = (s: string) => [...s].map(c => c.charCodeAt(0));
const u16 = (n: number) => [n >> 8, n & 0xFF];
function mkv(o: { w: number; h: number; codec: string; transfer?: number; dv?: boolean; audio: string[] }) {
    const colour = o.transfer === undefined ? [] : el([0x55, 0xB0], el([0x55, 0xBA], [o.transfer]));
    const video = el([0xAE], [
        ...el([0x83], [1]), ...el([0x86], str(o.codec)),
        ...el([0xE0], [...el([0xB0], u16(o.w)), ...el([0xBA], u16(o.h)), ...colour]),
        ...(o.dv ? el([0x41, 0xE4], str('dvvC')) : []),
    ]);
    const audio = o.audio.flatMap(l => el([0xAE], [...el([0x83], [2]), ...el([0x86], str('A_EAC3')), ...el([0x22, 0xB5, 0x9C], str(l))]));
    const segment = [...el([0x15, 0x49, 0xA9, 0x66], []), ...el([0x16, 0x54, 0xAE, 0x6B], [...video, ...audio]), ...el([0x1F, 0x43, 0xB6, 0x75], [0, 0, 0])];
    return new Uint8Array([...el([0x1A, 0x45, 0xDF, 0xA3], []), ...el([0x18, 0x53, 0x80, 0x67], segment)]);
}

describe('readMkv: what the file really is, whatever its label says', () => {
    it('reads quality, codec and audio languages (a "Blu-ray HEVC" label on an H.264 web copy)', () => {
        expect(readMkv(mkv({ w: 1920, h: 800, codec: 'V_MPEG4/ISO/AVC', audio: ['hin', 'eng'] })))
            .toEqual({ quality: '1080p', codec: 'H.264', hdr: undefined, audio: ['hi', 'en'] });
    });
    it('HDR from the colour info or a Dolby Vision box; neither written is unknown', () => {
        expect(readMkv(mkv({ w: 3840, h: 1608, codec: 'V_MPEGH/ISO/HEVC', transfer: 16, audio: ['eng'] })).hdr).toBe(true);
        expect(readMkv(mkv({ w: 3840, h: 1608, codec: 'V_MPEGH/ISO/HEVC', dv: true, audio: ['eng'] })).hdr).toBe(true);
        expect(readMkv(mkv({ w: 1920, h: 1080, codec: 'V_MPEGH/ISO/HEVC', transfer: 1, audio: ['eng'] })).hdr).toBe(false);
    });
    it('a cut-off track list or not a Matroska file gives nothing', () => {
        const whole = mkv({ w: 1920, h: 800, codec: 'V_AV1', audio: ['eng'] });
        expect(readMkv(whole.subarray(0, 40))).toEqual({});
        expect(readMkv(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]))).toEqual({});
    });
    it.each([[1920, 800, '1080p'], [1280, 534, '720p'], [1482, 620, '720p'], [3840, 1608, '4K'], [720, 302, 'SD']])(
        '%i×%i is %s', (w, h, q) => expect(qualityOfSize(w, h)).toBe(q));
});

const answer = (status: number, headers: Record<string, string>, body = new Uint8Array(1)) =>
    jest.fn(async () => ({ status, headers: { get: (k: string) => headers[k.toLowerCase()] ?? null }, arrayBuffer: async () => body.buffer }));

describe('checkLink (§4): the first 64 KB say whether a link is alive, how big the file is and what it holds', () => {
    it('reads the real size from Content-Range and the real tracks from the file', async () => {
        const head = mkv({ w: 1920, h: 800, codec: 'V_MPEG4/ISO/AVC', audio: ['hin', 'eng'] });
        global.fetch = answer(206, { 'content-type': 'video/x-matroska', 'content-range': 'bytes 0-65535/4200000000' }, head) as never;
        expect(await checkLink('https://x/1')).toEqual({ ok: true, bytes: 4.2e9, quality: '1080p', codec: 'H.264', hdr: undefined, audio: ['hi', 'en'] });
    });
    it('a stream index (HLS) plays: its tiny size is not a placeholder clip', async () => {
        global.fetch = answer(200, { 'content-type': 'application/vnd.apple.mpegurl', 'content-length': '900' }, new TextEncoder().encode('#EXTM3U\n')) as never;
        expect(await checkLink('https://x/1')).toEqual({ ok: true });
        global.fetch = answer(200, { 'content-type': 'application/octet-stream', 'content-length': '900' }, new TextEncoder().encode('#EXTM3U\n')) as never;
        expect(await checkLink('https://x/1')).toEqual({ ok: true });
    });
    it('a web page, a short placeholder clip or an error is dead', async () => {
        global.fetch = answer(200, { 'content-type': 'text/html' }) as never;
        expect((await checkLink('https://x/1')).ok).toBe(false);
        global.fetch = answer(206, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-65535/900000' }) as never;
        expect((await checkLink('https://x/1')).ok).toBe(false);
        global.fetch = answer(404, {}) as never;
        expect((await checkLink('https://x/1')).ok).toBe(false);
        global.fetch = jest.fn(async () => { throw new Error('offline'); }) as never;
        expect(await checkLink('https://x/1')).toEqual({ ok: false });
    });
    it('a busy server says nothing: unknown, not dead', async () => {
        global.fetch = answer(429, { 'content-type': 'text/html' }) as never;
        expect(await checkLink('https://x/1')).toEqual({});
    });
    it('a server that ignores Range is not read: the whole film would download', async () => {
        const read = jest.fn();
        global.fetch = jest.fn(async () => ({ status: 200, headers: { get: (k: string) => ({ 'content-type': 'video/mp4', 'content-length': '4200000000' } as Record<string, string>)[k] ?? null }, arrayBuffer: read })) as never;
        expect(await checkLink('https://x/1')).toEqual({ ok: true, bytes: 4.2e9 });
        expect(read).not.toHaveBeenCalled();
    });
    it('no answer in time is unknown, not dead: debrid links can be slow to resolve', async () => {
        jest.useFakeTimers();
        global.fetch = jest.fn((_u: string, o: { signal: AbortSignal }) => new Promise((_r, reject) => {
            o.signal.addEventListener('abort', () => reject(new Error('aborted')));
        })) as never;
        const c = checkLink('https://x/1');
        jest.advanceTimersByTime(7000);
        expect(await c).toEqual({});
        jest.useRealTimers();
    });
});

import { describe, expect, it, jest } from '@jest/globals';
import { LinkChecks, checkLink, checkLinks, checkedLinks, forgetLinks, homeNetwork, markFailed } from '../../src/services/addons/linkCheck';
import { FAIL_MS, withFacts } from '../../src/services/addons/rank';
import { describe as describeSource } from '../../src/services/addons/streams';
import { qualityOfSize, readFacts, readMkv } from '../../src/services/addons/mkv';

// A tiny Matroska file: header, then a Segment holding Tracks (and a Cluster after, like real files).
const size = (n: number) => (n < 0x7F ? [0x80 | n] : [0x40 | (n >> 8), n & 0xFF]);
const el = (id: number[], body: number[]) => [...id, ...size(body.length), ...body];
const str = (s: string) => [...s].map(c => c.charCodeAt(0));
const u16 = (n: number) => [n >> 8, n & 0xFF];
const CUES = [0x1C, 0x53, 0xBB, 0x6B], SEEK_HEAD = [0x11, 0x4D, 0x9B, 0x74];
const seekHead = (...ids: number[][]) => el(SEEK_HEAD, ids.flatMap(id => el([0x4D, 0xBB], [...el([0x53, 0xAB], id), ...el([0x53, 0xAC], [0])])));
type Index = 'listed' | 'none' | 'cues first' | 'another list';
function mkv(o: { w: number; h: number; codec: string; transfer?: number; dv?: boolean; audio: string[]; ms?: number }, index: Index = 'listed') {
    const colour = o.transfer === undefined ? [] : el([0x55, 0xB0], el([0x55, 0xBA], [o.transfer]));
    const video = el([0xAE], [
        ...el([0x83], [1]), ...el([0x86], str(o.codec)),
        ...el([0xE0], [...el([0xB0], u16(o.w)), ...el([0xBA], u16(o.h)), ...colour]),
        ...(o.dv ? el([0x41, 0xE4], str('dvvC')) : []),
    ]);
    const audio = o.audio.flatMap(l => el([0xAE], [...el([0x83], [2]), ...el([0x86], str('A_EAC3')), ...el([0x22, 0xB5, 0x9C], str(l))]));
    const head = index === 'listed' ? seekHead(CUES) : index === 'another list' ? seekHead(SEEK_HEAD) : index === 'none' ? seekHead([0x16, 0x54, 0xAE, 0x6B]) : [];
    const cues = index === 'cues first' ? el(CUES, []) : [];
    const dur = new Uint8Array(8);
    new DataView(dur.buffer).setFloat64(0, o.ms ?? 0);
    const info = o.ms ? el([0x44, 0x89], [...dur]) : [];
    const segment = [...head, ...el([0x15, 0x49, 0xA9, 0x66], info), ...el([0x16, 0x54, 0xAE, 0x6B], [...video, ...audio]), ...cues, ...el([0x1F, 0x43, 0xB6, 0x75], [0, 0, 0])];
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
    it("the film's length from Segment Info (a 95:47 TV edit)", () => {
        expect(readMkv(mkv({ w: 1920, h: 800, codec: 'V_MPEG4/ISO/AVC', audio: ['hin'], ms: 5747000 })).minutes).toBeCloseTo(95.78, 1);
    });
    it('a cut-off track list or not a Matroska file gives nothing', () => {
        const whole = mkv({ w: 1920, h: 800, codec: 'V_AV1', audio: ['eng'] });
        expect(readMkv(whole.subarray(0, 40))).toEqual({});
        expect(readMkv(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]))).toEqual({});
    });
    it("a file whose index the player can't find can't seek; one that doesn't say is unknown", () => {
        const o = { w: 1920, h: 800, codec: 'V_AV1', audio: ['eng'] };
        expect(readMkv(mkv(o, 'none')).noIndex).toBe(true);
        expect(readMkv(mkv(o, 'listed')).noIndex).toBeUndefined();
        expect(readMkv(mkv(o, 'cues first')).noIndex).toBeUndefined();
        expect(readMkv(mkv(o, 'another list')).noIndex).toBeUndefined();
        expect(readMkv(mkv(o, 'none')).quality).toBe('1080p');
    });
    it.each([[1920, 800, '1080p'], [1280, 534, '720p'], [1482, 620, '720p'], [3840, 1608, '4K'], [720, 302, 'SD']])(
        '%i×%i is %s', (w, h, q) => expect(qualityOfSize(w, h)).toBe(q));
});

type Reply = { status: number; headers?: Record<string, string>; body?: Uint8Array | string };
const M3U = { 'content-type': 'application/vnd.apple.mpegurl' };
const lines = (...l: string[]) => l.join('\n') + '\n';

/** A fake network: each link answers with its reply, or a list of replies in turn. Returns what was asked. */
function serve(routes: Record<string, Reply | Reply[]>) {
    const asked: string[] = [];
    global.fetch = jest.fn(async (url: string) => {
        asked.push(url);
        const r = routes[url];
        const reply = Array.isArray(r) ? r.shift() : r;
        if (!reply) { throw new Error('offline'); }
        const body = typeof reply.body === 'string' ? new TextEncoder().encode(reply.body) : reply.body ?? new Uint8Array(1);
        return { status: reply.status, url, headers: { get: (k: string) => reply.headers?.[k.toLowerCase()] ?? null }, arrayBuffer: async () => body.buffer, text: async () => new TextDecoder().decode(body) };
    }) as never;
    return asked;
}

describe('checkLink (§4): tried the way the player plays it', () => {
    it('a file: its real size, its real tracks, and how soon its video came', async () => {
        const head = mkv({ w: 1920, h: 800, codec: 'V_MPEG4/ISO/AVC', audio: ['hin', 'eng'] });
        serve({ 'https://x/1': { status: 206, headers: { 'content-type': 'video/x-matroska', 'content-range': 'bytes 0-65535/4200000000' }, body: head } });
        expect(await checkLink('https://x/1'))
            .toEqual({ ok: true, startMs: expect.any(Number), media: 'https://x/1', bytes: 4.2e9, quality: '1080p', codec: 'H.264', hdr: undefined, audio: ['hi', 'en'] });
    });

    it('a stream: playlists followed to the first piece of video; the sharpest stream gives quality and codec', async () => {
        const asked = serve({
            'https://s/master.m3u8': { status: 200, headers: M3U, body: lines('#EXTM3U',
                '#EXT-X-STREAM-INF:BANDWIDTH=600000,CODECS="avc1.42c015",RESOLUTION=640x268', 'low/index.m3u8',
                '#EXT-X-STREAM-INF:BANDWIDTH=4500000,AVERAGE-BANDWIDTH=9000000,CODECS="avc1.640028",RESOLUTION=1920x802', '/hls/high/index.m3u8') },
            'https://s/hls/high/index.m3u8': { status: 200, headers: M3U, body: lines('#EXTM3U', '#EXTINF:5,', 'page-0.html?t=1') },
            // Pieces dressed as web pages are common: the playlist is what says they are video.
            'https://s/hls/high/page-0.html?t=1': { status: 200, headers: { 'content-type': 'text/html' }, body: new Uint8Array([0x47, 0x40]) },
        });
        expect(await checkLink('https://s/master.m3u8')).toEqual({ ok: true, startMs: expect.any(Number), media: 'https://s/hls/high/page-0.html?t=1', quality: '1080p', codec: 'H.264', bitrate: 4500000, stream: 'hls' });
        expect(asked).toEqual(['https://s/master.m3u8', 'https://s/hls/high/index.m3u8', 'https://s/hls/high/page-0.html?t=1']);
    });

    it("a stream's first piece answering with an error page (an expired token) does not play", async () => {
        serve({
            'https://s/p': { status: 200, headers: M3U, body: lines('#EXTM3U', '#EXTINF:5,', 'seg1.ts') },
            'https://s/seg1.ts': { status: 200, headers: { 'content-type': 'text/html' }, body: new Uint8Array(str('<html><body>Link expired</body></html>')) },
        });
        expect(await checkLink('https://s/p')).toEqual({ ok: false });
    });

    it('a server that ignores Range: no index, except on this device or the home network (the player reads on there)', async () => {
        const whole = { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': '900000000' }, body: new Uint8Array(0) };
        serve({ 'https://cdn.example/f.mp4': whole, 'http://192.168.1.5:8080/f.mp4': whole });
        expect((await checkLink('https://cdn.example/f.mp4')).noIndex).toBe(true);
        expect((await checkLink('http://192.168.1.5:8080/f.mp4')).noIndex).toBe(false);
        expect(['http://127.0.0.1:11470/x', 'http://nas.local/x', 'http://[fd00::1]/x', 'http://172.20.0.2/x', 'http://nas/x'].every(homeNetwork)).toBe(true);
        expect(['https://172.32.0.1/x', 'https://pixeldrain.dev/x', 'https://10x.example/x'].some(homeNetwork)).toBe(false);
    });

    it('Dolby Vision with no HDR10 picture under it is tagged DV, not HDR, so a screen without Dolby Vision rules it out', () => {
        const dv5 = readMkv(mkv({ w: 3840, h: 1608, codec: 'V_MPEGH/ISO/HEVC', dv: true, audio: ['eng'] }));
        expect(dv5.dvOnly).toBe(true);
        const s = withFacts(describeSource('a', 'A', { url: 'https://x/1', name: '4K', description: 'Film.2160p.HDR.mkv', subtitles: [] } as never), dv5);
        expect(s.tags).toContain('DV');
        expect(s.tags).not.toContain('HDR');
        expect(readMkv(mkv({ w: 3840, h: 1608, codec: 'V_MPEGH/ISO/HEVC', dv: true, transfer: 16, audio: ['eng'] })).dvOnly).toBeUndefined();
    });

    it('a stream whose video pieces are refused (403, asked twice) does not play', async () => {
        const playlist = { status: 200, headers: M3U, body: lines('#EXTM3U', '#EXTINF:5,', 'seg1.ts') };
        serve({ 'https://s/m.m3u8': [playlist, { ...playlist }], 'https://s/seg1.ts': [{ status: 403 }, { status: 403 }] });
        expect((await checkLink('https://s/m.m3u8')).ok).toBe(false);
    }, 10_000);

    it('a refusal is asked once more: a server turning away a crowd is not a dead link', async () => {
        serve({ 'https://x/1': [{ status: 429 }, { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-65535/4200000000' } }] });
        expect((await checkLink('https://x/1')).ok).toBe(true);
        // Refused twice: dead for now (tested again after FAIL_MS), not unknown (2026-12-08).
        serve({ 'https://x/2': [{ status: 503 }, { status: 503 }] });
        expect(await checkLink('https://x/2')).toEqual({ ok: false, refused: true });
    }, 10_000);

    it('a web page, a short placeholder clip or a missing file is dead', async () => {
        serve({ 'https://x/1': { status: 200, headers: { 'content-type': 'text/html' } } });
        expect((await checkLink('https://x/1')).ok).toBe(false);
        serve({ 'https://x/1': { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-65535/900000' } } });
        expect((await checkLink('https://x/1')).ok).toBe(false);
        serve({ 'https://cdn.example/1': { status: 404 } });
        expect((await checkLink('https://cdn.example/1')).ok).toBe(false);
    });

    it('a server that ignores Range is not read, and counts as a file without an index (it cannot skip)', async () => {
        const read = jest.fn();
        global.fetch = jest.fn(async () => ({
            status: 200, url: 'https://cdn.example/1', arrayBuffer: read,
            headers: { get: (k: string) => ({ 'content-type': 'video/mp4', 'content-length': '4200000000' } as Record<string, string>)[k] ?? null },
        })) as never;
        expect(await checkLink('https://cdn.example/1')).toEqual({ ok: true, startMs: expect.any(Number), media: 'https://cdn.example/1', bytes: 4.2e9, noIndex: true });
        expect(read).not.toHaveBeenCalled();
    });

    it('no video within 15 s (when the player gives up) is unknown, not dead', async () => {
        jest.useFakeTimers();
        global.fetch = jest.fn((_u: string, o: { signal: AbortSignal }) => new Promise((_r, reject) => {
            o.signal.addEventListener('abort', () => reject(new Error('aborted')));
        })) as never;
        const c = checkLink('https://x/1');
        jest.advanceTimersByTime(16_000);
        expect(await c).toEqual({});
        jest.useRealTimers();
    });
});

describe('refusals (2026-12-08): dead for now, not for good', () => {
    it("a server's own limit (PixelDrain's codes) names its host at once, without asking again", async () => {
        const asked = serve({ 'https://pd/f/X': { status: 403, headers: { 'content-type': 'application/json' }, body: '{"success":false,"value":"max_concurrent_downloads"}' } });
        expect(await checkLink('https://pd/f/X')).toEqual({ ok: false, refused: true, limited: 'pd' });
        expect(asked.length).toBe(1);
    });

    it('a 502 twice is refused (tested again later), not unknown', async () => {
        jest.useFakeTimers();
        serve({ 'https://x/1': [{ status: 502 }, { status: 502 }] });
        const c = checkLink('https://x/1');
        await jest.advanceTimersByTimeAsync(2500);
        expect(await c).toEqual({ ok: false, refused: true });
        jest.useRealTimers();
    });
});

describe('readFacts on MP4 (index first): the video track as it is', () => {
    const box = (type: string, body: number[]) => { const n = body.length + 8; return [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255, ...str(type), ...body]; };
    const zeros = (n: number) => new Array(n).fill(0);
    /** `samples`: bytes of sample tables in the video track (a film's run to megabytes). */
    function mp4(w: number, h: number, codec: string, audioLang?: string, samples = 0, mvhd: number[] = []) {
        const tkhd = box('tkhd', [...zeros(76), w >> 8, w & 255, 0, 0, h >> 8, h & 255, 0, 0]);
        const vtrak = box('trak', [...tkhd, ...box('mdia', [...box('hdlr', [...zeros(8), ...str('vide'), ...zeros(12)]),
            ...box('minf', box('stbl', [...box('stsd', [...zeros(8), ...box(codec, zeros(8))]), ...(samples ? box('stsz', zeros(samples)) : [])]))])]);
        const packed = audioLang ? [...audioLang].reduce((a, c) => (a << 5) | (c.charCodeAt(0) - 0x60), 0) : 0;
        const atrak = audioLang ? box('trak', box('mdia', [...box('mdhd', [...zeros(20), packed >> 8, packed & 255, 0, 0]), ...box('hdlr', [...zeros(8), ...str('soun'), ...zeros(12)])])) : [];
        return new Uint8Array([...box('ftyp', str('isomavc1')), ...box('moov', [...mvhd, ...vtrak, ...atrak])]);
    }
    it('a "1080p" MovieBox file that is 1280×720 reads as 720p; codec and audio language from the tracks', () => {
        expect(readFacts(mp4(1280, 720, 'avc1', 'eng'))).toEqual({ quality: '720p', codec: 'H.264', audio: ['en'] });
        expect(readFacts(mp4(3840, 1600, 'hvc1'))).toEqual({ quality: '4K', codec: 'HEVC' });
    });
    it("the film's length from the movie header (95:47 at 1000 a second)", () => {
        const be = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
        const mvhd = box('mvhd', [...zeros(12), ...be(1000), ...be(5747000), ...zeros(80)]);
        expect(readFacts(mp4(1280, 720, 'avc1', 'eng', 0, mvhd)).minutes).toBeCloseTo(95.78, 1);
    });
    it("a film's audio tracks, megabytes past the first read, are read at their own place", async () => {
        const file = mp4(1920, 800, 'avc1', 'hin', 200_000);
        const asked: string[] = [];
        global.fetch = jest.fn(async (url: string, o: { headers: Record<string, string> }) => {
            asked.push(o.headers.Range);
            const [from, to] = o.headers.Range.slice(6).split('-').map(Number);
            const body = file.slice(from, to + 1);
            return { status: 206, url, arrayBuffer: async () => body.buffer,
                headers: { get: (k: string) => ({ 'content-type': 'video/mp4', 'content-range': `bytes ${from}-${to}/3000000000` } as Record<string, string>)[k.toLowerCase()] ?? null } };
        }) as never;
        expect(await checkLink('https://x/1')).toMatchObject({ ok: true, quality: '1080p', codec: 'H.264', audio: ['hi'] });
        expect(asked).toHaveLength(2);
    });
    it('index at the end (mdat first): nothing to read', () => {
        expect(readFacts(new Uint8Array([0, 0, 0, 16, ...str('mdat'), ...zeros(8)]))).toEqual({});
    });
});

describe('Refresh', () => {
    it("forgets a title's results so its links are tried again", async () => {
        const asked = serve({ 'https://r/1': [{ status: 404 }, { status: 404 }] });
        const settled = () => new Promise<void>(done => { const off = LinkChecks.subscribe(() => { off(); done(); }); });
        let once = settled();
        checkLinks([{ url: 'https://r/1' }], 'wifi');
        await once;
        expect(checkedLinks('wifi').get('https://r/1')?.ok).toBe(false);
        forgetLinks(['https://r/1']);
        expect(checkedLinks('wifi').has('https://r/1')).toBe(false);
        once = settled();
        checkLinks([{ url: 'https://r/1' }], 'wifi');
        await once;
        expect(asked.length).toBe(2);
    });
});

describe('a failed play (owner, 2026-12-08): skipped for 2 minutes, then tested again', () => {
    it('reads dead at once on this connection, and is forgotten (so tested again) after FAIL_MS', () => {
        const now = Date.now();
        markFailed('https://f/1', 'cell');
        expect(checkedLinks('cell', now + 1000).get('https://f/1')).toMatchObject({ ok: false, refused: true });
        expect(checkedLinks('cell', now + FAIL_MS + 1000).has('https://f/1')).toBe(false);
    });

    it("a server past its limit: every link on it that was tested reads dead until its wait ends", async () => {
        const file = { status: 206, headers: { 'content-type': 'video/x-matroska', 'content-range': 'bytes 0-65535/3000000000' } };
        serve({ 'https://lim/f/A': file });
        await new Promise<void>(done => {
            const off = LinkChecks.subscribe(() => { off(); done(); });
            checkLinks([{ url: 'https://lim/f/A' }], 'home');
        });
        expect(checkedLinks('home').get('https://lim/f/A')?.ok).toBe(true);
        const now = Date.now();
        jest.useFakeTimers({ doNotFake: ['Date'] });
        markFailed('https://lim/f/B', 'home', 'lim');
        jest.advanceTimersByTime(2000); // the throttled notification fires under the fake clock too
        jest.clearAllTimers();
        jest.useRealTimers();
        expect(checkedLinks('home', now + 1000).get('https://lim/f/A')).toMatchObject({ ok: false, refused: true });
        expect(checkedLinks('home', now + FAIL_MS + 1000).get('https://lim/f/A')?.ok).toBe(true);
    });

    it('an old result stays shown, marked stale, and is tested again', async () => {
        const file = { status: 206, headers: { 'content-type': 'video/x-matroska', 'content-range': 'bytes 0-65535/3000000000' } };
        serve({ 'https://old/1': file });
        const once = () => new Promise<void>(done => {
            const off = LinkChecks.subscribe(() => { off(); done(); });
            checkLinks([{ url: 'https://old/1' }], 'stale');
        });
        await once();
        const now = Date.now();
        expect(checkedLinks('stale', now + 11 * 60_000).get('https://old/1')).toMatchObject({ ok: true, stale: true });
        expect(checkedLinks('stale', now + 61 * 60_000).has('https://old/1')).toBe(false);
    });
});

describe('a video playing holds the tests', () => {
    it('stops the running test, keeps no result from it, and runs it again once released', async () => {
        const asked: string[] = [];
        global.fetch = jest.fn((url: string, init: { signal: AbortSignal }) => {
            asked.push(url);
            // First ask hangs until aborted; the second answers (dead).
            if (asked.length === 1) { return new Promise((_, no) => init.signal.addEventListener('abort', () => no(new Error('aborted')))); }
            return Promise.resolve({ status: 404, url, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) });
        }) as never;
        checkLinks([{ url: 'https://h/1' }], 'held');
        const release = LinkChecks.hold();
        await new Promise(r => setTimeout(r, 0));
        expect(checkedLinks('held').has('https://h/1')).toBe(false);
        expect(asked).toHaveLength(1);
        const done = new Promise<void>(ok => { const off = LinkChecks.subscribe(() => { off(); ok(); }); });
        release();
        await done;
        expect(asked).toHaveLength(2);
        expect(checkedLinks('held').get('https://h/1')?.ok).toBe(false);
    });
});

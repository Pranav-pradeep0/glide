import { describe, expect, it } from '@jest/globals';
import { parseStreams } from '../../src/services/addons/parse';
import { buildSources, lastUsedIndex } from '../../src/services/addons/streams';

const streams = (list: object[]) => parseStreams({ streams: list });

describe('sources list (5.5)', () => {
    const a = streams([
        { name: 'A\n4k', title: 'Film.2160p.HDR.DV.x265\n💾 7.1 GB Atmos', url: 'https://a/1', behaviorHints: { bingeGroup: 'a|4k' } },
        { name: 'A 1080p', description: 'x264 5.1', url: 'https://a/2', behaviorHints: { filename: 'Film.1080p.mkv', videoSize: 2147483648 } },
        { name: 'A', url: 'rtmp://a/3' },
        { name: 'A', infoHash: 'abc' },
        { name: 'A', nzbUrl: 'https://a/nzb' },
        { name: 'A', ytId: 'x' },
        { name: 'A', rarUrls: [{ url: 'https://a/r' }] },
        { name: 'Ext', externalUrl: 'https://watch.example/x' },
        { name: 'Ext', externalUrl: 'javascript:alert(1)' }, // eslint-disable-line no-script-url
    ]);
    const b = streams([
        { name: 'B', url: 'https://a/1' }, // duplicate of A's first
        { name: 'B', url: 'http://lan.example/film.mkv' },
    ]);

    it('reads each stream once: the same results give the same Source objects', () => {
        const r = [{ addonId: 'a', addonName: 'A', streams: a }];
        expect(buildSources(r).play[0]).toBe(buildSources(r).play[0]);
    });

    it('keeps web links only, drops the rest silently, dedupes, keeps user and addon order', () => {
        const { play, external } = buildSources([{ addonId: 'a', addonName: 'A', streams: a }, { addonId: 'b', addonName: 'B', streams: b }]);
        expect(play.map(s => s.stream.url)).toEqual(['https://a/1', 'https://a/2', 'http://lan.example/film.mkv']);
        expect(play.map(s => s.addonId)).toEqual(['a', 'a', 'b']);
        expect(external.map(s => s.stream.externalUrl)).toEqual(['https://watch.example/x']);
    });

    it('labels: quality, lines, size, tags (a "7.1 GB" size is not 7.1 audio)', () => {
        const [first, second, third] = buildSources([{ addonId: 'a', addonName: 'A', streams: a }, { addonId: 'b', addonName: 'B', streams: b }]).play;
        expect(first).toMatchObject({ quality: '4K', size: '7.1 GB', lines: ['Film.2160p.HDR.DV.x265', 'Atmos'] });
        expect(first.tags).toEqual(['HEVC', 'DV', 'HDR', 'Atmos']);
        expect(second).toMatchObject({ quality: '1080p', size: '2 GB', lines: ['x264 5.1', 'Film.1080p.mkv'], tags: ['H.264', '5.1'] });
        expect(third).toMatchObject({ quality: 'Source', lines: [], size: undefined, tags: [] });
    });

    it('"Last used": same addon + bingeGroup, else same addon + quality', () => {
        const { play } = buildSources([{ addonId: 'a', addonName: 'A', streams: a }, { addonId: 'b', addonName: 'B', streams: b }]);
        expect(lastUsedIndex(play, { addonId: 'a', bingeGroup: 'a|4k' })).toBe(0);
        expect(lastUsedIndex(play, { addonId: 'a', bingeGroup: 'gone', quality: '1080p' })).toBe(1);
        expect(lastUsedIndex(play, { addonId: 'b', quality: '4K' })).toBe(-1);
        expect(lastUsedIndex(play, undefined)).toBe(-1);
        // The same link wins over an earlier mirror in the same group.
        expect(lastUsedIndex(play, { addonId: 'a', bingeGroup: 'a|4k', url: play[1].stream.url })).toBe(1);
    });
});

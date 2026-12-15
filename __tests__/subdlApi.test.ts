import { describe, expect, it, jest, beforeEach } from '@jest/globals';
import { NativeModules } from 'react-native';
import * as RNFS from '@dr.pogodin/react-native-fs';
import { downloadSubtitle, searchAllSubtitles, subtitleDownloadUrl } from '../src/utils/subdlApi';
import * as network from '../src/utils/network';

jest.mock('@dr.pogodin/react-native-fs', () => ({
    CachesDirectoryPath: '/mock/cache/dir',
    downloadFile: jest.fn(),
    stopDownload: jest.fn(),
    exists: jest.fn(),
    mkdir: jest.fn(),
    readDir: jest.fn(),
    readFile: jest.fn(),
    unlink: jest.fn(),
}));

jest.mock('../src/utils/constants', () => ({
    ...(jest.requireActual('../src/utils/constants') as object),
    AI_PROXY_URL: 'https://proxy.test',
}));

jest.mock('react-native-reanimated', () => ({ __esModule: true, default: { Text: 'Text' } }));

jest.mock('../src/utils/network', () => {
    return {
        createCoalescedRequest: jest.fn((map: any, key: any, factory: any, signal: any) => factory(signal)),
        fetchWithTimeout: jest.fn(),
        isAbortError: jest.fn(),
        isTimeoutError: jest.fn(),
    };
});

describe('subdlApi', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('returns empty array on empty response', async () => {
        (network.fetchWithTimeout as jest.Mock<any>).mockResolvedValueOnce({
            ok: true,
            json: async () => ({}),
        } as any);

        const result = await searchAllSubtitles('Test.Movie.mkv');
        expect(result.subtitles).toEqual([]);
    });

    it('parses and maps response correctly', async () => {
        (network.fetchWithTimeout as jest.Mock<any>).mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                subtitles: [
                    {
                        sd_id: 'sub1',
                        name: 'Test Sub',
                        lang: 'en',
                        release_name: 'Test.Release',
                        url: 'http://dl.com/sub.zip',
                        author: 'Tester',
                        rating: 5,
                        hi: false,
                        comment: 'Good sub'
                    }
                ]
            }),
        } as any);

        const result = await searchAllSubtitles('Test.Movie.mkv');
        expect(result.subtitles).toHaveLength(1);
        expect(result.subtitles[0]).toMatchObject({
            id: 'sub1',
            name: 'Test Sub',
            language: 'en',
            release: 'Test.Release',
            downloadUrl: 'http://dl.com/sub.zip',
            author: 'Tester',
            rating: 5,
            hearingImpaired: false,
        });
    });

    it('calculates SDH score properly', async () => {
        (network.fetchWithTimeout as jest.Mock<any>).mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                subtitles: [
                    {
                        sd_id: 'sub1',
                        release_name: 'Movie.SDH.1080p',
                        comment: 'includes sounds for deaf',
                        hi: true
                    },
                    {
                        sd_id: 'sub2',
                        release_name: 'Movie.1080p',
                        comment: 'normal sub',
                        hi: false
                    }
                ]
            }),
        } as any);

        const result = await searchAllSubtitles('Test.Movie.mkv', 'en', undefined, true);
        expect(result.subtitles).toHaveLength(2);
        
        // SDH subtitle should be sorted first when prioritizeSDH is true
        expect(result.subtitles[0].id).toBe('sub1');
        expect(result.subtitles[0].sdhScore).toBeGreaterThan(10);
        
        expect(result.subtitles[1].id).toBe('sub2');
        expect(result.subtitles[1].sdhScore).toBe(0);
    });

    it('matches SDH keywords as whole words only', async () => {
        (network.fetchWithTimeout as jest.Mock<any>).mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                subtitles: [
                    { sd_id: 'a', release_name: 'Chicago.White.This.Accountant.1080p', comment: 'Synced by Chris' },
                    { sd_id: 'b', release_name: 'Movie.HI.1080p', comment: 'closed caption' },
                ],
            }),
        } as any);

        const result = await searchAllSubtitles('Test.Movie.mkv', 'en', undefined, true);
        const byId = Object.fromEntries(result.subtitles.map(s => [s.id, s.sdhScore]));
        expect(byId.a).toBe(0);
        expect(byId.b).toBe(15);
    });

    it('keeps manual season, episode and year when retrying without the year', async () => {
        const fetchMock = network.fetchWithTimeout as jest.Mock<any>;
        fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) } as any);

        await searchAllSubtitles('Some.Show.mkv', 'en', undefined, false, undefined, 2, 5, 2019);

        expect(fetchMock).toHaveBeenCalledTimes(2);
        const retry = new URLSearchParams(String(fetchMock.mock.calls[1][0]).split('?')[1]);
        expect(retry.get('type')).toBe('tv');
        expect(retry.get('season_number')).toBe('2');
        expect(retry.get('episode_number')).toBe('5');
        expect(retry.get('comment')).toBe('1');
        expect(retry.get('year')).toBeNull();
    });

    it('rejects on a network failure instead of reporting no results', async () => {
        (network.fetchWithTimeout as jest.Mock<any>).mockRejectedValueOnce(new Error('Network failure'));
        await expect(searchAllSubtitles('Test.Movie.mkv')).rejects.toThrow('Network failure');
    });

    it('downloads an .ass subtitle as cues instead of rejecting it', async () => {
        (RNFS.downloadFile as jest.Mock<any>).mockReturnValueOnce({
            jobId: 1,
            promise: Promise.resolve({ statusCode: 200, bytesWritten: 10 }),
        });
        (RNFS.exists as jest.Mock<any>).mockResolvedValue(false);
        NativeModules.SubtitleSyncModule = {
            readSubtitleFromZip: jest.fn(async () => '[Script Info]\r\n[Events]\r\nDialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,Hello\r\n'),
        };
        const cues = await downloadSubtitle('/subtitle/1.zip');
        expect(cues).toHaveLength(1);
        expect(cues?.[0]).toMatchObject({ startTime: 1, endTime: 2.5, text: 'Hello' });
    });

    it('fetches only https download URLs', () => {
        const proxied = 'https://proxy.test/v1/subdl/download?path=%2Fsubtitle%2F1.zip';
        expect(subtitleDownloadUrl('/subtitle/1.zip')).toBe(proxied);
        expect(subtitleDownloadUrl('https://dl.subdl.com/subtitle/1.zip')).toBe(proxied);
        expect(subtitleDownloadUrl('https://example.com/a.zip')).toBe('https://example.com/a.zip');
        expect(subtitleDownloadUrl('http://dl.subdl.com/a.zip')).toBeNull();
        expect(subtitleDownloadUrl('file:///data/a.zip')).toBeNull();
    });

    it('stops a download that grows past the cap', async () => {
        (RNFS.downloadFile as jest.Mock<any>).mockImplementationOnce((options: any) => ({
            jobId: 7,
            promise: (async () => {
                await Promise.resolve(); // progress arrives as a later event, as from native
                options.progress({ contentLength: -1, bytesWritten: 11 * 1024 * 1024 });
                throw new Error('Download has been aborted');
            })(),
        }));
        (RNFS.exists as jest.Mock<any>).mockResolvedValue(false);
        expect(await downloadSubtitle('/subtitle/2.zip')).toBeNull();
        expect(RNFS.stopDownload).toHaveBeenCalledWith(7);
    });
});

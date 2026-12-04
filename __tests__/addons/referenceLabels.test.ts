// Labels we can't fetch live (debrid addons need an account), built from the addons' own label
// code, and release names from PTT's test suite. Sources and licences: the fixtures' `_source`.
import { describe, expect, it } from '@jest/globals';
import { parseStreams } from '../../src/services/addons/parse';
import { describe as describeSource, SOURCE_TYPES } from '../../src/services/addons/streams';
import debrid from './fixtures/streams.reference-labels.json';
import ptt from './fixtures/ptt.release-names.json';

type Want = { quality?: string; ready?: boolean | null; kind?: string | null; cam?: boolean; languages?: string[]; multi?: boolean; bytes?: number; group?: string | null };

describe('debrid addon labels (Torrentio, Comet, MediaFusion, Jackettio, AIOStreams)', () => {
    const rows = debrid.labels.map(({ from, stream, want }) => {
        const src = describeSource('a', 'A', parseStreams({ streams: [stream] })[0]);
        return { from: `${from}: ${stream.name.replace(/\n/g, ' ')}`, src, want: want as Want };
    });

    it('reads what each label says', () => {
        const wrong = rows.flatMap(({ from, src, want }) => {
            const got: Want = {
                quality: src.quality,
                ready: src.ready ?? null,
                kind: src.tags.find(t => SOURCE_TYPES.includes(t)) ?? null,
                cam: src.tags.includes('CAM'),
                languages: src.languages,
                multi: src.multi,
                group: src.releaseGroup ?? null,
            };
            const off = (Object.keys(want) as (keyof Want)[])
                .filter(k => k === 'bytes' ? Math.abs((src.bytes ?? 0) / want.bytes! - 1) > 0.001 : JSON.stringify(got[k]) !== JSON.stringify(want[k]))
                .map(k => `${k}: ${JSON.stringify(k === 'bytes' ? src.bytes : got[k])}`);
            return off.length ? [`${from} -> ${off.join(', ')}`] : [];
        });
        expect(wrong).toEqual([]);
    });
});

describe('PTT release names', () => {
    const RES: Record<string, string> = { '2160p': '4K', '1440p': '1440p', '1080p': '1080p', '1080i': '1080p', '720p': '720p', '720i': '720p', '576p': 'SD', '480p': 'SD' };
    const KIND: Record<string, string> = {
        'BluRay': 'Blu-ray', 'BDRip': 'Blu-ray', 'BRRip': 'Blu-ray', 'BluRay REMUX': 'Remux', 'REMUX': 'Remux',
        'WEB-DL': 'WEB-DL', 'WEB': 'WEB-DL', 'WEBMux': 'WEB-DL', 'WEBRip': 'WEBRip',
        'HDTV': 'HDTV', 'HDTVRip': 'HDTV', 'PDTV': 'HDTV', 'SATRip': 'HDTV',
    };
    const CAM = ['CAM', 'TeleSync', 'TeleCine', 'SCR'];
    const rows = (ptt.cases as [string, { resolution?: string; quality?: string; group?: string | null; languages?: string[] }][])
        .map(([name, want]) => ({ name, want, src: describeSource('a', 'A', { kind: 'url', url: 'https://x', name: '', description: name, subtitles: [] }) }));

    it('reads the resolution', () => {
        const wrong = rows.filter(r => RES[r.want.resolution ?? ''] && r.src.quality !== RES[r.want.resolution!]);
        expect(wrong.map(r => `${r.name} -> ${r.src.quality}`)).toEqual([
            // PTT guesses typos ("7200p" = 720p); Glide leaves them unknown.
            'IT Chapter Two.2019.7200p.AMZN WEB-DL.H264.[Eng Hin Tam Tel]DDP 5.1.MSubs.D0T.Telly -> Source',
            'Dumbo (1941) BRRip XvidHD 10800p-NPW -> Source',
            // Names two resolutions; Glide takes the higher.
            'Life After People (2008) [1080P.BLURAY] [720p] [BluRay] [YTS.MX] -> 1080p',
        ]);
    });

    it('reads the source type, and cam only for cam copies', () => {
        const wrong = rows.filter(r => r.want.quality).filter(({ want, src }) => {
            const kind = src.tags.find(t => SOURCE_TYPES.includes(t));
            return CAM.includes(want.quality!) !== src.tags.includes('CAM') || (KIND[want.quality!] && kind !== KIND[want.quality!]);
        });
        expect(wrong.map(r => `${r.name} (${r.want.quality}) -> ${r.src.tags.join(',')}`)).toEqual([]);
    });

    it('never names a wrong release group', () => {
        const wrong = rows.filter(r => r.want.group !== undefined && r.src.releaseGroup !== undefined && r.src.releaseGroup !== r.want.group);
        // A trailing "[Tag]" is read as the group on purpose (it names the uploader just as well).
        expect(wrong.map(r => `${r.name} -> ${r.src.releaseGroup}`)).toEqual(['[DVD-RIP] Kaavalan (2011) Sruthi XVID [700Mb] [TCHellRaiser] -> TCHellRaiser']);
    });

    // PTT writes Latin American Spanish as "la" and some tests use names, not codes.
    const PTT_LANG: Record<string, string> = { la: 'es', English: 'en', Polish: 'pl', Romanian: 'ro', Turkish: 'tr' };
    it('never names a language PTT does not', () => {
        const wrong = rows.filter(r => r.want.languages && r.src.languages.some(l => !r.want.languages!.map(w => PTT_LANG[w] ?? w).includes(l)));
        expect(wrong.map(r => `${r.name} -> ${r.src.languages.join(',')} (PTT ${r.want.languages!.join(',')})`)).toEqual([]);
    });
});

import { describe, expect, it } from '@jest/globals';
import { codePage, isSdhSubtitle, languageName, localVideoId, subtitleEntries } from '../../src/services/addons/subtitles';

const sub = (url: string, lang: string, label?: string) => ({ id: url, url, lang, label });

describe('addon subtitles in the player', () => {
    it('names languages from any ISO code; unknown ones as given', () => {
        expect(['eng', 'en', 'rus', 'pob', 'gre', 'ell', 'xyz'].map(languageName))
            .toEqual(['English', 'English', 'Russian', 'Portuguese (Brazil)', 'Greek', 'Greek', 'xyz']);
    });

    it("picks the language's usual code page for files that aren't UTF-8", () => {
        expect(['rus', 'bul', 'pol', 'cze', 'ara', 'heb', 'gre', 'tur', 'chi', 'jpn'].map(codePage)).toEqual([
            'windows-1251', 'windows-1251', 'windows-1250', 'windows-1250', 'windows-1256',
            'windows-1255', 'windows-1253', 'windows-1254', 'GBK', 'Shift_JIS',
        ]);
        expect(codePage('eng')).toBeUndefined(); // native's default, windows-1252
        expect(codePage('xyz')).toBeUndefined();
    });

    it('tags SDH from the label or the file name', () => {
        expect(isSdhSubtitle(sub('https://a/1.srt', 'eng', 'English SDH'))).toBe(true);
        expect(isSdhSubtitle(sub('https://a/Film.en.HI.srt', 'eng'))).toBe(true);
        expect(isSdhSubtitle(sub('https://a/Film.en.cc.srt?x=1', 'eng'))).toBe(true);
        expect(isSdhSubtitle(sub('https://a/1.srt', 'eng', 'For the Hearing-Impaired'))).toBe(true);
        expect(isSdhSubtitle(sub('https://a/1.srt', 'eng', 'English'))).toBe(false);
        expect(isSdhSubtitle(sub('https://a/Chinese.srt', 'chi', 'Hindi audio, Chinese text'))).toBe(false);
        // "hi" is Hindi's own code: not SDH in a Hindi file.
        expect(isSdhSubtitle(sub('https://a/hi.srt', 'hin'))).toBe(false);
        expect(isSdhSubtitle(sub('https://a/Film%20SDH.srt', 'eng'))).toBe(true);
    });

    it('asks with tt… for a film and tt…:s:e for an episode file', () => {
        expect(localVideoId('tt1254207', 'Big.Buck.Bunny.2008.1080p.mkv')).toEqual({ type: 'movie', id: 'tt1254207' });
        expect(localVideoId('tt0108778', 'Friends.S01E02.720p.mkv')).toEqual({ type: 'series', id: 'tt0108778:1:2' });
        expect(localVideoId(undefined, 'Film.mkv')).toBeNull();
        expect(localVideoId('nope', 'Film.mkv')).toBeNull();
    });

    it("merges the source's own and the addons' subtitles: order kept, same file once, repeats numbered", () => {
        const entries = subtitleEntries([
            { ...sub('https://s/own.srt', 'eng'), addonName: 'Media server' },
            { ...sub('https://o/1.srt', 'eng'), addonName: 'Subs' },
            { ...sub('https://o/2.srt', 'eng'), addonName: 'Subs' },
            { ...sub('https://s/own.srt', 'eng'), addonName: 'Subs' },
            { ...sub('https://o/3.srt', 'rus'), addonName: 'Subs' },
            { ...sub('', 'eng'), addonName: 'Subs' },
        ]);
        expect(entries.map(e => [e.title, e.addonName, e.name])).toEqual([
            ['English', 'Media server', 'English · Media server'],
            ['English', 'Subs', 'English · Subs'],
            ['English 2', 'Subs', 'English 2 · Subs'],
            ['Russian', 'Subs', 'Russian · Subs'],
        ]);
        expect(entries[3].codePage).toBe('windows-1251');
    });
});

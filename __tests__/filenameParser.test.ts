import { describe, expect, it } from '@jest/globals';
import { FilenameParser } from '../src/utils/FilenameParser';

describe('FilenameParser', () => {
    it('parses movie with year', () => {
        const result = FilenameParser.parse('The.Matrix.1999.1080p.BluRay.x264.mkv');
        expect(result.title).toBe('The Matrix');
        expect(result.year).toBe(1999);
        expect(result.isTVShow).toBe(false);
    });

    it('parses TV show S01E01', () => {
        const result = FilenameParser.parse('Breaking.Bad.S01E01.720p.mkv');
        expect(result.title).toBe('Breaking Bad');
        expect(result.isTVShow).toBe(true);
        expect(result.season).toBe(1);
        expect(result.episode).toBe(1);
    });

    it('parses TV show 1x01', () => {
        const result = FilenameParser.parse('Seinfeld.1x01.avi');
        expect(result.title).toBe('Seinfeld');
        expect(result.isTVShow).toBe(true);
    });

    it('removes junk brackets and preserves year', () => {
        const result = FilenameParser.parse('[YTS.MX] Inception (2010) [1080p].mp4');
        expect(result.title).toContain('Inception');
        expect(result.year).toBe(2010);
    });

    it('parses bare filename', () => {
        const result = FilenameParser.parse('my_home_video.mp4');
        expect(result.title).toBe('my home video');
        expect(result.isTVShow).toBe(false);
    });

    it('strips various extensions', () => {
        const exts = ['.mkv', '.mp4', '.avi', '.webm'];
        for (const ext of exts) {
            const result = FilenameParser.parse(`Test.Video${ext}`);
            expect(result.title).toBe('Test Video');
        }
    });

    it('removes website URLs', () => {
        const result = FilenameParser.parse('www.site.com.My.Movie.2020.mp4');
        expect(result.title).toBe('My Movie');
        expect(result.year).toBe(2020);
    });

    it('keeps titles that are not written in Latin', () => {
        expect(FilenameParser.parse('Амели.2001.1080p.mkv').title).toBe('Амели');
    });

    it('keeps the words after a dot and a space', () => {
        expect(FilenameParser.parse('Godzilla vs. Kong (2021).mkv')).toMatchObject({ title: 'Godzilla vs Kong', year: 2021 });
        expect(FilenameParser.parse('Dr. Strangelove 1964 1080p.mkv').title).toBe('Dr Strangelove');
    });

    it('takes only a whole word as a season', () => {
        expect(FilenameParser.parse('Heart of the Beast (2026) DUAL (DS4K 1080p AMZN WEB-Rip.mkv')).toMatchObject({ title: 'Heart of the Beast', year: 2026, isTVShow: false });
        expect(FilenameParser.parse('Clip.2020.1920x1080.mkv')).toMatchObject({ title: 'Clip', year: 2020, isTVShow: false });
        expect(FilenameParser.parse('Show.S01.1080p.mkv')).toMatchObject({ title: 'Show', isTVShow: true, season: 1 });
        expect(FilenameParser.parse('Show 1x02.mkv')).toMatchObject({ title: 'Show', season: 1, episode: 2 });
    });

    it('drops a bracketed year instead of leaving half of it', () => {
        expect(FilenameParser.parse('The Boys (2026) S05E05 2160p WEBRip.mkv').title).toBe('The Boys');
    });

    it('still reads the year of a title that is not written in Latin', () => {
        expect(FilenameParser.parse('Амели.2001.1080p.mkv').year).toBe(2001);
    });
});

import { describe, expect, it } from '@jest/globals';
import { indexLetter } from '../src/utils/alphabetIndex';
import { fingerAt, grabStrip, letGo, letterFor, letterIndex, LETTERS, scrollFor, stepStrip, stripAtRest, stripLayout } from '../src/utils/letterStrip';

describe('A–Z strip', () => {
    it('files accented, lower-case and non-letter names', () => {
        expect(indexLetter('édith')).toBe('E');
        expect(indexLetter('  zebra')).toBe('Z');
        expect(indexLetter('99 Problems')).toBe('#');
        expect(indexLetter('')).toBe('#');
    });

    const key = (s: string) => s;

    it('starts each letter at the first entry at or after it', () => {
        const { first, has } = letterIndex(['2Pac', 'ABBA', 'Coldplay', 'Édith Piaf', 'Muse'], key);
        const at = (l: string) => [first[LETTERS.indexOf(l)], has[LETTERS.indexOf(l)]];
        expect(at('#')).toEqual([0, true]);
        expect(at('B')).toEqual([2, false]);
        expect(at('C')).toEqual([2, true]);
        expect(at('E')).toEqual([3, true]);
        expect(at('Z')).toEqual([4, false]);
    });

    // Three songs per letter A to Y, 60 dp rows, no Z.
    const songs = LETTERS.slice(1, 26).flatMap((l) => [`${l}1`, `${l}2`, `${l}3`]);
    const list = stripLayout(letterIndex(songs, key), songs.length, 540, songs.length * 60 + 64, 64);
    const run = (s: ReturnType<typeof stripAtRest>, less = false) => {
        let n = 0;
        while (stepStrip(s, 1 / 60, list, less) && n < 600) { n++; }
        return n;
    };

    it('keeps a finger past either end on the strip', () => {
        expect(fingerAt(-30, 540)).toBe(0);
        expect(fingerAt(900, 540)).toBe(26);
        expect(fingerAt(10, 0)).toBe(0);
    });

    it('reads the first letter at the top and the last one with songs at the bottom', () => {
        expect(LETTERS[letterFor(0, list)[0]]).toBe('A');
        expect(LETTERS[letterFor(list.max, list)[0]]).toBe('Y');
        expect(LETTERS[letterFor(scrollFor(5, list), list)[0]]).toBe('E');
    });

    it.each([false, true])('settles the list on the letter let go of (less motion: %s)', (less) => {
        const s = stripAtRest();
        const m = LETTERS.indexOf('M');
        grabStrip(s, (m + 0.5) * 20, list);
        for (let i = 0; i < 30; i++) { stepStrip(s, 1 / 60, list, less); }
        expect(s.out).toBeGreaterThan(0.9);
        letGo(s, s.finger, list);
        expect(run(s, less)).toBeLessThan(120);
        expect(s.shown).toBe(m);
        expect(s.scroll).toBeCloseTo(list.starts[m], 0);
        expect(s.out).toBeCloseTo(0, 1);
    });

    it('lets go of a letter with no songs onto the nearest with some', () => {
        const s = stripAtRest();
        letGo(s, 26, list);
        expect(LETTERS[s.held]).toBe('Y');
    });
});

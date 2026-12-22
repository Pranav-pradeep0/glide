import { describe, expect, it } from '@jest/globals';
import { indexLetter, letterAtY, letterJumpIndex } from '../src/utils/alphabetIndex';

describe('A–Z strip', () => {
    it('files accented, lower-case and non-letter names', () => {
        expect(indexLetter('édith')).toBe('E');
        expect(indexLetter('  zebra')).toBe('Z');
        expect(indexLetter('99 Problems')).toBe('#');
        expect(indexLetter('')).toBe('#');
    });

    it('finds the letter under a finger, keeping to the ends outside the strip', () => {
        const letters = ['#', 'A', 'B', 'C'];
        expect(letterAtY(0, 400, letters)).toBe('#');
        expect(letterAtY(199, 400, letters)).toBe('A');
        expect(letterAtY(200, 400, letters)).toBe('B');
        expect(letterAtY(-30, 400, letters)).toBe('#');
        expect(letterAtY(900, 400, letters)).toBe('C');
        expect(letterAtY(10, 0, letters)).toBe('#');
    });

    it('jumps by the given key to the first entry at or after the letter', () => {
        const byArtist = ['2Pac', 'ABBA', 'Coldplay', 'Édith Piaf', 'Muse'];
        const key = (s: string) => s;
        expect(letterJumpIndex(byArtist, '#', key)).toBe(0);
        expect(letterJumpIndex(byArtist, 'C', key)).toBe(2);
        expect(letterJumpIndex(byArtist, 'D', key)).toBe(3);
        expect(letterJumpIndex(byArtist, 'Z', key)).toBe(4);
        expect(letterJumpIndex([], 'A', key)).toBe(-1);
    });
});

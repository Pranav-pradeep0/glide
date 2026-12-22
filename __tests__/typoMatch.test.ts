import { describe, expect, it } from '@jest/globals';
import { foldName, typoMatches } from '../src/utils/typoMatch';

const names = [
    'Interstellar.2014.1080p.mkv',
    'Dunkirk (2017).mp4',
    'Amélie.2001.mkv',
    'Tears of Steel.mov',
    'Interview with the Vampire.mkv',
    "Ocean's Eleven.mkv",
];
const folded = names.map(foldName);
const find = (q: string) => typoMatches(folded, q).map(i => names[i]);

describe('typoMatches', () => {
    it('finds a film despite a wrong, missing, extra or swapped letter', () => {
        for (const q of ['intersteller', 'interstelar', 'intersstellar', 'interstlelar', 'intersteller 2014']) {
            expect(find(q)).toEqual(['Interstellar.2014.1080p.mkv']);
        }
    });

    it('works while the word is still being typed', () => {
        expect(find('intrest')).toEqual(['Interstellar.2014.1080p.mkv']);
    });

    it('ignores accents, apostrophes and dots between words', () => {
        expect(find('amelie')).toEqual(['Amélie.2001.mkv']);
        expect(find('oceans eleven')).toEqual(["Ocean's Eleven.mkv"]);
        expect(find('tears of stell')).toEqual(['Tears of Steel.mov']);
    });

    it('does not guess at short words, years or other films', () => {
        expect(find('dune')).toEqual([]);
        expect(find('interstellar 2015')).toEqual([]);
        expect(find('ste')).toEqual(['Tears of Steel.mov']);
        expect(find('stx')).toEqual([]);
        expect(find('')).toEqual([]);
        expect(find('...')).toEqual([]);
    });

    it('puts the closest name first', () => {
        const two = ['Marlin.mkv', 'Martin.mkv'].map(foldName);
        expect(typoMatches(two, 'martin')).toEqual([1, 0]);
    });
});

import { describe, expect, it } from '@jest/globals';
import { mergeStreamCues } from '../src/utils/mergeStreamCues';

describe('mergeStreamCues', () => {
    it('appends in order, keeps earlier objects, returns a new array', () => {
        const a = mergeStreamCues([], [{ start: 1, end: 2, text: 'one' }]);
        const b = mergeStreamCues(a, [{ start: 3, end: 4, text: 'two' }]);
        expect(b).not.toBe(a);
        expect(b[0]).toBe(a[0]);
        expect(b.map(c => c.text)).toEqual(['one', 'two']);
    });

    it('drops repeats after a seek and sorts a gap filled later', () => {
        const a = mergeStreamCues([], [{ start: 1, end: 2, text: 'one' }, { start: 9, end: 10, text: 'nine' }]);
        const b = mergeStreamCues(a, [
            { start: 1, end: 2, text: 'one' },
            { start: 5, end: 6, text: 'five' },
            { start: 9, end: 10, text: 'other, same start' },
            { start: 7, end: 7, text: 'empty span' },
        ]);
        expect(b.map(c => c.text)).toEqual(['one', 'five', 'nine', 'other, same start']);
        expect(new Set(b.map(c => c.index)).size).toBe(b.length);
    });
});

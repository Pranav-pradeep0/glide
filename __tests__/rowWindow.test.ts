import { expect, test } from '@jest/globals';
import { rowWindow } from '../src/utils/rowWindow';

test('a TV row always has the posters around the focused one drawn, and few in all', () => {
    for (const count of [1, 5, 20, 100]) {
        for (let i = 0; i < count; i++) {
            const { from, to } = rowWindow.around(i, count);
            expect(from).toBeLessThanOrEqual(Math.max(0, i - 4));
            expect(to).toBeGreaterThanOrEqual(Math.min(count, i + 7));
            expect(to - from).toBeLessThanOrEqual(11);
        }
    }
    expect(rowWindow.around(0, 0)).toEqual({ from: 0, to: 0 });
    // A shorter list than before (a type chip): nothing past its end.
    expect(rowWindow.around(50, 10)).toEqual({ from: 10, to: 10 });
});

test('the next page is asked for well before the last poster', () => {
    expect(rowWindow.nearEnd(0, 100)).toBe(false);
    expect(rowWindow.nearEnd(76, 100)).toBe(true);
    expect(rowWindow.nearEnd(99, 100)).toBe(true);
});

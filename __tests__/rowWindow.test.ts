import { expect, test } from '@jest/globals';
import { rowWindow } from '../src/utils/rowWindow';

test('a TV row always has the posters around the focused one drawn, and few in all', () => {
    for (const count of [1, 5, 20, 100]) {
        for (let i = 0; i < count; i++) {
            const { from, to } = rowWindow.around(rowWindow.anchor(i), count);
            expect(from).toBeLessThanOrEqual(Math.max(0, i - 4));
            expect(to).toBeGreaterThanOrEqual(Math.min(count, i + 6));
            expect(to - from).toBeLessThanOrEqual(12);
        }
    }
});

test('the next page is asked for before the last poster is reached, and on a short row at once', () => {
    expect(rowWindow.around(rowWindow.anchor(0), 5).nearEnd).toBe(true);
    expect(rowWindow.around(rowWindow.anchor(0), 40).nearEnd).toBe(false);
    expect(rowWindow.around(rowWindow.anchor(33), 40).nearEnd).toBe(true);
    expect(rowWindow.around(0, 0).nearEnd).toBe(false);
});

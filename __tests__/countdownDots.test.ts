import { expect, test } from '@jest/globals';
import { HAND_MS, dotsGeom, halves, pieceAt, piecesPath } from '../src/components/addons/countdownGeometry';

const g = dotsGeom(5, 'tv');

test('arc: pieces start at the dot left and meet at its right when the count ends', () => {
    expect(pieceAt(g, -1, 0, 0, 8000, 0)).toEqual([0, 6]);
    const [d, len] = pieceAt(g, -1, 2, 0, 8000, 8000);
    expect(d + len).toBeCloseTo(2 * g.S + g.arc, 5); // ends at the dot's right
    expect(d).toBeCloseTo(2 * g.S + g.arc - 6, 5);
});

test('hand-over ends at the next dot left; wrap ends at the first dot left', () => {
    expect(pieceAt(g, 0, 1, HAND_MS, 8000, HAND_MS)[0]).toBeCloseTo(g.S, 5);
    expect(pieceAt(g, 4, 0, 900, 8000, 899.99)[0] + 6).toBeCloseTo(g.T, 1);
    expect(pieceAt(g, 4, 0, 900, 8000, 900)[0]).toBeCloseTo(0, 5);
});

test('dot halves rest closed and the path is the board size', () => {
    expect(halves(g, 0)).toEqual([0, 0]);
    expect(halves(g, 62)[0]).toBeCloseTo(2.1, 1);
    expect(g.T).toBeCloseTo(279.26, 1);
    expect(g.splitMs[0]).toBeGreaterThan(g.splitMs[4]);
    expect(piecesPath(g, true, 0).startsWith('M3,11.5A8,8 0 0 1 19,11.5')).toBe(true);
});

test('a step back ends with the piece head at the new dot left, on the middle line', () => {
    const { dotsGeom, pieceAt, HAND_MS } = require('../src/components/addons/countdownGeometry');
    const g = dotsGeom(5, 'phone');
    const [d, len] = pieceAt(g, 3, 2, HAND_MS, 6000, HAND_MS - 0.001);
    const xE = (g.n - 1) * g.slot + 2 * g.r;
    expect(d + len).toBeCloseTo(g.E + xE - 2 * g.slot, 2);
});

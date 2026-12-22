import { expect, test } from '@jest/globals';
import { CARD, CENTRE, NAMES, WORDS, wheelCard, wheelName } from '../src/components/addons/wheelGeometry';

test('wheel: selected card is large, undimmed and on top; others shrink, darken and sit behind', () => {
    const s = wheelCard(0);
    expect(s.scale).toBeCloseTo(1.07);
    expect(s.dim).toBe(0);
    expect(s.x + 60).toBeCloseTo(CENTRE.x + 400 * Math.cos((50 * Math.PI) / 180));
    const n1 = wheelCard(1), n5 = wheelCard(-5);
    expect(n1.scale).toBeCloseTo(0.91);
    expect(n1.dim).toBeCloseTo(0.58);
    expect(wheelCard(-2).z).toBeLessThan(n1.z);
    expect(n1.z).toBeLessThan(s.z);
    expect(n5.scale).toBe(0.62);
    expect(n5.dim).toBe(0.85);
});

test('wheel: passed cards stay clear of the words and the row names, also mid-turn', () => {
    for (let d = -5; d <= 0; d += 0.25) {
        const c = wheelCard(d);
        expect(c.y + CARD.h / 2 - (CARD.h * c.scale) / 2).toBeGreaterThan(WORDS.top + WORDS.height + 20);
        expect(c.x + CARD.w / 2 - (CARD.w * c.scale) / 2).toBeGreaterThan(48 + 185);
    }
});

test('wheel: the words end 24 above the selected card, and the row names 24 before it', () => {
    const s = wheelCard(0);
    const top = s.y + CARD.h / 2 - (CARD.h * s.scale) / 2;
    const left = s.x + CARD.w / 2 - (CARD.w * s.scale) / 2;
    expect(Math.round(top - (WORDS.top + WORDS.height))).toBe(24);
    expect(Math.round(left - (48 + 185))).toBe(24);
});

test('wheel: names step back and fade both ways, without a jump, clear of the words and the menu', () => {
    const middle = wheelCard(0).y + CARD.h / 2;
    expect([0, 1, 2, 3, 4, 5].map(d => wheelName(d).opacity)).toEqual([1, 0.55, 0.36, 0.22, 0.12, 0]);
    expect([0, -1, -2, -3, -4, -9].map(d => wheelName(d).opacity)).toEqual([1, 0.55, 0.36, 0.22, 0, 0]);
    expect(wheelName(0.5).opacity).toBeCloseTo(0.775);
    expect(wheelName(-2).x).toBe(wheelName(2).x);
    expect(middle + wheelName(-NAMES.above).y - 10).toBeGreaterThan(WORDS.top + WORDS.height);
    expect(NAMES.left + wheelName(NAMES.below).x).toBeGreaterThan(16);
});

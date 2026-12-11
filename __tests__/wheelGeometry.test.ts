import { expect, test } from '@jest/globals';
import { wheelCard } from '../src/components/addons/wheelGeometry';

test('wheel: selected card is large, undimmed and on top; others shrink, darken and sit behind', () => {
    const s = wheelCard(0);
    expect(s.scale).toBeCloseTo(1.07);
    expect(s.dim).toBe(0);
    expect(s.x + 60).toBeCloseTo(40 + 400 * Math.cos((50 * Math.PI) / 180));
    const n1 = wheelCard(1), n5 = wheelCard(-5);
    expect(n1.scale).toBeCloseTo(0.91);
    expect(n1.dim).toBeCloseTo(0.58);
    expect(wheelCard(-2).z).toBeLessThan(n1.z);
    expect(n1.z).toBeLessThan(s.z);
    expect(n5.scale).toBe(0.62);
    expect(n5.dim).toBe(0.85);
});

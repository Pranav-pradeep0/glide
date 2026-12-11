import { expect, test } from '@jest/globals';
import { subtitlePreviewGeometry } from '../src/utils/subtitleGeometry';

test('preview is the player scaled by frame width / player width', () => {
    const g = subtitlePreviewGeometry(2400, 1080, 360, 0.38);
    expect(g.k).toBeCloseTo(0.15);
    expect(g.frameH).toBeCloseTo(162);
    expect(g.offsetY).toBeCloseTo(1080 * 0.38 * 0.15); // 61.56
    expect(g.padX).toBeCloseTo(1.2);
    expect(subtitlePreviewGeometry(2400, 1080, 360, 0.9).offsetY).toBeCloseTo(1080 * 0.45 * 0.15); // clamped
});

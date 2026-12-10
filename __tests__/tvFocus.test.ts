import { describe, expect, it } from '@jest/globals';
import { focusColors, pictureShade, tvGrow } from '../src/components/ui/focus';
import { darkColors, lightColors } from '../src/theme/colors';

describe('focusColors', () => {
    it('is white with black text when focused on the dark theme', () => {
        expect(focusColors(darkColors, true)).toEqual({ fill: '#FFFFFF', text: '#000000', textSecondary: darkColors.onPrimaryMuted });
    });

    it('inverts on the light theme too, so the focused control never matches the page', () => {
        const c = focusColors(lightColors, true);
        expect(c.fill).toBe(lightColors.primary);
        expect(c.text).toBe(lightColors.onPrimary);
    });

    it('leaves unfocused things as they were', () => {
        expect(focusColors(darkColors, false)).toEqual({ fill: undefined, text: darkColors.text, textSecondary: darkColors.textSecondary });
    });
});

describe('pictureShade', () => {
    it('darkens the other pictures while one has focus', () => {
        expect(pictureShade('a', 'a')).toBe(0);
        expect(pictureShade('a', 'b')).toBe(0.58);
    });

    it('darkens nothing when no picture has focus', () => {
        expect(pictureShade('', 'b')).toBe(0);
    });
});

describe('tvGrow', () => {
    const base = { stateLayer: false, scaleTo: 0.97, lessMotion: false };

    it('grows buttons 6% and pictures 12%', () => {
        expect(tvGrow('fill', base)).toBe(1.06);
        expect(tvGrow('picture', base)).toBe(1.12);
    });

    it('keeps full-width rows and the side rail still', () => {
        expect(tvGrow('fill', { ...base, stateLayer: true })).toBe(1);
        expect(tvGrow('fill', { ...base, scaleTo: 1 })).toBe(1);
        expect(tvGrow('none', base)).toBe(1);
    });

    it('keeps only the picture grow with less motion (low-memory TVs)', () => {
        expect(tvGrow('fill', { ...base, lessMotion: true })).toBe(1);
        expect(tvGrow('picture', { ...base, lessMotion: true })).toBe(1.12);
    });
});

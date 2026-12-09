import { describe, expect, it } from '@jest/globals';
import { focusColors, pictureOpacity, tvGrow } from '../src/components/ui/focus';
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

describe('pictureOpacity', () => {
    it('dims the rest of the row while one picture has focus', () => {
        expect(pictureOpacity('a', 'a')).toBe(1);
        expect(pictureOpacity('a', 'b')).toBe(0.45);
    });

    it('dims nothing when the row has no focus', () => {
        expect(pictureOpacity('', 'b')).toBe(1);
    });
});

describe('tvGrow', () => {
    const base = { stateLayer: false, scaleTo: 0.97, lessMotion: false };

    it('grows buttons 6% and pictures 8%', () => {
        expect(tvGrow('fill', base)).toBe(1.06);
        expect(tvGrow('picture', base)).toBe(1.2);
    });

    it('keeps full-width rows and the side rail still', () => {
        expect(tvGrow('fill', { ...base, stateLayer: true })).toBe(1);
        expect(tvGrow('fill', { ...base, scaleTo: 1 })).toBe(1);
        expect(tvGrow('none', base)).toBe(1);
    });

    it('never grows with less motion (low-memory TVs)', () => {
        expect(tvGrow('fill', { ...base, lessMotion: true })).toBe(1);
        expect(tvGrow('picture', { ...base, lessMotion: true })).toBe(1);
    });
});

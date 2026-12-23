import { describe, expect, it } from '@jest/globals';
import { dotShare, moveOf, swipeTarget, wordsOpacity } from '../src/utils/onboardingStory';

describe('onboarding story', () => {
    it('never shows two pages of words at once', () => {
        for (let p = 0; p <= 3; p += 0.05) {
            expect([0, 1, 2, 3].filter(i => wordsOpacity(i, p, 0) > 0).length).toBeLessThanOrEqual(1);
        }
    });

    it('takes the words away on both ways out', () => {
        expect(wordsOpacity(3, 3, 0)).toBe(1);
        expect(wordsOpacity(3, 3.2, 0)).toBe(0);
        expect(wordsOpacity(1, 1, 0.2)).toBe(0);
    });

    it('moves one page per swipe, past 50 dp only', () => {
        expect(swipeTarget(1, 49)).toBe(1);
        expect(swipeTarget(1, 600)).toBe(2);
        expect(swipeTarget(1, -51)).toBe(0);
        expect(swipeTarget(3, 200)).toBe(3);
        expect(swipeTarget(0, -200)).toBe(0);
    });

    it('times moves like the mock-up', () => {
        expect(moveOf(1, 2)).toEqual({ ms: 1500, easeOut: false });
        expect(moveOf(1.4, 1)).toEqual({ ms: 700, easeOut: true });
        expect(moveOf(3, 4).ms).toBe(2100);
    });

    it('widens the dot of the page in view, and keeps the last while leaving', () => {
        expect(dotShare(1, 1.25)).toBeCloseTo(0.75);
        expect(dotShare(3, 4)).toBe(1);
    });
});

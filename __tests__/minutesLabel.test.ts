import { expect, test } from '@jest/globals';
import { minutesLabel } from '../src/utils/playbackResume';

test('minutes under an hour, hours and minutes from an hour up', () => {
    expect(minutesLabel(20)).toBe('1 min');
    expect(minutesLabel(59 * 60)).toBe('59 min');
    expect(minutesLabel(60 * 60)).toBe('1 h');
    expect(minutesLabel(155 * 60)).toBe('2 h 35 min');
});

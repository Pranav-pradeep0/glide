import { expect, test } from '@jest/globals';
import { clockOf } from '../src/utils/formatUtils';

test('Ends at follows the device clock format', () => {
    expect(clockOf(new Date(2026, 0, 1, 22, 41), true)).toBe('22:41');
    expect(clockOf(new Date(2026, 0, 1, 22, 41), false)).toBe('10:41 PM');
    expect(clockOf(new Date(2026, 0, 1, 0, 5), false)).toBe('12:05 AM');
    expect(clockOf(new Date(2026, 0, 1, 7, 5), true)).toBe('07:05');
});

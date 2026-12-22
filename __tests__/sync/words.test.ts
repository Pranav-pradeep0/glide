import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@react-native-vector-icons/feather', () => ({}));
jest.mock('@/components/ui', () => ({}));
jest.mock('@/components/Loader', () => ({}));
jest.mock('@/components/VideoRow', () => ({}));
jest.mock('@/hooks/useTheme', () => ({}));
jest.mock('@/services/sync/SyncService', () => ({}));

import { rowsFor, sentLine } from '../../src/screens/SendToTvScreen';

const of = (addons: number, watched: number, saved: number, shares: number) =>
    rowsFor({ addons: Array(addons), watched: Array(watched), saved: Array(saved), shares: Array(shares), settings: {} } as any).map(r => r.caption);

describe('Send to TV\'s words', () => {
    it('are the mockup\'s', () => {
        expect(of(4, 12, 9, 1)).toEqual([
            '4 addons, with their links', '12 films and episodes', '9 films and shows', '1 share. Passwords are not copied',
            "Replaces the TV's subtitle style and audio language",
        ]);
        expect(sentLine(['addons', 'watched', 'saved', 'shares'])).toBe('Your addons, progress, saved titles and network shares are on the TV.');
    });
    it('fit one of each, and leave out what the phone has none of', () => {
        expect(of(1, 1, 1, 0)).toEqual(['1 addon, with its link', '1 film or episode', '1 film or show', "Replaces the TV's subtitle style and audio language"]);
        expect(sentLine(['watched'])).toBe('Your progress is on the TV.');
        expect(sentLine(['addons', 'settings'])).toBe('Your addons and settings are on the TV.');
    });
});

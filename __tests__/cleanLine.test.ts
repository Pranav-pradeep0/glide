import { expect, test } from '@jest/globals';
import { cleanLine } from '../src/services/addons/streams';

test('cleanLine drops addon tags, emoji and sizes', () => {
    expect(cleanLine('[FSL] [💾 10.28 GB]')).toBe('');
    expect(cleanLine('Movie.2023.1080p.WEB-DL [RAV1NE] 💾 2.1 GB 👤 12')).toBe('Movie.2023.1080p.WEB-DL 12');
    expect(cleanLine('  HDHub | 4.5 GB | ')).toBe('HDHub');
    expect(cleanLine('English · Hindi')).toBe('English · Hindi');
});

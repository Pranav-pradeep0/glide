import { expect, test } from '@jest/globals';
import { audioFormat } from '../src/utils/audioFormat';

test('audio formats read as the board writes them', () => {
    expect(audioFormat('audio/ac3', 6)).toBe('Dolby Digital 5.1');
    expect(audioFormat('audio/mp4a-latm', 2)).toBe('Stereo · AAC');
    expect(audioFormat('audio/mp4a-latm', 6)).toBe('5.1 · AAC');
    expect(audioFormat('audio/x-unknown', 1)).toBe('X-UNKNOWN');
    expect(audioFormat(undefined, undefined)).toBeUndefined();
});

import { describe, expect, it, jest } from '@jest/globals';
import { addOutcome, averageSpeed, connectionSpeed, dataSaverStatus, runtimeMinutes, split, type Outcome } from '../../src/services/addons/playRecord';
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }));
jest.mock('../../src/native/GlideNative', () => ({ VIDEO_CAPS: null }));

const DAY = 864e5;
const o = (at: number, worked: boolean, extra: Partial<Outcome> = {}): Outcome => ({ addonId: 'a', bingeGroup: 'g1', at, worked, ...extra });

describe('play record (§5)', () => {
    it('keeps what worked; failures from older builds are ignored', () => {
        expect(split([o(1, true), o(2, false, { bingeGroup: 'g2' })], 3)).toEqual({ worked: [o(1, true)] });
    });

    it('tells sources apart by bingeGroup, else release group and quality', () => {
        let list = addOutcome([], o(1, true));
        list = addOutcome(list, o(2, false, { bingeGroup: 'g2' }));
        list = addOutcome(list, o(3, true, { bingeGroup: undefined, releaseGroup: 'FLUX', quality: '1080p' }));
        list = addOutcome(list, o(4, true, { bingeGroup: undefined, releaseGroup: 'FLUX', quality: '720p' }));
        expect(list).toHaveLength(4);
    });

    it('forgets after 30 days and keeps at most 20', () => {
        expect(split([o(0, true)], 31 * DAY).worked).toEqual([]);
        expect(addOutcome([o(0, true)], o(31 * DAY, true, { bingeGroup: 'x' }))).toHaveLength(1);
        let list: Outcome[] = [];
        for (let i = 0; i < 25; i++) { list = addOutcome(list, o(i, true, { bingeGroup: `g${i}` })); }
        expect(list).toHaveLength(20);
        expect(list[0].bingeGroup).toBe('g5');
    });

    it('averages the measured speeds; none measured says nothing', () => {
        expect(averageSpeed([])).toBeUndefined();
        expect(averageSpeed([1e6, 3e6])).toBe(2e6);
    });

    it('first time on mobile data: two links timed replace the 8 Mbps guess; Wi-Fi and a known speed keep theirs', () => {
        expect(connectionSpeed('mobile', undefined, [])).toBe(1e6);
        expect(connectionSpeed('mobile', undefined, [2e5])).toBe(1e6);
        expect(connectionSpeed('mobile', undefined, [2e5, 1.5e5])).toBe(2e5);
        expect(connectionSpeed('mobile', 5e5, [2e5, 1.5e5])).toBe(5e5);
        expect(connectionSpeed('wifi', undefined, [2e5, 1.5e5])).toBe(25e6 / 8);
    });

    it.each([['148 min', 148], ['2h 28min', 148], ['1h 30m', 90], ['2h', 120], ['45', 45], [undefined, undefined], ['N/A', undefined]])(
        'reads the running time %s', (text, want) => { expect(runtimeMinutes(text)).toBe(want); },
    );
});

describe('Data saver status', () => {
    it('the setting says whether it is in use now', () => {
        expect(dataSaverStatus(true, { kind: 'mobile', metered: true })).toBe('In use now: mobile data');
        expect(dataSaverStatus(true, { kind: 'wifi', metered: true })).toBe('In use now: mobile data');
        expect(dataSaverStatus(true, { kind: 'wifi', metered: false })).toBe('Not in use on Wi-Fi');
        expect(dataSaverStatus(false, { kind: 'mobile', metered: true })).toBeUndefined();
    });
});

describe('rankContext: Recommended language', () => {
    it('Any (the default) has no language rule, never the phone\'s; a chosen one ranks first', () => {
        const { rankContext } = require('../../src/services/addons/playRecord');
        const { useAddonStore } = require('../../src/store/addonStore');
        const net = { kind: 'wifi', metered: false };
        expect(rankContext({ type: 'movie', id: 'tt1' }, net).language).toBeUndefined();
        useAddonStore.getState().setRecommendLanguage('hi');
        expect(rankContext({ type: 'movie', id: 'tt1' }, net).language).toBe('hi');
    });
});

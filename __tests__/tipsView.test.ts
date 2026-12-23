import { describe, expect, it, jest } from '@jest/globals';
import { NativeModules } from 'react-native';
import type { TipsState } from '../src/native/TipsNative';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

const mockListeners = new Set<(state: unknown) => void>();
jest.mock('react-native', () => ({
    NativeModules: { TipsModule: { state: jest.fn(), open: jest.fn(), buy: jest.fn(), thanked: jest.fn() } },
    NativeEventEmitter: class {
        addListener(_: string, fn: (state: unknown) => void) {
            mockListeners.add(fn);
            return { remove: () => mockListeners.delete(fn) };
        }
    },
}));

import { tipsView, watchTips } from '../src/native/TipsNative';

const base: TipsState = {
    offered: true,
    products: [
        { id: 'tip_small', price: '₹49.00' },
        { id: 'tip_medium', price: '₹149.00' },
        { id: 'tip_large', price: '₹399.00' },
    ],
    loading: false,
    loadFailed: false,
    buying: null,
    outcome: null,
    pending: [],
    thanks: false,
    supported: false,
};
const view = (over: Partial<TipsState>) => tipsView({ ...base, ...over });

describe('tipsView', () => {
    it('shows Google Play prices as they came', () => {
        const { page, rows, status } = view({});
        expect(page).toBe('tips');
        expect(rows.map(r => r.price)).toEqual(['₹49.00', '₹149.00', '₹399.00']);
        expect(rows.some(r => r.disabled)).toBe(false);
        expect(status).toBeNull();
    });

    it('holds three places without prices while loading, and nothing can be bought', () => {
        for (const loading of [true, false]) {
            const { page, rows } = view({ products: [], loading });
            expect(page).toBe('tips');
            expect(rows).toHaveLength(3);
            expect(rows.every(r => r.disabled && r.price === null)).toBe(true);
        }
    });

    it('says so when prices did not load, but keeps prices it already has', () => {
        expect(view({ products: [], loadFailed: true }).page).toBe('noPrices');
        expect(view({ loadFailed: true }).page).toBe('tips');
        // Trying again.
        expect(view({ products: [], loading: true }).page).toBe('tips');
    });

    it('blocks every row while buying, and marks one', () => {
        const { rows, status } = view({ buying: 'tip_medium', outcome: 'failed' });
        expect(rows.every(r => r.disabled)).toBe(true);
        expect(rows.filter(r => r.busy).map(r => r.id)).toEqual(['tip_medium']);
        expect(status).toBeNull();
    });

    it('blocks only the tip that is pending', () => {
        const { page, rows, status } = view({ pending: ['tip_medium'] });
        expect(page).toBe('tips');
        expect(rows.map(r => r.disabled)).toEqual([false, true, false]);
        expect(status).toBe('pending');
    });

    it.each(['cancelled', 'offline', 'declined', 'unfinished', 'failed'] as const)('%s: says so and can be bought again', outcome => {
        const { page, rows, status } = view({ outcome });
        expect(page).toBe('tips');
        expect(status).toBe(outcome);
        expect(rows.some(r => r.disabled)).toBe(false);
    });

    it('thanks first, whatever else is going on', () => {
        expect(view({ thanks: true, products: [], loadFailed: true }).page).toBe('thanks');
        expect(view({ thanks: true, pending: ['tip_small'] }).page).toBe('thanks');
    });
});

describe('watchTips', () => {
    const native = NativeModules.TipsModule as unknown as { state: jest.Mock<() => Promise<TipsState>> };

    it('gives the state now, then each change, until it is stopped', async () => {
        native.state.mockResolvedValue(base);
        const seen: TipsState[] = [];
        const stop = watchTips(s => seen.push(s));
        await flush();
        const bought = { ...base, thanks: true };
        mockListeners.forEach(fn => fn(bought));
        expect(seen).toEqual([base, bought]);
        stop();
        expect(mockListeners.size).toBe(0);
    });

    it('does not replace a change with an older answer', async () => {
        native.state.mockResolvedValue(base);
        const seen: TipsState[] = [];
        const stop = watchTips(s => seen.push(s));
        const newer = { ...base, buying: 'tip_small' };
        mockListeners.forEach(fn => fn(newer));
        await flush();
        expect(seen).toEqual([newer]);
        stop();
    });
});

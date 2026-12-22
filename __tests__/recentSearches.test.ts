import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockSaved = new Map<string, string>();
jest.mock('react-native-mmkv', () => ({
    createMMKV: () => ({
        getString: (k: string) => mockSaved.get(k),
        set: (k: string, v: string) => { mockSaved.set(k, v); },
        remove: (k: string) => { mockSaved.delete(k); },
    }),
}));

const { rememberSearch, forgetSearch, clearRecentSearches } = require('../src/storage/recentSearches') as typeof import('../src/storage/recentSearches');
const list = () => JSON.parse(mockSaved.get('list') ?? '[]');

describe('recent searches', () => {
    beforeEach(() => mockSaved.clear());

    it('keeps the last six, newest first', () => {
        ['one', 'two', 'three', 'four', 'five', 'six', 'seven'].forEach(rememberSearch);
        expect(list()).toEqual(['seven', 'six', 'five', 'four', 'three', 'two']);
    });

    it('moves a repeated search to the top, whatever its case', () => {
        ['Dune', 'sintel', ' dune '].forEach(rememberSearch);
        expect(list()).toEqual(['dune', 'sintel']);
    });

    it('skips blanks and single letters', () => {
        ['', '  ', 'a'].forEach(rememberSearch);
        expect(list()).toEqual([]);
    });

    it('removes one, or all', () => {
        ['dune', 'sintel'].forEach(rememberSearch);
        forgetSearch('dune');
        expect(list()).toEqual(['sintel']);
        clearRecentSearches();
        expect(list()).toEqual([]);
    });

    it('starts afresh from unreadable data', () => {
        mockSaved.set('list', '{broken');
        rememberSearch('dune');
        expect(list()).toEqual(['dune']);
    });
});

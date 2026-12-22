import { useMemo } from 'react';
import { createMMKV, useMMKVString } from 'react-native-mmkv';

/** What was searched for, newest first: one list for videos and for films and shows. Never leaves the device. */
const store = createMMKV({ id: 'recent-searches' });
const KEY = 'list';
const MAX = 6;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function parse(raw: string | undefined): string[] {
    if (!raw) { return []; }
    try {
        const list = JSON.parse(raw);
        return Array.isArray(list) ? list.filter(s => typeof s === 'string') : [];
    } catch {
        return [];
    }
}

export function useRecentSearches(): string[] {
    const [raw] = useMMKVString(KEY, store);
    return useMemo(() => parse(raw), [raw]);
}

/** Keeps a search the viewer used (opened a result, or pressed Search on the keyboard). Single letters are skipped. */
export function rememberSearch(text: string) {
    const query = text.trim();
    if (query.length < 2) { return; }
    const rest = parse(store.getString(KEY)).filter(s => !same(s, query));
    store.set(KEY, JSON.stringify([query, ...rest].slice(0, MAX)));
}

export function forgetSearch(query: string) {
    store.set(KEY, JSON.stringify(parse(store.getString(KEY)).filter(s => s !== query)));
}

export function clearRecentSearches() {
    store.remove(KEY);
}

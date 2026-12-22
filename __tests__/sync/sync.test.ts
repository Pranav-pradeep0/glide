import { describe, expect, it, jest } from '@jest/globals';

jest.mock('react-native-mmkv', () => ({
    createMMKV: () => ({ set: () => {}, getString: () => undefined, remove: () => {} }),
}));

import { HISTORY_ROOM, mergeSaved, mergeShares, mergeWatched, needsPassword, newAddons } from '../../src/services/sync/merge';
import { everything, readCopy, toText, type PhoneData, type SyncCopy } from '../../src/services/sync/payload';
import { DEFAULT_APP_SETTINGS } from '../../src/store/appStore';
import { prune } from '../../src/store/videoHistoryStore';
import type { Manifest } from '../../src/services/addons/types';
import type { VideoHistoryEntry } from '../../src/types';

const NOW = 1_000_000;
const manifest = (id: string, more: Partial<Manifest> = {}): Manifest => ({
    id, name: id, version: '1.0.0', description: '', resources: [{ name: 'stream', types: ['movie'] }], types: ['movie'],
    catalogs: [{ type: 'movie', id: 'top', name: 'Top', extra: [{ name: 'genre', isRequired: false, options: ['Drama'] }] }],
    logo: 'https://a.example/logo.png', background: undefined, adult: false, configurable: true, configurationRequired: false, ...more,
});
const addon = (id: string, more: Partial<Manifest> = {}) => ({ url: `https://${id}.example/key123/manifest.json`, enabled: true, manifest: manifest(id, more) });
const film = (id: string, more: Partial<VideoHistoryEntry> = {}): VideoHistoryEntry => ({
    videoPath: `addon://movie/${id}`, videoName: id, videoId: id, lastWatchedTime: 100, lastPausedPosition: 60, duration: 6000, viewCount: 1,
    bookmarks: [], addon: { addonId: 'a', type: 'movie', metaId: id, videoId: id, title: id, url: 'https://cdn.example/f.mkv' }, ...more,
});
const file = (path: string, more: Partial<VideoHistoryEntry> = {}): VideoHistoryEntry => ({ ...film('x', more), videoPath: path, addon: undefined });
const tv = (...entries: VideoHistoryEntry[]) => new Map(entries.map(e => [e.videoPath, e]));
const phone = (more: Partial<PhoneData> = {}): PhoneData => ({ addons: [], history: [], shares: [], settings: DEFAULT_APP_SETTINGS, ...more });
const trip = (copy: SyncCopy) => readCopy(toText(copy));

describe('what the phone sends', () => {
    it('arrives on the TV as it was', () => {
        const all = everything(phone({
            addons: [addon('one'), { ...addon('two', { adult: true, configurationRequired: true }), enabled: false }],
            history: [film('tt1', { selectedAudioLanguage: 'en', bookmarks: [{ id: 'b', timestamp: 5, createdAt: 6, label: 'Here' }] }), film('tt2', { saved: true, viewCount: 0, lastPausedPosition: 0 })],
            shares: [{ host: '192.168.1.5', share: 'Films', user: 'me', domain: '' }],
        }));
        const got = trip(all) as Required<SyncCopy>;
        expect(got.addons.map(a => [a.url, a.enabled, a.manifest])).toEqual([
            [addon('one').url, true, manifest('one')],
            [addon('two').url, false, manifest('two', { adult: true, configurationRequired: true })],
        ]);
        expect(got.watched).toEqual([expect.objectContaining({ videoPath: 'addon://movie/tt1', lastPausedPosition: 60, selectedAudioLanguage: 'en', bookmarks: [{ id: 'b', timestamp: 5, createdAt: 6, label: 'Here' }] })]);
        expect(got.watched[0].addon).toEqual(film('tt1').addon);
        expect(got.saved.map(e => e.videoPath)).toEqual(['addon://movie/tt2']);
        expect(got.shares).toEqual([{ host: '192.168.1.5', share: 'Films', user: 'me', domain: '' }]);
        expect(got.settings.subtitleFontSize).toBe(DEFAULT_APP_SETTINGS.subtitleFontSize);
        expect(got.settings.defaultAudioLanguage).toBeNull();
    });

    it('leaves files on the phone, other apps\' links and hidden entries behind', () => {
        const { watched } = everything(phone({ history: [
            file('/storage/emulated/0/a.mkv'), file('file:///storage/a.mkv'), file('content://x/1'), file('https://cdn.example/a.mkv'),
            film('hidden', { hideFromRecents: true }), file('smb://pc/Films/a.mkv'), file('tg://-100123/45'),
        ] }));
        expect(watched.map(e => e.videoPath)).toEqual(['smb://pc/Films/a.mkv', 'tg://-100123/45']);
    });

    it('never sends a password, phone-only settings or the phone\'s picture settings', () => {
        const share = { host: 'pc', share: 'Films', user: 'me', domain: '', secret: 'SEALED' };
        const text = toText(everything(phone({ shares: [share], history: [film('tt1', { brightness: 0.123, volumeLeveler: true, headers: { Cookie: 'SECRET' } })] })));
        for (const word of ['SEALED', 'SECRET', 'brightness', 'volumeLeveler', 'haptic', 'shake']) { expect(text).not.toContain(word); }
    });

    it('drops an odd entry instead of sending a copy the TV would refuse', () => {
        const all = everything(phone({ history: [film('bad', { duration: NaN }), film('tt1')], addons: [{ ...addon('x'), url: 'ftp://x' }, addon('ok')] }));
        expect(all.watched).toHaveLength(1);
        expect(all.addons).toHaveLength(1);
        expect(trip(all)).not.toBeNull();
    });
});

describe('what the TV refuses', () => {
    const good = JSON.parse(toText(everything(phone({ addons: [addon('one')], history: [film('tt1')], shares: [{ host: 'pc', share: 'F', user: '', domain: '' }] }))));
    const refused = (change: (c: any) => void) => {
        const c = JSON.parse(JSON.stringify(good));
        change(c);
        return readCopy(JSON.stringify(c));
    };

    it('takes the good one', () => expect(refused(() => {})).not.toBeNull());
    it('asks for an update when the copy is from a newer Glide, whatever is in it', () => {
        expect(refused(c => { c.v = 2; c.watched = 'new shape'; })).toBe('update');
    });
    it.each<[string, (c: any) => void]>([
        ['no version', c => { delete c.v; }],
        ['an old version', c => { c.v = 0; }],
        ['a list that is no list', c => { c.addons = {}; }],
        ['one bad entry among good ones', c => { c.watched.push({ videoPath: 'addon://movie/x' }); }],
        ['a file path', c => { c.watched[0].videoPath = '/data/data/com.glide.player/x'; }],
        ['an addon entry without its title', c => { delete c.watched[0].addon; }],
        ['a negative place', c => { c.watched[0].lastPausedPosition = -1; }],
        ['too many entries', c => { c.watched = Array(2001).fill(c.watched[0]); }],
        ['a link that is no web link', c => { c.addons[0].url = 'file:///x/manifest.json'; }],
        ['an addon that is no addon', c => { c.addons[0].manifest = { id: 'x' }; }],
        ['a share name with a path in it', c => { c.shares[0].share = '../x'; }],
        ['a saved entry that is no title', c => { c.saved = [{ ...c.watched[0], videoPath: 'smb://pc/F/a.mkv' }]; }],
        ['a setting out of range', c => { c.settings.subtitleFontSize = 5000; }],
    ])('refuses all of it for %s', (_, change) => expect(refused(change)).toBeNull());
    it('refuses text that is not a copy', () => {
        for (const t of ['', 'x', '[]', 'null', '1']) { expect(readCopy(t)).toBeNull(); }
    });
    it('ignores settings it does not copy', () => {
        expect((refused(c => { c.settings.hasCompletedOnboarding = false; }) as SyncCopy).settings).not.toHaveProperty('hasCompletedOnboarding');
    });
});

describe('addons', () => {
    it('go after the TV\'s own, in order, and never replace one', () => {
        expect(newAddons([{ id: 'b' }], [addon('c'), addon('b'), addon('a'), addon('c')]).map(a => a.manifest.id)).toEqual(['c', 'a']);
    });
});

describe('Continue watching', () => {
    it('keeps the entry watched last', () => {
        const mine = tv(film('older', { lastWatchedTime: 50 }), film('newer', { lastWatchedTime: 200 }), film('same'));
        const { history, changed } = mergeWatched(mine, [film('older', { lastPausedPosition: 99 }), film('newer', { lastPausedPosition: 99 }), film('same', { lastPausedPosition: 99 }), film('new')], NOW);
        expect(['older', 'newer', 'same', 'new'].map(k => history.get(`addon://movie/${k}`)!.lastPausedPosition)).toEqual([99, 60, 60, 60]);
        expect(changed).toBe(2);
        expect(mine.get('addon://movie/older')!.lastPausedPosition).toBe(60);
    });

    it('keeps the TV\'s Saved mark, bookmarks, plays and picture settings when the phone wins', () => {
        const own = film('a', { saved: true, viewCount: 4, videoEnhancement: 0.5, bookmarks: [{ id: 'tv', timestamp: 10, createdAt: 1 }], selectedSubtitleTrackId: 3 });
        const sent = film('a', { lastWatchedTime: 500, bookmarks: [{ id: 'p1', timestamp: 11, createdAt: 1 }, { id: 'p2', timestamp: 5, createdAt: 1 }] });
        const got = mergeWatched(tv(own), [sent], NOW).history.get(own.videoPath)!;
        expect(got).toMatchObject({ saved: true, viewCount: 4, videoEnhancement: 0.5, lastWatchedTime: 500 });
        expect(got.bookmarks.map(b => b.id)).toEqual(['p2', 'tv']);
        // The phone's choice of subtitles belongs to its place: none chosen there.
        expect(got.selectedSubtitleTrackId).toBeUndefined();
    });

    it('takes the phone\'s place for a title the TV only saved, however recently', () => {
        const own = film('a', { saved: true, viewCount: 0, lastPausedPosition: 0, lastWatchedTime: 900 });
        expect(mergeWatched(tv(own), [film('a')], NOW).history.get(own.videoPath)).toMatchObject({ saved: true, lastPausedPosition: 60 });
    });

    it('does not trust a phone clock that runs ahead', () => {
        expect(mergeWatched(tv(), [film('a', { lastWatchedTime: NOW * 5 })], NOW).history.get('addon://movie/a')!.lastWatchedTime).toBe(NOW);
    });

    it('never pushes the TV\'s own entries out of a full history', () => {
        const own = Array.from({ length: HISTORY_ROOM - 1 }, (_, i) => film(`tv${i}`, { lastWatchedTime: i }));
        const sent = Array.from({ length: 300 }, (_, i) => film(`p${i}`, { lastWatchedTime: 5000 + i }));
        const { history, changed } = mergeWatched(tv(...own), sent, NOW);
        const kept = new Set(prune(history).map(e => e.videoPath));
        expect(own.every(e => kept.has(e.videoPath))).toBe(true);
        expect(changed).toBe(1);
        expect(kept.has('addon://movie/p299')).toBe(true);
        // The store's limit is the one assumed here: one more entry and it would drop one.
        expect(prune(tv(...history.values(), film('extra')))).toHaveLength(HISTORY_ROOM);
    });
});

describe('Saved', () => {
    it('adds titles, marks watched ones, and leaves saved ones alone', () => {
        const mine = tv(film('watched', { lastPausedPosition: 77 }), film('saved', { saved: true }));
        const sent = everything(phone({ history: [film('watched', { saved: true }), film('saved', { saved: true }), film('new', { saved: true })] })).saved;
        const { history, added } = mergeSaved(mine, sent, NOW);
        expect(added).toBe(2);
        expect(history.get('addon://movie/watched')).toMatchObject({ saved: true, lastPausedPosition: 77 });
        // Played on the phone, but only Saved was ticked: no progress comes along.
        expect(history.get('addon://movie/new')).toMatchObject({ saved: true, lastPausedPosition: 0, viewCount: 0 });
    });
});

describe('Network shares', () => {
    const own = { host: 'pc', share: 'Films', user: 'me', domain: '', secret: 'S' };
    it('are added without a password', () => {
        const { servers, added } = mergeShares([own], [{ host: 'nas', share: 'TV', user: 'bob', domain: 'D' }, { host: 'PC', share: 'films', user: 'x', domain: '' }]);
        expect(servers).toEqual([own, { host: 'nas', share: 'TV', user: 'bob', domain: 'D', secret: '' }]);
        expect(added.map(needsPassword)).toEqual([true]);
    });
    it('use the TV\'s login for a computer it already knows', () => {
        const { added } = mergeShares([own], [{ host: 'pc', share: 'Shows', user: 'other', domain: '' }]);
        expect(added).toEqual([{ ...own, share: 'Shows' }]);
        expect(needsPassword(added[0])).toBe(false);
    });
});

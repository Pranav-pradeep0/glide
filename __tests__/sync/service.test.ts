import { beforeEach, describe, expect, it, jest } from '@jest/globals';

// Saving on the TV against the real stores, and both sides' answers, with the native part faked.
const mockDisk = new Map<string, string>();
const mockFull = { id: '' };
jest.mock('react-native-mmkv', () => ({
    createMMKV: ({ id }: { id: string }) => ({
        set: (k: string, v: string) => {
            if (id === mockFull.id) { throw new Error('disk full'); }
            mockDisk.set(`${id}/${k}`, v);
        },
        getString: (k: string) => mockDisk.get(`${id}/${k}`),
        remove: (k: string) => mockDisk.delete(`${id}/${k}`),
    }),
}));

const { DeviceEventEmitter, NativeModules } = require('react-native');
let failSealing = false;
NativeModules.GlideSecrets = {
    encrypt: async (plain: string) => {
        if (failSealing && plain.includes('two')) { throw new Error('no key'); }
        return `sealed:${plain}`;
    },
    decrypt: async (sealed: string) => sealed.slice(7),
};
const native = {
    deviceName: 'Living room TV',
    start: jest.fn(async (_: string) => ({ id: 'c1', qr: 'data:qr' })),
    stop: jest.fn(),
    answer: jest.fn(),
    takeLink: jest.fn(async (): Promise<string | null> => null),
    hello: jest.fn(async (_: string): Promise<string> => JSON.stringify({ v: 1, name: 'Living room TV' })),
    send: jest.fn(async (_: string, __: string): Promise<string> => 'saved'),
};
NativeModules.GlideSync = native;

const smb = {
    encrypt: async (plain: string) => `sealed:${plain}`,
    setServers: jest.fn(async (_: object[]) => []),
    list: jest.fn(async (_: string): Promise<object[]> => []),
};
NativeModules.GlideSmb = smb;

const { SmbService } = require('../../src/services/SmbService');
const { findTv, save, sendCopy, showCode, whatToSend } = require('../../src/services/sync/SyncService');
const { toText } = require('../../src/services/sync/payload');
const { useAddonStore } = require('../../src/store/addonStore');
const { DEFAULT_APP_SETTINGS, useAppStore } = require('../../src/store/appStore');
const { useVideoHistoryStore } = require('../../src/store/videoHistoryStore');

const manifest = (id: string) => ({
    id, name: id, version: '1', description: '', resources: [{ name: 'stream' }], types: ['movie'], catalogs: [],
    adult: false, configurable: false, configurationRequired: false,
});
const addon = (id: string, enabled = true) => ({ url: `https://${id}.example/manifest.json`, enabled, manifest: manifest(id) });
const film = (id: string, at = 100) => ({
    videoPath: `addon://movie/${id}`, videoName: id, videoId: id, lastWatchedTime: at, lastPausedPosition: 60, duration: 6000, viewCount: 1,
    bookmarks: [], addon: { addonId: 'a', type: 'movie', metaId: id, videoId: id, title: id },
});
const share = { host: 'nas', share: 'Films', user: 'me', domain: '' };
const copy = () => ({
    addons: [addon('one'), addon('two', false)], watched: [film('new')], saved: [{ ...film('later'), viewCount: 0, lastPausedPosition: 0 }],
    shares: [share], settings: { subtitleFontSize: 33 },
});
const state = () => JSON.stringify([
    useAddonStore.getState().addons, [...useVideoHistoryStore.getState().history.values()], SmbService.servers(), useAppStore.getState().settings,
]);
const settle = async () => { for (let i = 0; i < 20; i++) { await Promise.resolve(); } };

beforeEach(async () => {
    jest.clearAllMocks();
    failSealing = false;
    mockFull.id = '';
    mockDisk.delete('glide_smb_v1/servers');
    useAddonStore.setState({ addons: [], urls: {}, broken: [], allowAdult: false });
    await useAddonStore.getState().add('https://mine.example/manifest.json', manifest('mine'));
    useVideoHistoryStore.setState({ history: new Map([['addon://movie/mine', film('mine')]]) });
    useAppStore.setState({ settings: DEFAULT_APP_SETTINGS });
});

describe('saving a copy on the TV', () => {
    it('adds every part, keeps the TV\'s own, and writes it to disk', async () => {
        expect(await save(copy())).toEqual({ addons: 2, watched: 1, saved: 1, shares: { added: 1, needsPassword: true }, settings: true });
        expect(useAddonStore.getState().addons.map((a: any) => [a.id, a.enabled])).toEqual([['mine', true], ['one', true], ['two', false]]);
        expect(useAppStore.getState().settings).toEqual({ ...DEFAULT_APP_SETTINGS, subtitleFontSize: 33 });
        const written = JSON.parse(mockDisk.get('video_history_v1/@video_history_v1')!).map((e: any) => e.videoPath);
        expect(written.sort()).toEqual(['addon://movie/later', 'addon://movie/mine', 'addon://movie/new']);
        expect(SmbService.servers()).toEqual([{ ...share, secret: '', needsPassword: true }]);
    });

    it('changes nothing the second time', async () => {
        await save(copy());
        const after = state();
        expect(await save(copy())).toEqual({ addons: 0, watched: 0, saved: 0, shares: { added: 0, needsPassword: false }, settings: true });
        expect(state()).toBe(after);
    });

    it('takes only the parts that were sent', async () => {
        expect(await save({ saved: copy().saved })).toEqual({ saved: 1 });
        expect(useAddonStore.getState().addons).toHaveLength(1);
    });

    it.each([
        ['an addon link can\'t be sealed', () => { failSealing = true; }],
        ['the shares can\'t be written', () => { mockFull.id = 'glide_smb_v1'; }],
        ['the settings can\'t be written', () => { jest.spyOn(useAppStore.getState(), 'updateSettings').mockImplementationOnce(() => { throw new Error('disk full'); }); }],
    ])('puts everything back when %s', async (_, breakIt) => {
        const before = state();
        breakIt();
        await expect(save(copy())).rejects.toThrow();
        mockFull.id = '';
        expect(state()).toBe(before);
    });
});

describe('network shares on the TV', () => {
    const typed = { host: 'nas', share: 'TV', user: 'tv', domain: '', password: 'pw' };
    it('still need a working login when added by hand', async () => {
        smb.list.mockRejectedValueOnce(new Error('Wrong password'));
        await expect(SmbService.add(typed)).rejects.toThrow('Wrong password');
        expect(SmbService.servers()).toEqual([]);
    });
    it('keep their password when a copy brings the same share or another on that computer', async () => {
        const own = await SmbService.add(typed);
        await save({ shares: [{ ...share, share: 'TV' }, share] });
        expect(SmbService.servers()).toEqual([own, { ...own, share: 'Films' }]);
        SmbService.addCopied([{ ...own, user: 'x', secret: '' }]);
        expect(SmbService.servers()[0]).toEqual(own);
    });
    it('ask for a copied share\'s password until signed in once', async () => {
        await save({ shares: [share, { ...share, share: 'Shows' }] });
        expect(SmbService.servers().map((s: any) => s.needsPassword)).toEqual([true, true]);
        await SmbService.add({ ...share, password: 'pw' });
        expect(SmbService.servers().map((s: any) => [s.secret, s.needsPassword])).toEqual([['sealed:pw', undefined], ['sealed:pw', undefined]]);
    });
});

describe('the code on the TV', () => {
    const arrive = async (text: string) => {
        const got = jest.fn();
        const { stop } = showCode(got);
        DeviceEventEmitter.emit('GlideSyncReceived', text);
        await settle();
        stop();
        return got.mock.calls[0]?.[0];
    };
    it('answers the phone only once saved', async () => {
        expect(await arrive(toText(copy()))).toMatchObject({ addons: 2 });
        expect(native.answer).toHaveBeenCalledWith('saved');
    });
    it('refuses a bad copy whole, and says when Glide is too old', async () => {
        const before = state();
        expect(await arrive(toText({ ...copy(), shares: [{ host: '' }] }))).toBe('failed');
        expect(await arrive('{"v":2}')).toBe('update');
        expect(native.answer.mock.calls).toEqual([['failed'], ['update']]);
        expect(state()).toBe(before);
    });
    it('stops its own code, by name, once it has started', async () => {
        const { page, stop } = showCode(() => {});
        stop();
        expect(native.stop).not.toHaveBeenCalled();
        expect(await page).toBe('data:qr');
        await settle();
        expect(native.stop).toHaveBeenCalledWith('c1');
    });
});

describe('the phone', () => {
    const newer = Object.assign(new Error(), { code: 'newer' });
    it('finds the TV, or says why not', async () => {
        expect(await findTv('l')).toEqual({ name: 'Living room TV' });
        native.hello.mockResolvedValueOnce('{"v":0}');
        expect(await findTv('l')).toEqual({ error: 'updateTv' });
        native.hello.mockRejectedValueOnce(newer);
        expect(await findTv('l')).toEqual({ error: 'updatePhone' });
        native.hello.mockRejectedValueOnce(new Error('x'));
        expect(await findTv('l')).toEqual({ error: 'unreachable' });
    });
    it('passes on what the TV answers', async () => {
        expect(await sendCopy('l', copy())).toBeNull();
        native.send.mockResolvedValueOnce('update');
        expect(await sendCopy('l', copy())).toBe('updateTv');
        native.send.mockResolvedValueOnce('failed');
        expect(await sendCopy('l', copy())).toBe('failed');
        native.send.mockRejectedValueOnce(new Error('closed'));
        expect(await sendCopy('l', copy())).toBe('unreachable');
    });
    it('does not send an adult addon that is hidden here', async () => {
        await useAddonStore.getState().add('https://x.example/manifest.json', { ...manifest('x'), adult: true });
        expect((await whatToSend()).addons.map((a: any) => a.manifest.id)).toEqual(['mine']);
    });
});

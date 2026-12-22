// Installed addons (docs/addons.md 5.2). The link is a secret: stored only sealed by the Android
// Keystore, opened into memory for the session, never logged.
import { useEffect, useMemo, useState } from 'react';
import { NativeModules } from 'react-native';
import { createMMKV } from 'react-native-mmkv';
import { create } from 'zustand';
import { keepCorrupt } from '@/storage/keepCorrupt';
import type { ActiveAddon, Manifest } from '@/services/addons/types';
import { baseOf, hostOf } from '@/services/addons/url';

export interface InstalledAddon {
    id: string;
    /** GlideSecrets.encrypt(manifest link): the only place the link lives. */
    sealedUrl: string;
    host: string;
    manifest: Manifest;
    fetchedAt: number;
    enabled: boolean;
    /** `${type}/${catalogId}` rows the user switched off. */
    hiddenRows: string[];
}

/** Native AndroidKeyStore AES-GCM (shared with SMB passwords). */
const secrets = NativeModules.GlideSecrets as
    | { encrypt(plain: string): Promise<string>; decrypt(sealed: string): Promise<string> }
    | undefined;

const mmkv = createMMKV({ id: 'glide_addons' });
const KEY = 'state';

interface Saved {
    addons: InstalledAddon[];
    allowAdult: boolean;
    /** A source that won't start: the next best plays after a short notice (on), or Glide asks (off). */
    autoNextSource: boolean;
    /** On mobile data (or any connection Android says is paid for): sources up to 720p and ~1.5 GB an hour. */
    dataSaver: boolean;
    /** Recommended language: sources in it are recommended first (ISO 639-1). Null: Any, no language rule. */
    recommendLanguage: string | null;
    /** The Discover tab (phone bar, TV rail); on from the first run. */
    showDiscover: boolean;
}

function load(): Saved {
    try {
        const raw = mmkv.getString(KEY);
        if (raw) {
            const saved = JSON.parse(raw);
            if (Array.isArray(saved?.addons)) {
                return { addons: saved.addons, allowAdult: saved.allowAdult === true, autoNextSource: saved.autoNextSource !== false, dataSaver: saved.saveData === true, recommendLanguage: typeof saved.recommendLanguage === 'string' ? saved.recommendLanguage : null, showDiscover: saved.showDiscover !== false };
            }
        }
    } catch {
        keepCorrupt(mmkv, KEY);
    }
    return { addons: [], allowAdult: false, autoNextSource: true, dataSaver: false, recommendLanguage: null, showDiscover: true };
}

interface AddonState extends Saved {
    /** Opened links by addon id, memory only. */
    urls: Record<string, string>;
    /** Links that couldn't be opened (data restored onto another phone): "Add it again", stays off. */
    broken: string[];
    /** Opens every sealed link once per session. */
    unlock(): Promise<void>;
    /** Installs, or replaces the addon with the same id in place (new link, same position). */
    add(manifestUrl: string, manifest: Manifest): Promise<void>;
    remove(id: string): void;
    /** `toIndex` is a place in the list Settings shows (`shownAddons`); hidden addons keep their place. */
    move(id: string, toIndex: number): void;
    setEnabled(id: string, enabled: boolean): void;
    setRowHidden(id: string, rowKey: string, hidden: boolean): void;
    /** Off: adult addons are hidden everywhere but kept; on: back as they were (decision 8). */
    setAllowAdult(allow: boolean): void;
    setAutoNextSource(on: boolean): void;
    setDataSaver(on: boolean): void;
    setRecommendLanguage(code: string | null): void;
    setShowDiscover(on: boolean): void;
    updateManifest(id: string, manifest: Manifest): void;
}

export const useAddonStore = create<AddonState>((set, get) => {
    const save = (patch: Partial<Saved>) => {
        set(patch);
        const { addons, allowAdult, autoNextSource, dataSaver, recommendLanguage, showDiscover } = get();
        // Stored as saveData: the old dataSaver (on by default, mobile data only) is dropped, so it starts off.
        mmkv.set(KEY, JSON.stringify({ addons, allowAdult, autoNextSource, saveData: dataSaver, recommendLanguage, showDiscover }));
    };
    const patchAddon = (id: string, patch: Partial<InstalledAddon>) =>
        save({ addons: get().addons.map(a => (a.id === id ? { ...a, ...patch } : a)) });
    let unlocking: Promise<void> | null = null;

    return {
        ...load(),
        urls: {},
        broken: [],

        unlock() {
            const run = async () => {
                if (!secrets) { return; }
                const { addons, urls } = get();
                const sealed = addons.filter(a => !urls[a.id]);
                // Every addon request comes through here. A new `urls` with the same links redrew each screen that
                // reads the addons: the title page hidden under an opening player, twice, ~390 ms each on the TV.
                if (!sealed.length) { return; }
                const opened: Record<string, string> = {};
                const broken: string[] = [];
                await Promise.all(sealed.map(async a => {
                    try {
                        opened[a.id] = await secrets.decrypt(a.sealedUrl);
                    } catch {
                        broken.push(a.id);
                    }
                }));
                if (Object.keys(opened).length) { set({ urls: { ...get().urls, ...opened } }); }
                if (broken.join() !== get().broken.join()) { set({ broken }); }
            };
            unlocking ??= run().finally(() => { unlocking = null; });
            return unlocking;
        },

        async add(manifestUrl, manifest) {
            if (!secrets) { throw new Error('GlideSecrets unavailable'); }
            const entry: InstalledAddon = {
                id: manifest.id,
                sealedUrl: await secrets.encrypt(manifestUrl),
                host: hostOf(manifestUrl),
                manifest,
                fetchedAt: Date.now(),
                enabled: true,
                hiddenRows: get().addons.find(a => a.id === manifest.id)?.hiddenRows ?? [],
            };
            const { addons, urls, broken } = get();
            const at = addons.findIndex(a => a.id === entry.id);
            set({ urls: { ...urls, [entry.id]: manifestUrl }, broken: broken.filter(b => b !== entry.id) });
            save({ addons: at < 0 ? [...addons, entry] : addons.map((a, i) => (i === at ? entry : a)) });
        },

        remove(id) {
            const urls = { ...get().urls };
            delete urls[id];
            set({ urls, broken: get().broken.filter(b => b !== id) });
            save({ addons: get().addons.filter(a => a.id !== id) });
        },

        move(id, toIndex) {
            const { addons } = get();
            const moved = moveAmong(addons, shownAddons(get()), id, toIndex);
            if (moved !== addons) { save({ addons: moved }); }
        },

        setEnabled: (id, enabled) => patchAddon(id, { enabled }),

        setRowHidden(id, rowKey, hidden) {
            const addon = get().addons.find(a => a.id === id);
            if (!addon) { return; }
            const rest = addon.hiddenRows.filter(k => k !== rowKey);
            patchAddon(id, { hiddenRows: hidden ? [...rest, rowKey] : rest });
        },

        setAllowAdult: allowAdult => save({ allowAdult }),
        setAutoNextSource: autoNextSource => save({ autoNextSource }),
        setDataSaver: dataSaver => save({ dataSaver }),
        setRecommendLanguage: recommendLanguage => save({ recommendLanguage }),
        setShowDiscover: showDiscover => save({ showDiscover }),

        updateManifest: (id, manifest) => patchAddon(id, { manifest, fetchedAt: Date.now() }),
    };
});

/** The addons Settings lists: adult ones are hidden (kept) while adult addons aren't allowed. */
export function shownAddons(s: Pick<AddonState, 'addons' | 'allowAdult'>): InstalledAddon[] {
    return s.allowAdult ? s.addons : s.addons.filter(a => !a.manifest.adult);
}

/**
 * `list` with `id` moved to `toIndex` of `shown` (a subset of it, same order): it lands next to
 * the shown addon now at that place, so hidden ones keep their place among the rest.
 * Returns `list` itself when nothing moves.
 */
export function moveAmong<T extends { id: string }>(list: T[], shown: T[], id: string, toIndex: number): T[] {
    const from = shown.findIndex(a => a.id === id);
    const to = Math.max(0, Math.min(toIndex, shown.length - 1));
    if (from < 0 || from === to) { return list; }
    const item = shown[from];
    const rest = list.filter(a => a.id !== id);
    rest.splice(rest.findIndex(a => a.id === shown[to].id) + (to > from ? 1 : 0), 0, item);
    return rest;
}

/** Addons to ask right now: on, allowed, link opened. User order. */
export function activeAddons(s: Pick<AddonState, 'addons' | 'urls' | 'allowAdult'> = useAddonStore.getState()): ActiveAddon[] {
    return s.addons.flatMap(a => {
        const url = s.urls[a.id];
        if (!a.enabled || !url || (a.manifest.adult && !s.allowAdult)) { return []; }
        return [{ id: a.id, base: baseOf(url), manifest: a.manifest, hiddenRows: a.hiddenRows }];
    });
}

/** `activeAddons` as a hook: null until the links are opened, then follows Settings as it changes. */
export function useActiveAddons(): ActiveAddon[] | null {
    const addons = useAddonStore(s => s.addons);
    const urls = useAddonStore(s => s.urls);
    const allowAdult = useAddonStore(s => s.allowAdult);
    const [unlocked, setUnlocked] = useState(false);
    useEffect(() => {
        const done = () => setUnlocked(true);
        useAddonStore.getState().unlock().then(done, done);
    }, []);
    return useMemo(() => (unlocked ? activeAddons({ addons, urls, allowAdult }) : null), [unlocked, addons, urls, allowAdult]);
}

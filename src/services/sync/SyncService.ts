// "Sync from device": one copy from Glide on the phone to Glide on the TV over the home network
// (docs/after-addons.md section 9). SyncModule.kt carries it, sealed with the QR code's key; what it
// holds is payload.ts, how it joins the TV's own is merge.ts. A link holds the key: never log one.
import { DeviceEventEmitter, NativeModules } from 'react-native';
import { SmbService as Smb, type SmbServer } from '@/services/SmbService';
import { shownAddons, useAddonStore } from '@/store/addonStore';
import { useAppStore } from '@/store/appStore';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';
import { trace } from '@/utils/trace';
import { mergeSaved, mergeShares, mergeWatched, needsPassword, newAddons } from './merge';
import { everything, readCopy, SYNC_VERSION, toText, type SyncAnswer, type SyncCopy } from './payload';

// Until the hook-up commit gives SmbService its saveAll; nothing opens this before then.
const SmbService = Smb as typeof Smb & { saveAll(servers: SmbServer[]): void };

const native = NativeModules.GlideSync as
    | {
          deviceName: string;
          start(hello: string): Promise<{ id: string; qr: string }>;
          stop(id: string): void;
          answer(text: string): void;
          takeLink(): Promise<string | null>;
          hello(link: string): Promise<string>;
          send(link: string, text: string): Promise<string>;
      }
    | undefined;

export const SYNC_AVAILABLE = !!native;

/** How long a code lasts; the native side holds to the same (SyncServer.LIFE_MS). */
export const CODE_MS = 5 * 60_000;

/** What the TV shows as added. A part that wasn't sent is absent. */
export interface SyncResult {
    addons?: number;
    watched?: number;
    saved?: number;
    shares?: { added: number; needsPassword: boolean };
    settings?: true;
}

/** Why the phone couldn't finish. `unreachable` covers an old or used code: the TV no longer listens. */
export type SendError = 'unreachable' | 'updatePhone' | 'updateTv' | 'failed';

// --- TV ------------------------------------------------------------------------------------------

/**
 * Shows a new code until `stop`; `page` is its QR code (PNG data URI). `onCopy` runs once a copy has
 * been handled: what was added, or why nothing was. The code is used up either way.
 */
export function showCode(onCopy: (r: SyncResult | 'update' | 'failed') => void): { page: Promise<string>; stop: () => void } {
    const sub = DeviceEventEmitter.addListener('GlideSyncReceived', async (text: string) => {
        const result = await receive(text);
        const answer: SyncAnswer = typeof result === 'string' ? result : 'saved';
        native!.answer(answer);
        trace('sync', `copy of ${text.length} chars: ${answer}`);
        onCopy(result);
    });
    const page = native!.start(JSON.stringify({ v: SYNC_VERSION, name: native!.deviceName }));
    return {
        page: page.then(p => p.qr),
        stop: () => {
            sub.remove();
            // Once it has started, or a code made late would stay open with nothing showing it. By id: the
            // next code may be up already.
            page.then(p => native!.stop(p.id), () => {});
        },
    };
}

async function receive(text: string): Promise<SyncResult | 'update' | 'failed'> {
    const copy = readCopy(text);
    if (copy === null) { return 'failed'; }
    if (copy === 'update') { return copy; }
    try {
        return await save(copy);
    } catch (e) {
        trace('sync', `save failed: ${(e as Error)?.name}`);
        return 'failed';
    }
}

/**
 * Saves all of a checked copy or none of it: each step leaves its way back, taken if a later one fails.
 * ponytail: the parts live in separate files on disk, so the app being killed within these few ms can
 * leave some of them saved. Nothing is lost, and sending again completes it.
 */
export async function save(copy: SyncCopy): Promise<SyncResult> {
    const result: SyncResult = {};
    const undo: (() => void)[] = [];
    try {
        if (copy.addons) {
            // First, as sealing the links is the step that can fail, and the only one that takes time.
            const fresh = newAddons(useAddonStore.getState().addons, copy.addons);
            for (const a of fresh) {
                undo.push(() => useAddonStore.getState().remove(a.manifest.id));
                await useAddonStore.getState().add(a.url, a.manifest);
                if (!a.enabled) { useAddonStore.getState().setEnabled(a.manifest.id, false); }
            }
            result.addons = fresh.length;
        }
        if (copy.shares) {
            const before = SmbService.servers();
            const { servers, added } = mergeShares(before, copy.shares);
            if (added.length) {
                undo.push(() => SmbService.saveAll(before));
                SmbService.saveAll(servers);
            }
            result.shares = { added: added.length, needsPassword: added.some(needsPassword) };
        }
        if (copy.watched || copy.saved) {
            const store = useVideoHistoryStore;
            const before = store.getState().history;
            const now = Date.now();
            const watched = mergeWatched(before, copy.watched ?? [], now);
            const saved = mergeSaved(watched.history, copy.saved ?? [], now);
            undo.push(() => { store.setState({ history: before }); store.getState().persistNow(); });
            store.setState({ history: saved.history });
            store.getState().persistNow();
            if (copy.watched) { result.watched = watched.changed; }
            if (copy.saved) { result.saved = saved.added; }
        }
        if (copy.settings) {
            const before = useAppStore.getState().settings;
            undo.push(() => useAppStore.setState({ settings: before }));
            useAppStore.getState().updateSettings(copy.settings);
            result.settings = true;
        }
        return result;
    } catch (e) {
        for (const back of undo.reverse()) {
            try { back(); } catch { /* the others still go back */ }
        }
        throw e;
    }
}

// --- Phone ---------------------------------------------------------------------------------------

/** Links the camera opens Glide with: the one that started it, then each new one. Returns unsubscribe. */
export function onSyncLink(handle: (link: string) => void): () => void {
    if (!native) { return () => {}; }
    let live = true;
    native.takeLink().then(link => { if (live && link) { handle(link); } }, () => {});
    const sub = DeviceEventEmitter.addListener('GlideSyncLink', handle);
    return () => { live = false; sub.remove(); };
}

const errorOf = (e: unknown): SendError => ((e as { code?: string } | null)?.code === 'newer' ? 'updatePhone' : 'unreachable');

/** The TV behind the code: its name, or why it can't be used. */
export async function findTv(link: string): Promise<{ name: string } | { error: SendError }> {
    try {
        const hello = JSON.parse(await native!.hello(link));
        if (hello.v < SYNC_VERSION) { return { error: 'updateTv' }; }
        return { name: String(hello.name || 'TV').slice(0, 60) };
    } catch (e) {
        return { error: errorOf(e) };
    }
}

/** Everything on this phone that can be copied. Addons whose link can't be opened, or that are hidden here, stay behind. */
export async function whatToSend(): Promise<Required<SyncCopy>> {
    await useAddonStore.getState().unlock();
    const { addons, allowAdult, urls } = useAddonStore.getState();
    return everything({
        addons: shownAddons({ addons, allowAdult }).filter(a => urls[a.id]).map(a => ({ url: urls[a.id], enabled: a.enabled, manifest: a.manifest })),
        history: [...useVideoHistoryStore.getState().history.values()],
        shares: SmbService.servers(),
        settings: useAppStore.getState().settings,
    });
}

/** Null once the TV has saved it. */
export async function sendCopy(link: string, copy: SyncCopy): Promise<SendError | null> {
    try {
        const answer = await native!.send(link, toText(copy)) as SyncAnswer;
        return answer === 'saved' ? null : answer === 'update' ? 'updateTv' : 'failed';
    } catch (e) {
        return errorOf(e);
    }
}

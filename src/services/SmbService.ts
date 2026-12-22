import { DeviceEventEmitter, NativeModules } from 'react-native';
import { trace } from '@/utils/trace';
import { createMMKV } from 'react-native-mmkv';

/** A share the user added. One login per host: native keys sessions by host. */
export interface SmbServer {
    host: string;
    share: string;
    /** Empty for guest. */
    user: string;
    domain: string;
    /** The password, sealed by GlideSmb.encrypt (AndroidKeyStore AES-GCM). Never stored in the clear. */
    secret: string;
    /** Copied from a phone, which never sends passwords (`addCopied`): signing in clears it. */
    needsPassword?: true;
}

/** A server found on the network. */
export interface SmbHost {
    host: string;
    name: string | null;
}

export interface SmbEntry {
    name: string;
    isDirectory: boolean;
    size: number;
}

const native = NativeModules.GlideSmb as
    | {
          encrypt(plain: string): Promise<string>;
          setServers(servers: SmbServer[]): Promise<string[]>;
          discover(): Promise<SmbHost[]>;
          listShares(host: string, user: string, password: string, domain: string): Promise<string[]>;
          list(uri: string): Promise<SmbEntry[]>;
          readText(uri: string): Promise<string>;
          servePhoneSignIn(host: string): Promise<{ url: string; qr: string }>;
          stopPhoneSignIn(): void;
      }
    | undefined;

const mmkv = createMMKV({ id: 'glide_smb_v1' });
const KEY = 'servers';

export const SMB_AVAILABLE = !!native;

/** One `[smb]` line when `p` settles: what, host only, ms, result. */
async function timed<T>(what: string, host: string, p: Promise<T>, n?: (r: T) => string): Promise<T> {
    const t0 = performance.now();
    const line = (end: string) => {
        const ms = Math.round(performance.now() - t0);
        trace('smb', `${what} ${host} ${ms} ms ${end}${ms > 1500 ? ' slow' : ''}`);
    };
    try {
        const r = await p;
        line(n ? n(r) : '');
        return r;
    } catch (e) {
        line(`error ${(e as { code?: string })?.code ?? String(e).slice(0, 80)}`);
        throw e;
    }
}
const hostOf = (uri: string) => /^smb:\/\/([^/]+)/.exec(uri)?.[1] ?? '?';

/** Android 17's local network permission is off (native `Smb.LocalNetworkDenied`): offer the app's settings. */
export const isLocalNetworkDenied = (e: unknown) => (e as { code?: string } | null)?.code === 'local-network';

export type SmbLogin = { host: string; user: string; password: string; domain: string };

let pushed: Promise<unknown> | null = null;

function save(servers: SmbServer[]) {
    mmkv.set(KEY, JSON.stringify(servers));
    pushed = native!.setServers(servers);
    return pushed;
}

export const SmbService = {
    servers(): SmbServer[] {
        try {
            return JSON.parse(mmkv.getString(KEY) ?? '[]');
        } catch {
            return [];
        }
    },

    /** `smb://host/share/a/b`, each part encoded. */
    uri(server: Pick<SmbServer, 'host' | 'share'>, ...path: string[]): string {
        return `smb://${server.host}/${[server.share, ...path].map(encodeURIComponent).join('/')}`;
    },

    /** Native holds logins in memory only, so they are handed over once per process before first use. */
    ready(): Promise<unknown> {
        return (pushed ??= timed('logins', '-', native!.setServers(SmbService.servers())));
    },

    /** Servers on the local network; takes about 3 s. */
    discover(): Promise<SmbHost[]> {
        return timed('discover', '-', native!.discover(), r => `${r.length} hosts`);
    },

    /** Signs in and lists the disk shares; empty when the server won't list them. */
    listShares(login: SmbLogin): Promise<string[]> {
        return timed('shares', login.host, native!.listShares(login.host, login.user, login.password, login.domain), r => `${r.length} shares`);
    },

    async list(uri: string): Promise<SmbEntry[]> {
        await SmbService.ready();
        return timed('list', hostOf(uri), native!.list(uri), r => `${r.length} entries`);
    },

    /** A sidecar subtitle file as text, up to 10 MB. */
    async readText(uri: string): Promise<string> {
        await SmbService.ready();
        return timed('read', hostOf(uri), native!.readText(uri), r => `${r.length} chars`);
    },

    /**
     * Signs in and lists the share before saving, so a typo fails here and not on first play.
     * A new login for a host replaces it on that host's other shares too.
     */
    async add(input: Omit<SmbServer, 'secret' | 'needsPassword'> & { password: string }): Promise<SmbServer> {
        const { password, ...rest } = input;
        const server: SmbServer = { ...rest, secret: password ? await native!.encrypt(password) : '' };
        const old = SmbService.servers();
        const next = [
            ...old.filter(s => !(s.host === server.host && s.share === server.share))
                .map(s => (s.host === server.host ? { ...s, user: server.user, domain: server.domain, secret: server.secret, needsPassword: undefined } : s)),
            server,
        ];
        await native!.setServers(next);
        try {
            await timed('connect', server.host, native!.list(SmbService.uri(server)), r => `${r.length} entries`);
        } catch (e) {
            pushed = native!.setServers(old);
            throw e;
        }
        await save(next);
        return server;
    },

    /**
     * Saves shares copied from a phone ("Sync from device") as they are, without signing in: they may
     * still need their password. Those already here are never touched. Every other share comes through `add`.
     */
    addCopied(shares: SmbServer[]) {
        const old = SmbService.servers();
        const isHere = (s: SmbServer) => old.some(o => o.host === s.host && o.share === s.share);
        return save([...old, ...shares.filter(s => !isHere(s))]);
    },

    remove(server: SmbServer) {
        return save(SmbService.servers().filter(s => !(s.host === server.host && s.share === server.share)));
    },

    /**
     * Serves a sign-in page on the LAN for `host` (empty: the phone types the IP) until `stop`.
     * `page`: its URL and a QR code of it (PNG data URI). `onLogin` gets each form the phone sends.
     */
    servePhoneSignIn(host: string, onLogin: (login: SmbLogin) => void) {
        const sub = DeviceEventEmitter.addListener('GlideSmbPhoneLogin', onLogin);
        const page = native!.servePhoneSignIn(host);
        const stop = () => {
            sub.remove();
            page.finally(() => native!.stopPhoneSignIn()).catch(() => {});
        };
        return { page, stop };
    },
};

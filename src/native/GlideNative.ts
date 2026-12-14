import { NativeEventEmitter, NativeModules } from 'react-native';
import { sharedAddonLink } from '@/services/addons/url';

/** Build info from GlideNativeModule.kt. */
const native = NativeModules.GlideNative as
    | {
          apiLevel?: number;
          lowMemory?: boolean;
          clock24?: boolean;
          videoCaps?: () => VideoCaps;
          versionName?: string;
          versionCode?: number;
          env?: string;
          setCrashReportsEnabled: (enabled: boolean) => void;
          takeSharedText?: () => Promise<string | null>;
          readClipboard?: () => Promise<string | null>;
          network?: () => Network;
          servePhoneLink?: () => Promise<PhonePage>;
          stopPhoneLink?: () => void;
      }
    | undefined;

/** A page on the LAN a phone fills in for the TV: its address and a QR code of it (PNG data URI). */
export interface PhonePage { url: string; qr: string }

/**
 * TV: serves the page a phone sends an addon link from (docs/addons.md S10) until `stop`;
 * `onLink` gets each link sent. Null on an APK without it (API level < 31).
 */
export function servePhoneLink(onLink: (link: string) => void): { page: Promise<PhonePage>; stop: () => void } | null {
    const serve = native?.servePhoneLink;
    if (!serve) { return null; }
    const sub = new NativeEventEmitter(NativeModules.GlideNative).addListener('GlidePhoneLink', (link: unknown) => {
        if (typeof link === 'string' && link.trim()) { onLink(link.trim()); }
    });
    const page = serve();
    const stop = () => {
        sub.remove();
        page.finally(() => native?.stopPhoneLink?.()).catch(() => {});
    };
    return { page, stop };
}

/** The clipboard's text, or null. Android only lets the app on screen read it. */
export function readClipboard(): Promise<string | null> {
    return native?.readClipboard?.().catch(() => null) ?? Promise.resolve(null);
}

/** The APK's native API level, shown in Settings > Version. */
export const NATIVE_API_LEVEL: number = native?.apiLevel ?? 1;

/** The device clock shows 24-hour time ("22:41", not "10:41 PM"). */
export const CLOCK_24: boolean = native?.clock24 ?? true;

/** Low-memory mode (≤ 1.5 GB RAM): lighter caches and motion. Decided natively once per launch. */
export const LOW_MEMORY: boolean = native?.lowMemory ?? false;

/**
 * What the device plays well: per codec the tallest picture its hardware decodes (0: none), a Dolby
 * Vision decoder, an HDR screen. Null on an APK too old to say.
 */
export interface VideoCaps {
    avc: number; hevc: number; vp9: number; av1: number; dv: boolean; hdr: boolean;
    /** Panel height, pixels (0 or missing: unknown). */ screen?: number;
    /** Tallest 10-bit picture (HEVC Main10, H.264 High10) in hardware; missing on an APK too old to say. */ hevc10?: number; avc10?: number;
}
let caps: VideoCaps | null | undefined;
export function videoCaps(): VideoCaps | null {
    if (caps === undefined) caps = native?.videoCaps?.() ?? null;
    return caps;
}

/** The connection now; `metered`: Android counts it as paid-for data (mobile data, a hotspot). */
export interface Network { kind: 'wifi' | 'mobile' | 'wired' | 'other' | 'none'; metered: boolean }

/** The connection right now. An APK too old to say (API level < 36): unknown, not paid for. */
export function network(): Network {
    try {
        return native?.network?.() ?? { kind: 'other', metered: false };
    } catch {
        return { kind: 'other', metered: false };
    }
}

/** Calls `handle` with the new connection when it changes (Wi-Fi ↔ mobile data). Returns unsubscribe. */
export function onNetworkChange(handle: (net: Network) => void): () => void {
    if (!native?.network) { return () => {}; }
    const sub = new NativeEventEmitter(NativeModules.GlideNative).addListener('GlideNetwork', (net: unknown) => handle(net as Network));
    return () => sub.remove();
}

/** The APK's version name (`3.2.1`). */
export const APP_VERSION: string = native?.versionName ?? '';

/**
 * Build-time strings from .env (API keys, endpoints), baked into the APK by
 * android/app/build.gradle.
 */
export const BUILD_ENV: Partial<Record<string, string>> = JSON.parse(native?.env ?? '{}');

/** Turns ACRA's crash dialog on or off (android/.../CrashReports.kt). */
export function setCrashReportsEnabled(enabled: boolean): void {
    native?.setCrashReportsEnabled(enabled);
}

/**
 * Addon links shared to Glide from another app (docs/addons.md 9.2a): the one that started the
 * app, then each one shared while it runs. Other shared text is ignored. Returns unsubscribe.
 */
export function onSharedAddonLink(handle: (link: string) => void): () => void {
    if (!native?.takeSharedText) { return () => {}; }
    const pass = (text: unknown) => {
        const link = typeof text === 'string' ? sharedAddonLink(text) : undefined;
        if (link) { handle(link); }
    };
    native.takeSharedText().then(pass, () => {});
    const sub = new NativeEventEmitter(NativeModules.GlideNative).addListener('GlideSharedText', pass);
    return () => sub.remove();
}

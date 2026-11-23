import { NativeEventEmitter, NativeModules } from 'react-native';
import { sharedAddonLink } from '@/services/addons/url';

/** Build info from GlideNativeModule.kt. */
const native = NativeModules.GlideNative as
    | {
          apiLevel?: number;
          versionName?: string;
          versionCode?: number;
          env?: string;
          setCrashReportsEnabled: (enabled: boolean) => void;
          takeSharedText?: () => Promise<string | null>;
          readClipboard?: () => Promise<string | null>;
      }
    | undefined;

/** The clipboard's text, or null. Android only lets the app on screen read it. */
export function readClipboard(): Promise<string | null> {
    return native?.readClipboard?.().catch(() => null) ?? Promise.resolve(null);
}

/** The APK's native API level, shown in Settings > Version. */
export const NATIVE_API_LEVEL: number = native?.apiLevel ?? 1;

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

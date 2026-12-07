import { IS_TV } from '@/utils/tv';

/**
 * Media3 error code names, grouped into what a person can act on. `server`: the share's host,
 * for a video on a network share. `sourceApp`: the app that sent the video. `addon`: an addon
 * play, where the answer is nearly always another source (docs/ux-overhaul.md §6). `at`: where the
 * video stopped ("4:53"), for continuing in the sending app.
 */
export function describePlayerError(code: string, server?: string, sourceApp?: string, addon?: { format?: string }, at?: string): { title: string; body: string } {
    if (addon) {
        const said = addonError(code, addon.format);
        if (said) { return said; }
    }
    // A link served by another app on this device (Stremio) whose app has stopped.
    if (code === 'SOURCE_APP_STOPPED') {
        // The board's words: "Stremio closed", "Open Stremio again to continue watching from 4:53."
        const from = at ? ` from ${at}` : '';
        return sourceApp
            ? { title: `${sourceApp} closed`, body: `Open ${sourceApp} again to continue watching${from}.` }
            : { title: 'The app that sent this video closed', body: `Open it again to continue watching${from}.` };
    }
    if (code === 'addon_not_ready') {
        return { title: "This source isn't ready yet", body: 'Its service is still preparing the video. Choose another source or try again later.' };
    }
    if (/LOCAL_NETWORK_DENIED/.test(code)) {
        return { title: 'Allow nearby devices', body: 'Glide needs it to reach computers on your network. Turn it on in app settings.' };
    }
    if (server && /NETWORK|TIMEOUT/.test(code)) {
        return { title: `Can't reach ${server}`, body: 'Check that the computer is on and on the same network.' };
    }
    if (/FILE_NOT_FOUND/.test(code)) {
        return { title: 'File not found', body: 'It may have been moved, renamed or deleted.' };
    }
    if (/NO_PERMISSION/.test(code)) {
        return { title: "Can't open this file", body: 'Glide does not have permission to read it.' };
    }
    if (/NETWORK|HTTP|TIMEOUT|CLEARTEXT/.test(code)) {
        return { title: "Can't reach the video", body: 'Check your connection and try again.' };
    }
    if (/MALFORMED/.test(code)) {
        return { title: 'This file looks damaged', body: 'Part of it could not be read. It may be incomplete.' };
    }
    if (/AUDIO_UNSUPPORTED/.test(code)) {
        return { title: "Can't play this video's sound", body: 'Its audio format is not supported. Retry plays the picture without sound.' };
    }
    if (/UNSUPPORTED|EXCEEDS_CAPABILITIES|DECODER|DECODING/.test(code)) {
        return { title: "Your device can't play this video", body: 'Its format or picture size is more than this device can handle.' };
    }
    if (/AUDIO_TRACK/.test(code)) {
        return { title: "Sound couldn't start", body: 'Another app may be holding the audio output.' };
    }
    if (/DRM/.test(code)) {
        return { title: 'This video is protected', body: 'Glide cannot play copy-protected files.' };
    }
    return { title: "This video couldn't be played", body: 'Something went wrong while playing it.' };
}

/** GL failures from colour enhancement: recoverable by switching it off. */
export const isEnhancementError = (code: string) => /VIDEO_FRAME_PROCESS/.test(code);

/** An addon source's failure in plain words, each ending in what to do; undefined: the general wording fits. */
function addonError(code: string, format?: string): { title: string; body: string } | undefined {
    if (code === 'addon_not_ready') {
        return { title: 'Source not ready', body: "It's still being prepared. Try again later or choose another source." };
    }
    // These say what to do already.
    if (/SOURCE_APP_STOPPED|LOCAL_NETWORK_DENIED|AUDIO|DRM|NO_PERMISSION/.test(code)) { return undefined; }
    // The board's words (§12.8 page 5).
    if (/UNSUPPORTED|EXCEEDS_CAPABILITIES|DECODER|DECODING/.test(code)) {
        return { title: 'Format not supported', body: `This ${IS_TV ? 'TV' : 'phone'} can't play ${format ? `${format} ` : 'this '}video.` };
    }
    if (/BAD_HTTP_STATUS|FILE_NOT_FOUND/.test(code)) {
        return { title: 'Source unavailable', body: 'The link has expired or was removed.' };
    }
    if (/TIMEOUT|addon_no_data/.test(code)) {
        return { title: 'Source not responding', body: 'Try again or choose another source.' };
    }
    if (/NETWORK|HTTP|CLEARTEXT/.test(code)) {
        return { title: "Can't connect", body: 'Check your internet connection.' };
    }
    if (/MALFORMED/.test(code)) {
        return { title: 'File damaged', body: "Part of this file can't be read." };
    }
    return { title: "Can't play this source", body: '' };
}

/** Whether pressing Retry can change anything: not for a format, a broken copy, a dead link or a placeholder. */
export const retryHelps = (code: string) =>
    /AUDIO_UNSUPPORTED/.test(code) || !/UNSUPPORTED|EXCEEDS_CAPABILITIES|DECODER|DECODING|MALFORMED|DRM|FILE_NOT_FOUND|BAD_HTTP_STATUS|NO_PERMISSION|addon_not_ready|source_no_ranges/.test(code);

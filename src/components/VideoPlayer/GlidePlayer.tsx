/**
 * The native video player.
 *
 * Replaces the legacy player bridge. Everything the old engine needed and ExoPlayer does not is
 * gone: init options, decoder mode, media options, `initType`, network/asset classification,
 * forced aspect ratios and the subtitle-slave path. What is left is the props the native
 * view actually implements.
 */

import React, { forwardRef, useCallback, useImperativeHandle, useRef } from 'react';
import {
    Image,
    NativeModules,
    StyleSheet,
    requireNativeComponent,
    UIManager,
    findNodeHandle,
    ViewProps,
    NativeSyntheticEvent,
    ViewStyle,
    StyleProp,
} from 'react-native';
import type { HapticPreset } from '@/types';

const NATIVE_NAME = 'RCTGlidePlayer';

interface NativeProps {
    [key: string]: any;
}

/** A subtitle cue for haptics, in milliseconds. */
export type HapticCue = { startMs: number; endMs: number; text: string };

const RCTGlidePlayer = requireNativeComponent<NativeProps>(
    NATIVE_NAME,
) as unknown as React.ComponentType<NativeProps>;

export type PlayerResizeMode =
    | 'fill' | 'contain' | 'cover' | 'none' | 'scale-down' | 'stretch' | 'best-fit';

export interface PlayerSource {
    uri?: string;
    /** Seconds. Native opens the media at this offset, so resume needs no seek. */
    startTime?: number;
    [key: string]: any;
}

export interface GlidePlayerRef {
    /** Seconds. A command, so repeating the same target still seeks. */
    seek: (seconds: number) => void;
    /** Seconds. Cheap keyframe seek for live scrubbing. */
    previewSeek: (seconds: number) => void;
    /** Play or pause now. The `paused` prop says the same once the screen has redrawn (0.4-0.6 s on a TV). */
    setPaused: (paused: boolean) => void;
    stopPlayer: () => void;
    enterPictureInPicture: () => void;
    /** 100..200. Above 100 is gain on top of a maxed system stream; set imperatively so gestures stay smooth. */
    setVolume: (percent: number) => void;
}

interface GlidePlayerProps extends ViewProps {
    source: PlayerSource;
    paused?: boolean;
    rate?: number;
    muted?: boolean;
    repeat?: boolean;
    resizeMode?: PlayerResizeMode;
    playInBackground?: boolean;
    pipEnabled?: boolean;
    /** Enables the PiP window's previous/next buttons. Level 13+; older APKs ignore them. */
    pipHasPrevious?: boolean;
    pipHasNext?: boolean;
    audioTrack?: number;
    /** Language code tried first when the media opens (the previous episode's). */
    preferredAudioLanguage?: string;
    /** Ordinal among subtitle streams, or -1. Bitmap (PGS/VobSub) subtitles only. */
    textTrack?: number;
    title?: string;
    artist?: string;
    audioEqualizer?: number[];
    /** Quieter action, clearer voices: dialogue-first downmix and compression. */
    volumeLeveler?: boolean;
    /** Milliseconds; positive plays the audio later. */
    audioDelay?: number;
    /** Play the cached haptic track for this video in step with it. */
    haptics?: boolean;
    /** A subtitle's tagged cues ([explosion], ♪), if it has any: the Director reads them as sound labels. */
    hapticCues?: HapticCue[];
    /** How few moments are felt and how far they stand out; live. */
    hapticPreset?: HapticPreset;
    /** 0..1, how strong the loud moments are; live. */
    hapticStrength?: number;
    videoEnhancement?: boolean;
    /** 0..1.5, 1 = the tuned look. Live; only the toggle re-opens the media. */
    videoEnhancementStrength?: number;
    style?: StyleProp<ViewStyle>;

    onLoad?: (event: any) => void;
    onProgress?: (event: any) => void;
    onEnd?: (event: any) => void;
    onError?: (event: any) => void;
    onBuffering?: (event: any) => void;
    onPlaying?: (event: any) => void;
    onPaused?: (event: any) => void;
    onStopped?: (event: any) => void;
    onSeek?: (event: any) => void;
    onLoadStart?: (event: any) => void;
    onCues?: (event: any) => void;
    /** A stream's built-in text subtitles with their real times, in batches: { cues: [{ track, start, end, text }] } (seconds). */
    onSubtitleCues?: (event: { cues: Array<{ track: number; start: number; end: number; text: string }> }) => void;
    /** Where the end credits start, { start } in ms: from a chapter or the frames. */
    onCredits?: (event: { start: number }) => void;
    /** The PiP window's previous/next buttons. */
    onPipPrevious?: () => void;
    onPipNext?: () => void;
}

const GlidePlayer = forwardRef<GlidePlayerRef, GlidePlayerProps>((props, ref) => {
    const nativeRef = useRef<any>(null);

    const setNativeProps = useCallback((nativeProps: any) => {
        nativeRef.current?.setNativeProps(nativeProps);
    }, []);

    const dispatchCommand = useCallback((command: string, args: unknown[] = []) => {
        if (!nativeRef.current) { return; }
        const handle = findNodeHandle(nativeRef.current);
        if (handle == null) { return; }
        // By name; the typings say number, but the runtime takes a string too.
        UIManager.dispatchViewManagerCommand(handle, command as unknown as number, args);
    }, []);

    useImperativeHandle(ref, () => ({
        seek: (seconds: number) => dispatchCommand('seek', [Math.round(seconds * 1000)]),
        previewSeek: (seconds: number) => dispatchCommand('previewSeek', [Math.round(seconds * 1000)]),
        setVolume: (percent: number) => setNativeProps({ volumeBoost: Math.round(percent) }),
        // Through a module, not a view command: React holds those until the redraw they were sent with is done.
        setPaused: (paused: boolean) => {
            const handle = findNodeHandle(nativeRef.current);
            if (handle != null) { NativeModules.GlideNative?.setPlayerPaused(handle, paused); }
        },
        stopPlayer: () => dispatchCommand('stopPlayer'),
        enterPictureInPicture: () => dispatchCommand('enterPictureInPicture'),
    }), [setNativeProps, dispatchCommand]);

    const unwrap = (handler?: (e: any) => void) =>
        (event: NativeSyntheticEvent<any>) => handler?.(event.nativeEvent);

    const resolved = (Image.resolveAssetSource(props.source) as PlayerSource | null) || {};
    let uri = resolved.uri || '';
    if (uri.match(/^\//)) {
        uri = `file://${uri}`;
    }

    const {
        onLoad, onProgress, onEnd, onError, onBuffering, onPlaying, onPaused, onStopped,
        onSeek, onLoadStart, onCues, onSubtitleCues, onCredits, onPipPrevious, onPipNext, source: _source, ...forwarded
    } = props;

    return (
        <RCTGlidePlayer
            ref={nativeRef}
            {...forwarded}
            style={[styles.base, props.style]}
            source={{ ...resolved, uri }}
            progressUpdateInterval={onProgress ? 250 : 0}
            onVideoLoadStart={unwrap(onLoadStart)}
            onVideoLoad={unwrap(onLoad)}
            onVideoProgress={unwrap(onProgress)}
            onVideoEnd={unwrap(onEnd)}
            onVideoError={unwrap(onError)}
            onVideoBuffering={unwrap(onBuffering)}
            onVideoPlaying={unwrap(onPlaying)}
            onVideoPaused={unwrap(onPaused)}
            onVideoStopped={unwrap(onStopped)}
            onVideoSeek={unwrap(onSeek)}
            onCues={unwrap(onCues)}
            onSubtitleCues={unwrap(onSubtitleCues)}
            onCredits={unwrap(onCredits)}
            onPipPrevious={unwrap(onPipPrevious)}
            onPipNext={unwrap(onPipNext)}
        />
    );
});

GlidePlayer.displayName = 'GlidePlayer';

const styles = StyleSheet.create({
    base: { overflow: 'hidden' },
});

export default GlidePlayer;

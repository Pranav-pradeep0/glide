// The player's messages as the design board draws them (docs/ux-overhaul.md §12.8 page 2): the
// loading and resuming screen, the failed-start countdown, the frequent-buffering card and the
// resumed card. The error card is PlayerErrorCard.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Image, StyleSheet, Text, View, findNodeHandle, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, runOnJS, useAnimatedProps, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import Feather from '@react-native-vector-icons/feather';
import { Button, Gradient, IconButton } from '@/components/ui';
import { useTvFocusScope, useTvFront } from '@/hooks/video-player/useTvRemote';
import { metrics, motion, playerTheme, type } from '@/theme/theme';
import { trace } from '@/utils/trace';
import { IS_TV } from '@/utils/tv';

const { colors } = playerTheme;
const fs = metrics.playerFontScale;

/** The board's card: dark glass with a hairline edge. */
const RESUMED_W = IS_TV ? 380 : 320;

export const cardStyle = {
    backgroundColor: 'rgba(22, 22, 25, 0.94)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.12)',
} as const;

/** "Taking longer than expected" shows after this long without a picture. */
export const SLOW_MS = 8000;

/** True once `ms` have passed while `on` holds; false again when it stops. */
export function useAfter(on: boolean, ms: number): boolean {
    // Each wait is its own object, so an old one's end never counts for the next. Clearing a flag when
    // it stopped redrew the whole player a second time as the picture came (~400 ms on a TV).
    const wait = useMemo(() => ({ on, ms }), [on, ms]);
    const [passed, setPassed] = useState<object | null>(null);
    useEffect(() => {
        if (!wait.on) { return; }
        const id = setTimeout(() => setPassed(wait), wait.ms);
        return () => clearTimeout(id);
    }, [wait]);
    return on && passed === wait;
}

/** The film's picture, never plain black: to the right with the left darkened (waiting), or dimmed all over. */
export function Backdrop({ uri, kind }: { uri?: string; kind: 'side' | 'dim' | 'blur' }) {
    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {!!uri && (
                <Image
                    source={{ uri }}
                    style={kind === 'side' ? styles.sidePicture : StyleSheet.absoluteFill}
                    resizeMode="cover"
                    blurRadius={kind === 'blur' ? 6 : undefined}
                />
            )}
            {kind === 'side' ? (
                <>
                    <Gradient horizontal colors={['#000000', '#000000', 'rgba(0,0,0,0.85)', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.15)']} locations={[0, 0.19, 0.32, 0.62, 1]} style={StyleSheet.absoluteFill} />
                    <Gradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)', '#000000']} locations={[0.52, 0.78, 1]} style={StyleSheet.absoluteFill} />
                </>
            ) : (
                <View style={[StyleSheet.absoluteFill, kind === 'blur' ? styles.dimBlur : styles.dim]} />
            )}
        </View>
    );
}

interface WaitingProps {
    picture?: string;
    title: string;
    /** Loading: "1080p · Torrentio". */
    source?: string;
    /** Resuming: "S1 E2 · Elephants Dream · 4:53" and how far in (0..1). */
    resuming?: { line: string; progress?: number };
    /** After [SLOW_MS]: "Taking longer than expected" with All sources (addon plays). */
    slow: boolean;
    onAllSources?: () => void;
    onCancel?: () => void;
    /** Already showing a moment ago (an addon play): no fade in. */
    instant?: boolean;
    /** Resuming last time's copy, which failed or stalled: asks to switch in the spinner's place.
     *  `next` names the source as the list does ("1080p · Flix-Streams Free · 12.6 GB"). */
    ask?: { next: string; onYes: () => void; onSources: () => void };
    /** True once the picture is ready: fades out on the UI thread at once, before the player redraws. */
    hidden?: SharedValue<boolean>;
}

/**
 * While a video loads: the film's picture with its title and what is loading (or, resuming, where
 * it resumes), never black. Touches pass through to the video, so the controls still come up.
 */
export function WaitingScreen({ picture, title, source, resuming, slow, onAllSources, onCancel, instant, ask, hidden }: WaitingProps) {
    const ref = useRef<HostInstance>(null);
    const cancelRef = useRef<HostInstance>(null);
    // TV: the remote goes to its buttons while it shows (Back is the screen's); asking, the X too.
    // Focus starts on Cancel, not the whole screen: the screen as start once ping-ponged focus
    // between Cancel and a line of text until Android closed the app (2026-12-15).
    useTvFocusScope(ref, IS_TV && (!!onCancel || (slow && !!onAllSources) || !!ask), cancelRef);
    useEffect(() => { if (ask) { AccessibilityInfo.announceForAccessibility(`Previously selected source doesn't work. Switch to ${ask.next}?`); } }, [ask?.next]); // eslint-disable-line react-hooks/exhaustive-deps
    // Loading and Resuming are the same screen with a different first word, so one turns into the
    // other without anything moving. Phone: the title sits at the centre and the rest hangs off it.
    const top = <Text maxFontSizeMultiplier={fs} style={[type.caption, styles.secondary, styles.waitText]}>{resuming ? 'Resuming' : 'Loading'}</Text>;
    const line = resuming?.line ?? source;
    const rest = (
        <>
            {!!line && <Text maxFontSizeMultiplier={fs} style={[type.body, styles.secondary, styles.waitText]} numberOfLines={1}>{line}</Text>}
            {resuming?.progress !== undefined && (
                <View style={styles.bar}><View style={[styles.barFill, { width: `${Math.round(Math.min(1, resuming.progress) * 100)}%` }]} /></View>
            )}
            {ask ? (
                // The board's "Resume: when the last source fails": the question takes the spinner's row.
                <View accessibilityRole="alert" style={[styles.ask, styles.rowGap]} pointerEvents="box-none">
                    <Text maxFontSizeMultiplier={fs} style={[type.body, styles.secondary, styles.waitText]}>Previously selected source doesn't work.</Text>
                    <Text maxFontSizeMultiplier={fs} style={[type.heading, styles.text, styles.waitText]} numberOfLines={2}>Switch to {ask.next}?</Text>
                    <View style={[styles.row, styles.askButtons]} pointerEvents="box-none">
                        <Button label="Yes" icon="play" variant="primary" onPress={ask.onYes} preferFocus onPlayer />
                        <Button label="Sources" icon="list" variant="ghost" onPress={ask.onSources} onPlayer />
                    </View>
                </View>
            ) : (
                <View style={[styles.row, styles.rowGap]} pointerEvents="box-none">
                    <ActivityIndicator size="small" color={colors.text} />
                    {onCancel && <View ref={cancelRef} collapsable={false}><Button label="Cancel" onPress={onCancel} onPlayer /></View>}
                </View>
            )}
            {!ask && slow && onAllSources && (
                <View style={[styles.row, styles.rowGap]} pointerEvents="box-none">
                    <Text maxFontSizeMultiplier={fs} style={[type.body, styles.secondary]}>Taking longer than expected</Text>
                    <Button label="All sources" onPress={onAllSources} onPlayer />
                </View>
            )}
        </>
    );
    const titleText = <Text maxFontSizeMultiplier={fs} style={[styles.bigTitle, styles.text, styles.waitText]} numberOfLines={2}>{title}</Text>;
    // Phone: the slow row hangs below the rest, so the block glides up by its height to keep it off the bottom edge.
    const lifted = useSharedValue(0);
    useEffect(() => { lifted.value = withTiming(!IS_TV && slow && onAllSources && !ask ? -SLOW_LIFT : 0, { duration: 280, easing: Easing.out(Easing.cubic) }); }, [slow, onAllSources, ask, lifted]);
    const lift = useAnimatedStyle(() => ({ transform: [{ translateY: lifted.value }] }));
    // Inside the root, so the root's own fade out (exiting) starts from nothing shown, not from full.
    const hideStyle = useAnimatedStyle(() => ({ opacity: withTiming(hidden?.value ? 0 : 1, { duration: motion.fadeOut }) }));
    return (
        <Animated.View ref={ref} collapsable={false} entering={instant ? undefined : FadeIn.duration(motion.fadeIn)} exiting={coverOut} style={styles.under} pointerEvents="box-none">
            <Animated.View style={[StyleSheet.absoluteFill, hideStyle]} pointerEvents="box-none">
                <Backdrop uri={picture} kind={IS_TV ? 'side' : 'dim'} />
                <Animated.View style={[styles.waitBlock, lift]} pointerEvents="box-none">
                    {IS_TV ? <>{top}{titleText}{rest}</> : (
                        <>
                            <View style={styles.above} pointerEvents="box-none">{top}</View>
                            {titleText}
                            <View style={styles.below} pointerEvents="box-none">{rest}</View>
                        </>
                    )}
                </Animated.View>
                {ask && <IconButton icon="x" color={colors.text} onPress={ask.onSources} accessibilityLabel="Close" onPlayer style={styles.askClose} />}
            </Animated.View>
        </Animated.View>
    );
}

// Logs when the loading screen has really left (UI-thread clock): the picture must show with the sound.
const coverGone = (at: number) => trace('play', `loading screen gone (UI ${Math.round(Date.now() - at)}ms ago)`);
const coverOut = FadeOut.duration(motion.fadeOut).withCallback(() => { 'worklet'; runOnJS(coverGone)(Date.now()); });

/** The slow row's height plus its gap (a 40 dp button row and 8 dp). */
const SLOW_LIFT = 48;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** A ring that drains over `seconds` with the count inside (a source that failed to start). */
function CountdownRing({ seconds, total }: { seconds: number; total: number }) {
    const size = IS_TV ? 56 : 48;
    const r = size / 2 - 2;
    const c = 2 * Math.PI * r;
    const left = useSharedValue(1);
    useEffect(() => {
        left.value = 1;
        left.value = withTiming(0, { duration: total * 1000, easing: Easing.linear });
    }, [total, left]);
    const ringProps = useAnimatedProps(() => ({ strokeDashoffset: c * (1 - left.value) }));
    return (
        <View style={[styles.ring, { width: size, height: size }]}>
            <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
                <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.2)" strokeWidth={3} fill="none" />
                <AnimatedCircle
                    cx={size / 2} cy={size / 2} r={r} stroke={colors.text} strokeWidth={3} strokeLinecap="round" fill="none"
                    strokeDasharray={c} animatedProps={ringProps} transform={`rotate(-90 ${size / 2} ${size / 2})`}
                />
            </Svg>
            <Text maxFontSizeMultiplier={fs} style={[type.heading, styles.text, styles.bold]}>{seconds}</Text>
        </View>
    );
}

interface SwitchingProps {
    picture?: string;
    title: string;
    heading: string;
    detail: string;
    /** Counting down to the next source; none: it waits for Play next. */
    secondsLeft?: number;
    total: number;
    onPlayNext: () => void;
    onAllSources: () => void;
}

/** A source failed to start: what happened, the countdown, Play next (the remote starts there) and All sources. */
export function SwitchingScreen({ picture, title, heading, detail, secondsLeft, total, onPlayNext, onAllSources }: SwitchingProps) {
    const ref = useRef<HostInstance>(null);
    useTvFocusScope(ref, true);
    useEffect(() => { AccessibilityInfo.announceForAccessibility(`${heading}. ${detail}`); }, [heading, detail]);
    // The loading screen's own layout, words swapped (owner, 2026-12-09): the heading takes "Resuming"'s
    // place, the title stays where it was, the detail is its line, and the countdown and buttons sit
    // in the spinner's row. Nothing moves when loading turns into this.
    const top = <Text maxFontSizeMultiplier={fs} style={[type.caption, styles.text, styles.waitText, styles.bold]}>{heading}</Text>;
    const titleText = <Text maxFontSizeMultiplier={fs} style={[styles.bigTitle, styles.text, styles.waitText]} numberOfLines={2}>{title}</Text>;
    const rest = (
        <>
            <Text maxFontSizeMultiplier={fs} style={[type.body, styles.secondary, styles.waitText]} numberOfLines={1}>{detail}</Text>
            <View style={[styles.row, styles.rowGap]} pointerEvents="box-none">
                {secondsLeft !== undefined && <CountdownRing seconds={secondsLeft} total={total} />}
                <Button label="Play next" variant="primary" onPress={onPlayNext} onPlayer />
                <Button label="All sources" onPress={onAllSources} onPlayer />
            </View>
        </>
    );
    return (
        <Animated.View entering={FadeIn.duration(motion.fadeIn)} exiting={FadeOut.duration(motion.fadeOut)} style={[styles.full, styles.solid]}>
            <Backdrop uri={picture} kind={IS_TV ? 'side' : 'dim'} />
            <View ref={ref} collapsable={false} style={styles.waitBlock} pointerEvents="box-none">
                {IS_TV ? <>{top}{titleText}{rest}</> : (
                    <>
                        <View style={styles.above} pointerEvents="box-none">{top}</View>
                        {titleText}
                        <View style={styles.below} pointerEvents="box-none">{rest}</View>
                    </>
                )}
            </View>
        </Animated.View>
    );
}

/** A line along a card's edge that drains over `ms` (how long the card stays); full while `held`. */
function DrainLine({ ms, held, edge }: { ms: number; held?: boolean; edge: 'top' | 'bottom' }) {
    const left = useSharedValue(1);
    useEffect(() => {
        if (held) { left.value = 1; return; }
        left.value = 1;
        left.value = withTiming(0, { duration: ms, easing: Easing.linear });
    }, [ms, held, left]);
    const fill = useAnimatedStyle(() => ({ width: `${left.value * 100}%` }));
    return (
        <View style={[styles.drain, edge === 'top' ? styles.top : styles.bottom]}>
            <Animated.View style={[styles.drainFill, fill]} />
        </View>
    );
}

interface BufferingProps {
    /** A smoother source to switch to: "720p", "Torrentio · 650 MB". None: All sources instead. */
    smoother?: { quality: string; line: string; onSwitch: () => void };
    onAllSources: () => void;
    onKeepWatching: () => void;
    /** How long it stays, for the line along its top. */
    ms: number;
    bottom: number;
    right: number;
}

/** Frequent buffering, bottom right: a smoother source named, switched to in one press. */
export function BufferingCard({ smoother, onAllSources, onKeepWatching, ms, bottom, right }: BufferingProps) {
    const ref = useRef<HostInstance>(null);
    useTvFocusScope(ref, true);
    useEffect(() => { AccessibilityInfo.announceForAccessibility('Frequent buffering. This source is slower than the video needs.'); }, []);
    return (
        <Animated.View
            ref={ref}
            collapsable={false}
            entering={FadeIn.duration(motion.fadeIn)}
            exiting={FadeOut.duration(motion.fadeOut)}
            style={[styles.card, cardStyle, styles.bufferCard, { bottom: bottom + metrics.space.lg, right: right + metrics.gutter }]}
        >
            <DrainLine ms={ms} edge="top" />
            <View style={styles.headRow}>
                <View style={styles.iconDot}><Feather name="activity" size={20} color={colors.text} /></View>
                <View style={styles.flex}>
                    <Text maxFontSizeMultiplier={fs} style={[type.row, styles.text, styles.semibold]}>Frequent buffering</Text>
                    <Text maxFontSizeMultiplier={fs} style={[type.caption, styles.secondary]}>This source is slower than the video needs.</Text>
                </View>
            </View>
            {smoother && (
                <View style={styles.option}>
                    <Text maxFontSizeMultiplier={fs} style={[type.caption, styles.tertiary]}>Smoother option</Text>
                    <View style={styles.optionLine}>
                        <Text maxFontSizeMultiplier={fs} style={[type.row, styles.text, styles.bold]}>{smoother.quality}</Text>
                        {!!smoother.line && <Text maxFontSizeMultiplier={fs} style={[type.caption, styles.secondary, styles.flex]} numberOfLines={1}>{smoother.line}</Text>}
                    </View>
                </View>
            )}
            <View style={styles.actions}>
                {smoother
                    ? <Button label={`Switch to ${smoother.quality}`} variant="primary" onPress={smoother.onSwitch} onPlayer style={styles.flex} />
                    : <Button label="All sources" variant="primary" onPress={onAllSources} onPlayer style={styles.flex} />}
                <Button label="Keep watching" onPress={onKeepWatching} onPlayer />
            </View>
        </Animated.View>
    );
}

interface ResumedProps {
    /** "4:53". */
    at: string;
    /** "S1 E2 · Elephants Dream". */
    line?: string;
    onStartOver: () => void;
    /** Only when a recap can be made. */
    onRecap?: () => void;
    ms: number;
    /** Paused: the card waits, its line full. */
    held: boolean;
    bottom: number;
    /** An X to put it away now (board, owner 2026-12-06); on TV too, like Up next's (owner 2026-12-09). */
    onClose?: () => void;
}

/**
 * A resumed video plays at once; this card, bottom left, offers Start over and Recap for a few
 * seconds. Not a trap on TV: the controls keep the remote, Up reaches the card.
 */
export function ResumedCard({ at, line, onStartOver, onRecap, ms, held, bottom, onClose }: ResumedProps) {
    useEffect(() => { AccessibilityInfo.announceForAccessibility(`Resumed at ${at}`); }, [at]);
    // Centred, a little up from the bottom (owner, 2026-12-09), phone and TV alike; above the controls when shown.
    const { width: screenW, height: screenH } = useWindowDimensions();
    const cardW = Math.min(RESUMED_W, screenW * 0.9);
    const rest = Math.max(bottom, screenH * 0.1);
    const lift = useSharedValue(rest);
    useEffect(() => { lift.value = withTiming(rest, { duration: motion.fadeIn }); }, [rest, lift]);
    const liftStyle = useAnimatedStyle(() => ({ bottom: lift.value + metrics.space.lg }));
    // The X sits above-right of the buttons with no overlap, so Android's Up search would pick the controls behind.
    const closeRef = useRef<HostInstance>(null);
    const cardRef = useRef<HostInstance>(null);
    const [closeTag, setCloseTag] = useState<number>();
    useEffect(() => { setCloseTag(findNodeHandle(closeRef.current) ?? undefined); }, [onClose]);
    // TV: the X is the player's front while the card is up (no trap), so focus starts there, not on
    // Play; with the controls hidden, OK and Up / Down stay on the card's buttons.
    useTvFront(closeRef, !!onClose, cardRef);
    return (
        <Animated.View
            ref={cardRef}
            collapsable={false}
            entering={FadeIn.duration(motion.fadeIn)}
            exiting={FadeOut.duration(motion.fadeOut)}
            style={[styles.card, cardStyle, styles.resumedCard, { width: cardW, left: (screenW - cardW) / 2 }, liftStyle]}
        >
            <View style={styles.headRow}>
                <View style={styles.flex}>
                    <Text maxFontSizeMultiplier={fs} style={[type.row, styles.text, styles.semibold]}>Resumed at {at}</Text>
                    {!!line && <Text maxFontSizeMultiplier={fs} style={[type.caption, styles.secondary]} numberOfLines={1}>{line}</Text>}
                </View>
                {onClose && (
                    <IconButton icon="x" iconSize={20} color={colors.textSecondary} onPress={onClose} accessibilityLabel="Close" onPlayer ref={closeRef} style={styles.closeX} />
                )}
            </View>
            <View style={styles.actions}>
                <Button label="Start over" icon="rotate-ccw" onPress={onStartOver} nextFocusUp={closeTag} onPlayer style={styles.flex} />
                {onRecap && <Button label="Recap" icon="file-text" onPress={onRecap} nextFocusUp={closeTag} onPlayer style={styles.flex} />}
            </View>
            <DrainLine ms={ms} held={held} edge="bottom" />
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    // Above PlayerControls (10), like the error card.
    full: { ...StyleSheet.absoluteFill, zIndex: 50, elevation: 10 },
    // Under PlayerControls (10): the controls (Back) still come up over it.
    under: { ...StyleSheet.absoluteFill, zIndex: 5, elevation: 5 },
    solid: { backgroundColor: '#000000' },
    sidePicture: { position: 'absolute', top: 0, bottom: 0, right: 0, left: '19%' },
    text: { color: colors.text },
    secondary: { color: colors.textSecondary },
    tertiary: { color: colors.textTertiary },
    bold: { fontWeight: '700' },
    semibold: { fontWeight: '600' },
    centered: { textAlign: 'center' },
    // The 48 dp touch box reaches into the card's corner padding so the X lines up with its edge.
    closeX: { alignSelf: 'flex-start', marginTop: -12, marginRight: -12 },
    flex: { flex: 1, minWidth: 0 },
    // TV: bottom left. Phone: centred on the screen (owner, 2026-12-06).
    waitBlock: IS_TV
        ? { position: 'absolute', left: 48, bottom: 60, width: 560, gap: metrics.space.sm }
        : { ...StyleSheet.absoluteFill, alignItems: 'center', paddingHorizontal: metrics.gutter },
    waitText: IS_TV ? {} : { textAlign: 'center' },
    // Two equal halves around the title keep it at the centre, whatever is above or below it.
    above: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'flex-end', paddingBottom: metrics.space.sm },
    below: { flex: 1, alignSelf: 'stretch', alignItems: 'center', paddingTop: metrics.space.sm, gap: metrics.space.sm },
    bigTitle: { fontSize: IS_TV ? 44 : 28, lineHeight: IS_TV ? 50 : 34, fontWeight: '700', letterSpacing: IS_TV ? -1 : -0.5 },
    bar: { width: IS_TV ? 320 : 200, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', marginTop: metrics.space.xs },
    barFill: { height: 4, borderRadius: 2, backgroundColor: colors.text },
    row: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.md },
    rowGap: { marginTop: metrics.space.md },
    ask: { alignItems: IS_TV ? 'flex-start' : 'center', gap: metrics.space.xs },
    askButtons: { gap: metrics.space.sm, marginTop: metrics.space.sm },
    // The board: the X in the top right corner, a 48 dp touch box.
    askClose: { position: 'absolute', top: IS_TV ? 24 : 4, right: IS_TV ? 32 : 4 },
    cornerTitle: { position: 'absolute', left: IS_TV ? 48 : metrics.space.xl, top: IS_TV ? 27 : metrics.space.lg, right: metrics.space.xl, color: 'rgba(255,255,255,0.7)' },
    center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: metrics.space.xs, padding: metrics.gutter },
    centerActions: { flexDirection: 'row', gap: metrics.space.sm, marginTop: metrics.space.lg },
    ring: { alignItems: 'center', justifyContent: 'center', marginBottom: metrics.space.md },
    card: { position: 'absolute', overflow: 'hidden', zIndex: 50, elevation: 10 },
    bufferCard: { width: IS_TV ? 400 : 340, maxWidth: '90%', borderRadius: 22, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20, gap: 14 },
    resumedCard: { borderRadius: 20, paddingHorizontal: metrics.space.lg, paddingTop: 14, paddingBottom: 17, gap: metrics.space.md },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    iconDot: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
    option: { gap: 2, paddingVertical: metrics.space.md, paddingHorizontal: 14, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)' },
    optionLine: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm },
    actions: { flexDirection: 'row', gap: 10 },
    dim: { backgroundColor: 'rgba(0,0,0,0.78)' },
    dimBlur: { backgroundColor: 'rgba(0,0,0,0.72)' },
    top: { top: 0 },
    bottom: { bottom: 0 },
    drain: { position: 'absolute', left: 0, right: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.1)' },
    drainFill: { height: 3, backgroundColor: 'rgba(255,255,255,0.55)' },
});

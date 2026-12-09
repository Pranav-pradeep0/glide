import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Image, StyleSheet, Text, View, type HostInstance } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, useAnimatedProps, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { Feather } from '@react-native-vector-icons/feather';
import { IconButton, Touchable } from '@/components/ui';
import { ProgressLine, prettyTitle, progressOf } from '@/components/VideoRow';
import { useThumbnail } from '@/hooks/useThumbnails';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';
import { metrics, motion, playerTheme, type } from '@/theme/theme';
import { useTvFocusScope } from '@/hooks/video-player/useTvRemote';
import { useCollapse } from './collapse';

const { colors } = playerTheme;

/** How long autoplay waits before playing the next video. */
export const UP_NEXT_COUNTDOWN_MS = 10_000;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const RING = 44;
const RADIUS = 20;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

interface Props {
    name: string;
    path: string;
    /** An online episode's still (no file to take a frame from). */
    image?: string;
    /** When autoplay will start it; null = no countdown (autoplay off). */
    endsAt: number | null;
    /** Shown in the credits, not at the end: ✕ means "keep watching them". */
    inCredits?: boolean;
    /** Both absent while the screen is locked: the card informs, it can't be acted on. */
    onPlay?: () => void;
    onDismiss?: () => void;
    /** Insets (and controls) to clear; the card adds its own margin. */
    bottom: number;
    right: number;
}

/**
 * Shown once a video's credits start (or it ends) and the folder has another. The screen owns
 * the timer that plays it; the ring around Play drains with it on the UI thread, so nothing
 * re-renders per second.
 */
export function UpNextCard({ name, path, image, endsAt, inCredits, onPlay, onDismiss, bottom, right }: Props) {
    const { thumbnail: frame } = useThumbnail(image ? undefined : path);
    const thumbnail = image ?? frame;
    const progress = useVideoHistoryStore((s) => {
        const entry = s.getVideoHistory(path);
        return progressOf(entry?.duration, entry?.lastPausedPosition);
    });
    const { title, detail } = prettyTitle(name);
    // TV: the remote goes to Play next while the card shows; Back (the screen's) dismisses it.
    const cardRef = useRef<HostInstance>(null);
    useTvFocusScope(cardRef, !!onPlay);

    // TalkBack hears the card and its countdown; a view appearing alone says nothing.
    useEffect(() => {
        const secs = endsAt === null ? 0 : Math.round(Math.max(0, endsAt - Date.now()) / 1000);
        AccessibilityInfo.announceForAccessibility(secs > 0 ? `Up next: ${title} in ${secs}s` : `Up next: ${title}`);
    }, [title, endsAt]);

    const left = useSharedValue(0);
    useEffect(() => {
        if (endsAt === null) { return; }
        const remaining = Math.max(0, endsAt - Date.now());
        left.value = remaining / UP_NEXT_COUNTDOWN_MS;
        left.value = withTiming(0, { duration: remaining, easing: Easing.linear });
    }, [endsAt, left]);
    const ringProps = useAnimatedProps(() => ({ strokeDashoffset: CIRCUMFERENCE * (1 - left.value) }));

    // Follows the controls up and down instead of jumping.
    const lift = useSharedValue(bottom);
    useEffect(() => { lift.value = withTiming(bottom, { duration: motion.fadeIn }); }, [bottom, lift]);
    const liftStyle = useAnimatedStyle(() => ({ bottom: lift.value + metrics.space.lg }));
    const { onLayout, collapse, bodyStyle, closeStyle } = useCollapse(onDismiss);
    const secs = useSecondsLeft(endsAt);
    // "S1 E3 · Name" for an episode; a film's year stays off the line.
    const episode = !!detail && /^[SE]\d/.test(detail);

    const still = (
        <View style={styles.thumb}>
            {thumbnail
                ? <Image source={{ uri: thumbnail }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                : <Feather name="video" size={18} color={colors.textTertiary} />}
            {progress > 0 && <ProgressLine progress={progress} style={styles.progress} />}
        </View>
    );

    return (
        <Animated.View
            ref={cardRef}
            collapsable={false}
            entering={FadeIn.duration(motion.fadeIn)}
            exiting={FadeOut.duration(motion.fadeOut)}
            style={[styles.wrap, { right: right + metrics.gutter }, liftStyle]}
        >
            <Animated.View style={[styles.card, closeStyle]}>
                <Animated.View style={[styles.body, bodyStyle]}>
                    <View onLayout={onLayout} style={styles.inner}>
                        {onPlay
                            ? <Touchable onPress={onPlay} onPlayer scaleTo={0.96} tvFocus="picture" accessibilityRole="button" accessibilityLabel={`Play ${title} now`}>{still}</Touchable>
                            : still}
                        <View style={styles.info}>
                            <Text maxFontSizeMultiplier={metrics.playerFontScale} style={[type.caption, styles.heading]} numberOfLines={1}>
                                {secs > 0 ? `${episode ? 'Next episode' : 'Up next'} in ${secs} s` : 'Up next'}
                            </Text>
                            <Text maxFontSizeMultiplier={metrics.playerFontScale} style={[type.body, styles.title]} numberOfLines={1}>
                                {episode ? `${detail} · ${title}` : title}
                            </Text>
                        </View>
                        {onPlay && (
                            <Touchable onPress={onPlay} onPlayer scaleTo={0.9} focusRingInside accessibilityRole="button" accessibilityLabel={`Play ${title} now`} style={styles.playTarget}>
                                {tvFocused => (<>
                                {endsAt !== null && (
                                    <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
                                        <Circle cx={RING / 2} cy={RING / 2} r={RADIUS} stroke={colors.fill} strokeWidth={2.5} fill="none" />
                                        <AnimatedCircle
                                            cx={RING / 2}
                                            cy={RING / 2}
                                            r={RADIUS}
                                            stroke={tvFocused ? colors.onPrimary : colors.text}
                                            strokeWidth={2.5}
                                            strokeLinecap="round"
                                            fill="none"
                                            strokeDasharray={CIRCUMFERENCE}
                                            animatedProps={ringProps}
                                            // Start at 12 o'clock and drain clockwise.
                                            transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
                                        />
                                    </Svg>
                                )}
                                <View style={[styles.playDisc, tvFocused && { backgroundColor: colors.onPrimary }]}>
                                    <Feather name="play" size={15} color={tvFocused ? colors.primary : colors.background} style={styles.playGlyph} />
                                </View>
                                </>)}
                            </Touchable>
                        )}
                    </View>
                </Animated.View>
                {onDismiss && (
                    <IconButton icon="x" iconSize={18} fill={colors.fill} onPress={collapse} accessibilityLabel={inCredits ? 'Watch credits' : endsAt === null ? 'Close' : 'Cancel autoplay'} onPlayer style={styles.close} />
                )}
            </Animated.View>
        </Animated.View>
    );
}

/** Whole seconds until `endsAt`, ticking once a second; 0 without a countdown. */
function useSecondsLeft(endsAt: number | null) {
    const left = () => (endsAt === null ? 0 : Math.ceil(Math.max(0, endsAt - Date.now()) / 1000));
    const [secs, setSecs] = useState(left);
    useEffect(() => {
        setSecs(left());
        if (endsAt === null) { return; }
        const timer = setInterval(() => setSecs(left()), 1000);
        return () => clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [endsAt]);
    return secs;
}

const styles = StyleSheet.create({
    wrap: { position: 'absolute', maxWidth: '90%' },
    // Compact (board page 2b, 2026-12-09): one slim row, the still, the episode, Play and ✕.
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: metrics.space.sm,
        gap: metrics.space.sm,
        borderRadius: metrics.radius.lg,
        backgroundColor: colors.cardElevated,
    },
    // Clips its content from the left as it narrows, so the row folds into the ✕.
    body: { flexShrink: 1, flexDirection: 'row', justifyContent: 'flex-end', overflow: 'hidden' },
    inner: { flexShrink: 0, width: 290, flexDirection: 'row', alignItems: 'center', gap: metrics.space.md },
    thumb: {
        width: 96,
        height: 54,
        borderRadius: metrics.radius.sm,
        overflow: 'hidden',
        backgroundColor: colors.surfaceVariant,
        alignItems: 'center',
        justifyContent: 'center',
    },
    progress: { position: 'absolute', left: 0, right: 0, bottom: 0 },
    info: { flex: 1, gap: 2 },
    heading: { color: colors.textSecondary },
    title: { color: colors.text, fontWeight: '600' },
    playTarget: { width: RING, height: RING, borderRadius: RING / 2, alignItems: 'center', justifyContent: 'center' },
    playDisc: {
        width: RING - 12,
        height: RING - 12,
        borderRadius: (RING - 12) / 2,
        backgroundColor: colors.text,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // The play triangle's visual centre sits left of its box.
    playGlyph: { marginLeft: 2 },
    // 48 dp box around the 40 dp circle: pull it in so the card stays slim.
    close: { margin: -4 },
});

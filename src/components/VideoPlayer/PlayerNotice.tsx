import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View, type HostInstance } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Button } from '@/components/ui';
import { metrics, motion, playerTheme, type } from '@/theme/theme';
import { useTvFocusScope } from '@/hooks/video-player/useTvRemote';

const { colors } = playerTheme;

interface Props {
    title: string;
    detail: string;
    /** The first is the main one; the TV remote starts on it. */
    actions: { label: string; onPress: () => void }[];
    /**
     * `center`: the screen is waiting anyway (another source is loading), so the notice is the
     * loading screen. `corner`: over a playing video, where Skip intro and Up next sit.
     */
    place: 'center' | 'corner';
    /** Corner only: insets (and controls) to clear. */
    bottom?: number;
    right?: number;
}

/** "Trying another source", "Keeps buffering". TV: the remote stays on its buttons while it shows; Back is the screen's. */
export function PlayerNotice({ title, detail, actions, place, bottom = 0, right = 0 }: Props) {
    const ref = useRef<HostInstance>(null);
    useTvFocusScope(ref, true);
    useEffect(() => { AccessibilityInfo.announceForAccessibility(`${title}. ${detail}`); }, [title, detail]);
    const center = place === 'center';
    return (
        <View style={center ? styles.centerWrap : StyleSheet.absoluteFill} pointerEvents="box-none">
            <Animated.View
                ref={ref}
                collapsable={false}
                entering={FadeIn.duration(motion.fadeIn)}
                exiting={FadeOut.duration(motion.fadeOut)}
                style={center ? styles.center : [styles.card, { bottom: bottom + metrics.space.lg, right: right + metrics.gutter }]}
            >
                <Text maxFontSizeMultiplier={metrics.playerFontScale} style={[center ? type.heading : type.row, styles.title, center && styles.centered]}>{title}</Text>
                <Text maxFontSizeMultiplier={metrics.playerFontScale} style={[type.caption, styles.detail, center && styles.centered]}>{detail}</Text>
                <View style={[styles.actions, center && styles.actionsCenter]}>
                    {actions.map((a, i) => (
                        <Button key={a.label} label={a.label} variant={!center && i === 0 ? 'primary' : undefined} onPress={a.onPress} onPlayer />
                    ))}
                </View>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    // Above PlayerControls (10), like the error card. Below the middle: the loading line stays clear.
    centerWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: metrics.gutter, zIndex: 50, elevation: 10 },
    center: { maxWidth: 480, alignItems: 'center', gap: metrics.space.xs },
    card: {
        position: 'absolute',
        width: 340,
        maxWidth: '90%',
        gap: metrics.space.xs,
        padding: metrics.space.lg,
        borderRadius: metrics.radius.lg,
        backgroundColor: colors.cardElevated,
        zIndex: 50,
        elevation: 10,
    },
    title: { color: colors.text },
    detail: { color: colors.textSecondary },
    centered: { textAlign: 'center' },
    actions: { flexDirection: 'row', gap: metrics.space.sm, marginTop: metrics.space.sm },
    actionsCenter: { marginTop: metrics.space.lg },
});

import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View, type HostInstance } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Button } from '@/components/ui';
import { metrics, motion, playerTheme, type } from '@/theme/theme';
import { useTvFocusScope } from '@/hooks/video-player/useTvRemote';

const { colors } = playerTheme;

interface Props {
    text: string;
    /** The first is the main one; the TV remote starts on it. */
    actions: { label: string; onPress: () => void }[];
    /** Insets (and controls) to clear from the top. */
    top: number;
}

/**
 * A line over the video that doesn't stop it: "Trying the next source…", "Keeps buffering…".
 * TV: the remote stays on its buttons while it shows; Back is the screen's.
 */
export function PlayerNotice({ text, actions, top }: Props) {
    const cardRef = useRef<HostInstance>(null);
    useTvFocusScope(cardRef, true);
    useEffect(() => { AccessibilityInfo.announceForAccessibility(text); }, [text]);
    return (
        <View style={[styles.wrap, { top: top + metrics.space.lg }]} pointerEvents="box-none">
            <Animated.View
                ref={cardRef}
                collapsable={false}
                entering={FadeIn.duration(motion.fadeIn)}
                exiting={FadeOut.duration(motion.fadeOut)}
                style={styles.card}
            >
                <Text maxFontSizeMultiplier={metrics.playerFontScale} style={[type.body, styles.text]}>{text}</Text>
                {actions.map((a, i) => (
                    <Button key={a.label} label={a.label} variant={i === 0 ? 'primary' : undefined} onPress={a.onPress} onPlayer />
                ))}
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    // Above PlayerControls (10), like the error card.
    wrap: { position: 'absolute', left: metrics.gutter, right: metrics.gutter, alignItems: 'center', zIndex: 50, elevation: 10 },
    card: {
        maxWidth: 560,
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: metrics.space.md,
        paddingVertical: metrics.space.sm,
        paddingHorizontal: metrics.space.lg,
        borderRadius: metrics.radius.lg,
        backgroundColor: colors.cardElevated,
    },
    text: { flexShrink: 1, color: colors.text },
});

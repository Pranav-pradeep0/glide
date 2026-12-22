import React, { useEffect, useRef } from 'react';
import { StyleSheet, View, type HostInstance } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Button, IconButton } from '@/components/ui';
import { useTvFront } from '@/hooks/video-player/useTvRemote';
import { metrics, motion, playerTheme } from '@/theme/theme';
import type { SkipKind } from '@/utils/skipChapters';
import { useCollapse } from './collapse';

const { colors } = playerTheme;

interface Props {
    kind: SkipKind;
    onSkip: () => void;
    /** ✕: the intro plays on, the prompt doesn't come back for it. */
    onClose: () => void;
    /** Insets (and controls) to clear; the card adds its own margin. */
    bottom: number;
    right: number;
}

/**
 * "Skip intro" / "Skip recap" while a named chapter for one plays: a small dark card, the white
 * button and ✕ (board page 2b, 2026-12-09). ✕ folds the button into itself, then goes.
 */
export function SkipChapterButton({ kind, onSkip, onClose, bottom, right }: Props) {
    // Follows the controls up and down instead of jumping, like Up next.
    const lift = useSharedValue(bottom);
    useEffect(() => { lift.value = withTiming(bottom, { duration: motion.fadeIn }); }, [bottom, lift]);
    const liftStyle = useAnimatedStyle(() => ({ bottom: lift.value + metrics.space.lg }));
    const { onLayout, collapse, bodyStyle, closeStyle } = useCollapse(onClose);
    // TV: Skip is the player's front while shown, so focus lands here, not on Play.
    const skipRef = useRef<HostInstance>(null);
    const boxRef = useRef<HostInstance>(null);
    useTvFront(skipRef, true, undefined, boxRef);
    const label = kind === 'intro' ? 'Skip intro' : 'Skip recap';

    return (
        <Animated.View
            ref={boxRef}
            collapsable={false}
            entering={FadeIn.duration(motion.fadeIn)}
            exiting={FadeOut.duration(motion.fadeOut)}
            style={[styles.wrap, { right: right + metrics.gutter }, liftStyle]}
        >
            <Animated.View style={[styles.card, closeStyle]}>
                <Animated.View style={[styles.body, bodyStyle]}>
                    <View onLayout={onLayout} style={styles.inner}>
                        <Button label={label} icon="skip-forward" size="md" onPress={onSkip} onPlayer ref={skipRef} />
                    </View>
                </Animated.View>
                <IconButton icon="x" iconSize={18} fill={colors.fill} onPress={collapse} accessibilityLabel={`Close ${label}`} onPlayer style={styles.close} />
            </Animated.View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    wrap: { position: 'absolute' },
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 4,
        borderRadius: 999,
        backgroundColor: colors.cardElevated,
    },
    // Clips its content from the left as it narrows, so the button folds into the ✕.
    body: { flexDirection: 'row', justifyContent: 'flex-end', overflow: 'hidden', borderRadius: 999 },
    inner: { flexShrink: 0, paddingRight: 4 },
    // 48 dp box around the 40 dp circle: pull it in so the card stays 48 high.
    close: { margin: -4 },
});

import React from 'react';
import { NativeSyntheticEvent, requireNativeComponent, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import Animated, { AnimatedStyle } from 'react-native-reanimated';

/**
 * The first-run picture (package com.glide.app.qrdots). It owns the opening and film clocks. JS drives
 * it with the view commands `story` [page, leave] and `skipOpening`.
 */
const NativeFilmDots = requireNativeComponent<{
    light: boolean; calm: boolean; tv: boolean; side: boolean; artHeight: number; topInset: number;
    onReady: (e: NativeSyntheticEvent<{ drawn: boolean }>) => void;
    onOpened: () => void;
    onAct: (e: NativeSyntheticEvent<{ act: number }>) => void;
    style: StyleProp<ViewStyle>;
}>('GlideFilmDots');

export type FilmDotsView = React.ComponentRef<typeof NativeFilmDots>;

/** Fills the screen behind the words. Decoration: no touches and nothing for a screen reader. */
export function FilmDots({ ref, fade, ...props }: Omit<React.ComponentProps<typeof NativeFilmDots>, 'style' | 'ref'> & {
    ref: React.Ref<FilmDotsView>; fade: AnimatedStyle<ViewStyle>;
}) {
    return (
        <Animated.View style={[StyleSheet.absoluteFill, fade]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <NativeFilmDots ref={ref} style={StyleSheet.absoluteFill} {...props} />
        </Animated.View>
    );
}

import React from 'react';
import { requireNativeComponent, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useAskedLessMotion } from '@/hooks/useLessMotion';
import { useTheme } from '@/hooks/useTheme';

type Subject = 'tv' | 'chat' | 'parcel' | 'server';

/** The dots themselves (qrdots/QrDotsView.kt). */
const NativeQrDots = requireNativeComponent<{
    subject: Subject; arrived: boolean; waitingInset: number; light: boolean; calm: boolean; style: StyleProp<ViewStyle>;
}>('GlideQrDots');

/**
 * Beside a QR code: dots form a phone, fold into a paper plane, then form the thing being set up.
 * `arrived` holds on that thing. `waitingInset` keeps that much of the left edge clear until then.
 * Asked-for calm motion gets one still picture of the plane. A low-memory TV still moves (the approved
 * design): one small GL view at 30 frames a second, on pages where nothing else runs.
 */
export function QrDots({ subject, arrived = false, waitingInset = 0, style }: {
    subject: Subject; arrived?: boolean; waitingInset?: number; style?: StyleProp<ViewStyle>;
}) {
    const { dark } = useTheme();
    const calm = useAskedLessMotion();
    // Decoration: no touches and nothing for a screen reader. The wrapper takes any style, which a
    // TextureView can't (it throws on a background).
    return (
        <View style={style} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <NativeQrDots style={StyleSheet.absoluteFill} subject={subject} arrived={arrived} waitingInset={waitingInset} light={!dark} calm={calm} />
        </View>
    );
}

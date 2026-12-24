import React from 'react';
import { requireNativeComponent, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useAskedLessMotion } from '@/hooks/useLessMotion';
import { useTheme } from '@/hooks/useTheme';

type Subject = 'tv' | 'chat' | 'parcel' | 'server';

/** The dots themselves (qrdots/QrDotsView.kt). */
const NativeQrDots = requireNativeComponent<{
    subject: Subject; arrived: boolean; subjectFirst: boolean; waitingInset: number; light: boolean; calm: boolean; style: StyleProp<ViewStyle>;
}>('GlideQrDots');

/**
 * Beside a QR code (and on phones, above a page that has nothing yet): dots form a phone, fold into a paper plane, then form the thing being set up.
 * `arrived` holds on that thing. `waitingInset` keeps that much of the left edge clear until then.
 * `subjectFirst` starts and rests on the thing instead, then folds through the plane to the phone and back.
 * Asked-for calm motion gets one still picture of the plane (of the thing, with `subjectFirst`). A low-memory TV still moves (the approved
 * design): one small GL view at 30 frames a second, on pages where nothing else runs.
 */
export function QrDots({ subject, arrived = false, subjectFirst = false, waitingInset = 0, style }: {
    subject: Subject; arrived?: boolean; subjectFirst?: boolean; waitingInset?: number; style?: StyleProp<ViewStyle>;
}) {
    const { dark } = useTheme();
    const calm = useAskedLessMotion();
    // Decoration: no touches and nothing for a screen reader. The wrapper takes any style, which a
    // TextureView can't (it throws on a background).
    return (
        <View style={style} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <NativeQrDots style={StyleSheet.absoluteFill} subject={subject} arrived={arrived} subjectFirst={subjectFirst} waitingInset={waitingInset} light={!dark} calm={calm} />
        </View>
    );
}

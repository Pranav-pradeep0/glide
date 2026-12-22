// TV film page: the round buttons after Play. The one the remote is on opens into a white pill with its
// name (owner, 2026-12-22). Each keeps a round slot in the layout, so nothing is laid out on a move and
// the D-pad sees the same frames all along: the pill is drawn past its slot, and the buttons after it
// slide aside. Transforms and opacity only (docs/ux-overhaul.md §12.10).
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Feather from '@react-native-vector-icons/feather';
import { MOVE } from '@/components/LineTabs';
import { Touchable, type IconName } from '@/components/ui';
import { useAskedLessMotion } from '@/hooks/useLessMotion';
import { useTheme } from '@/hooks/useTheme';
import { metrics, type } from '@/theme/theme';

const SIZE = 56;
const ICON = 22;
/** In an open pill: where the name starts, and the room after it. */
const NAME_AT = 50;
const NAME_END = 24;

export interface TvFilmButton {
    icon: IconName;
    label: string;
    onPress: () => void;
    accessibilityLabel: string;
    /** Dimmed, and OK does nothing; it keeps the D-pad focus, as `Button` does. */
    disabled?: boolean;
    /** A toggle, as `IconButton`: on has a dot under the glyph, off is a dimmed glyph. */
    active?: boolean;
}

export function TvFilmButtons({ buttons }: { buttons: (TvFilmButton | false)[] }) {
    // The icon names the button the remote is on, and each one's name width once drawn.
    const [on, setOn] = useState<IconName | null>(null);
    const [names, setNames] = useState<Partial<Record<IconName, number>>>({});
    const shown = buttons.filter((b): b is TvFilmButton => !!b);
    const openAt = shown.findIndex(b => b.icon === on);
    const extra = (icon: IconName) => (names[icon] ? NAME_AT + names[icon]! + NAME_END - SIZE : 0);
    return (
        <View style={styles.row}>
            {shown.map((b, i) => (
                <RoundButton
                    key={b.icon}
                    button={b}
                    open={i === openAt}
                    extra={extra(b.icon)}
                    shift={openAt >= 0 && i > openAt ? extra(shown[openAt].icon) : 0}
                    onName={w => setNames(n => (n[b.icon] === w ? n : { ...n, [b.icon]: w }))}
                    onFocus={() => setOn(b.icon)}
                    // Focus and blur arrive in either order: a blur only clears its own.
                    onBlur={() => setOn(k => (k === b.icon ? null : k))}
                />
            ))}
        </View>
    );
}

function RoundButton({ button, open, extra, shift, onName, onFocus, onBlur }: {
    button: TvFilmButton; open: boolean; extra: number; shift: number;
    onName: (width: number) => void; onFocus: () => void; onBlur: () => void;
}) {
    const { icon, label, onPress, accessibilityLabel, disabled, active } = button;
    const { colors } = useTheme();
    const less = useAskedLessMotion();
    const p = useSharedValue(0);
    const moved = useSharedValue(0);
    useEffect(() => {
        const to = open ? 1 : 0;
        p.value = less ? to : withTiming(to, MOVE);
    }, [open, less, p]);
    useEffect(() => {
        moved.value = less ? shift : withTiming(shift, MOVE);
    }, [shift, less, moved]);

    const slot = useAnimatedStyle(() => ({ transform: [{ translateX: moved.value }] }));
    // The pill is two round ends and a stretched middle, so its ends stay round as it opens.
    const white = useAnimatedStyle(() => ({ opacity: open ? 1 : p.value }), [open]);
    const middle = useAnimatedStyle(() => ({ transform: [{ scaleX: p.value }] }));
    const end = useAnimatedStyle(() => ({ transform: [{ translateX: p.value * extra }] }), [extra]);
    const name = useAnimatedStyle(() => ({ opacity: p.value }));
    const glyph = active === false ? colors.textSecondary : colors.text;
    const fill = { backgroundColor: colors.primary };

    return (
        <Animated.View style={slot}>
            <Touchable
                tvFocus="none"
                scaleTo={0.94}
                style={[styles.button, disabled && styles.disabled]}
                onPress={disabled ? () => {} : onPress}
                onFocus={onFocus}
                onBlur={onBlur}
                accessibilityLabel={accessibilityLabel}
                accessibilityState={{ disabled: !!disabled, selected: active }}
            >
                <View style={[styles.round, { backgroundColor: colors.fill }]} />
                <Animated.View pointerEvents="none" style={[styles.white, white]}>
                    <View style={[styles.round, fill]} />
                    <Animated.View style={[styles.middle, { width: extra }, fill, middle]} />
                    <Animated.View style={[styles.round, fill, end]} />
                </Animated.View>
                <View style={styles.glyph}><Feather name={icon} size={ICON} color={glyph} /></View>
                <Animated.View style={[styles.glyph, white]}><Feather name={icon} size={ICON} color={colors.onPrimary} /></Animated.View>
                {active && <View style={[styles.dot, { backgroundColor: open ? colors.onPrimary : colors.primary }]} />}
                {/* Wide, so the name is measured at its own width and not the round slot's. */}
                <Animated.View pointerEvents="none" style={[styles.nameBox, name]}>
                    <Text style={[type.label, { color: colors.onPrimary }]} numberOfLines={1} onLayout={e => onName(Math.ceil(e.nativeEvent.layout.width))}>{label}</Text>
                </Animated.View>
            </Touchable>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', gap: metrics.space.md },
    button: { width: SIZE, height: SIZE },
    disabled: { opacity: 0.38 },
    round: { position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE, borderRadius: SIZE / 2 },
    white: { position: 'absolute', left: 0, top: 0 },
    middle: { position: 'absolute', left: SIZE / 2, top: 0, height: SIZE, transformOrigin: 'left' },
    glyph: { position: 'absolute', left: (SIZE - ICON) / 2, top: (SIZE - ICON) / 2 },
    dot: { position: 'absolute', left: SIZE / 2 - 2, bottom: 9, width: 4, height: 4, borderRadius: 2 },
    nameBox: { position: 'absolute', left: NAME_AT, top: 0, width: 400, height: SIZE, alignItems: 'flex-start', justifyContent: 'center' },
});

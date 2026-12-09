// One row of the player's side panels (board 2c and page 7, the sources row layout): a fixed left
// column (language, time) or a picture, a line over a grey line, then a note or the tick at the
// right. Flat, a thin line between rows; the chosen one ticked, bold and faintly filled.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Feather from '@react-native-vector-icons/feather';
import { focusColors, Touchable } from '@/components/ui';
import { metrics, playerTheme, TV_SCALE } from '@/theme/theme';

const { colors } = playerTheme;

interface Props {
    /** The left column: a language ("English") or a time ("2:14"). */
    lead?: string;
    leadKind?: 'lang' | 'time';
    /** In place of the column: a still (chapters). */
    picture?: React.ReactNode;
    title?: string;
    sub?: string;
    /** A note at the right ("Playing"); `rightOn` draws it white. */
    right?: string;
    rightOn?: boolean;
    /** Anything else at the right (a spinner, a download icon); gets the row's colours. */
    renderTrailing?: (c: ReturnType<typeof focusColors>) => React.ReactNode;
    selected?: boolean;
    /** The thin line above it, between rows. */
    divider?: boolean;
    disabled?: boolean;
    preferFocus?: boolean;
    onPress?: () => void;
    onLongPress?: () => void;
    accessibilityLabel: string;
}

export function PanelRow({
    lead, leadKind = 'lang', picture, title, sub, right, rightOn, renderTrailing, selected, divider, disabled, preferFocus, onPress, onLongPress, accessibilityLabel,
}: Props) {
    return (
        <Touchable
            onPress={onPress}
            onLongPress={onLongPress}
            disabled={disabled}
            scaleTo={1}
            stateLayer
            onPlayer
            // The current choice is where the D-pad starts.
            preferFocus={preferFocus ?? selected}
            accessibilityLabel={accessibilityLabel}
            accessibilityState={{ selected: !!selected, disabled: !!disabled }}
            style={[styles.row, selected && { backgroundColor: colors.chosenFill }]}
        >
            {tvFocused => {
                const c = focusColors(colors, tvFocused);
                return (
                    <>
                        {divider && !selected && !tvFocused && <View style={styles.divider} />}
                        {picture}
                        {!!lead && (
                            <Text style={[styles.lead, leadKind === 'time' && styles.time, { color: c.text }, selected && styles.bold]} numberOfLines={1}>{lead}</Text>
                        )}
                        <View style={styles.mid}>
                            {!!title && <Text style={[styles.title, { color: c.text }, selected && styles.bold]} numberOfLines={1}>{title}</Text>}
                            {!!sub && <Text style={[styles.sub, { color: c.textSecondary }]} numberOfLines={1}>{sub}</Text>}
                        </View>
                        {!!right && <Text style={[styles.sub, { color: rightOn ? c.text : c.textSecondary }, rightOn && styles.semibold]}>{right}</Text>}
                        {renderTrailing?.(c)}
                        {selected && <Feather name="check" size={20 * TV_SCALE} color={c.text} />}
                    </>
                );
            }}
        </Touchable>
    );
}

/** The panels' rows bleed into the panel's padding, so the column lines up with the title. */
export const PANEL_ROW_BLEED = 12;

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingVertical: 11,
        paddingHorizontal: PANEL_ROW_BLEED,
        marginHorizontal: -PANEL_ROW_BLEED,
        borderRadius: 14,
        minHeight: 56,
    },
    divider: { position: 'absolute', top: 0, left: PANEL_ROW_BLEED, right: PANEL_ROW_BLEED, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
    lead: { width: 88 * TV_SCALE, fontSize: 15 * TV_SCALE, lineHeight: 19 * TV_SCALE, fontWeight: '600' },
    time: { width: 54 * TV_SCALE, fontVariant: ['tabular-nums'] },
    mid: { flex: 1, minWidth: 0, gap: 2 },
    title: { fontSize: 15 * TV_SCALE, lineHeight: 20 * TV_SCALE, fontWeight: '500' },
    sub: { fontSize: 13 * TV_SCALE, lineHeight: 17 * TV_SCALE, fontVariant: ['tabular-nums'] },
    bold: { fontWeight: '700' },
    semibold: { fontWeight: '600' },
});

/** A picture for the row's left: 88×50, rounded. */
export const PANEL_PICTURE = { width: 88 * TV_SCALE, height: 50 * TV_SCALE, borderRadius: metrics.radius.sm, overflow: 'hidden' as const, backgroundColor: colors.fill };

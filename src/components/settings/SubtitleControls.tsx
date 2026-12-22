import React, { useCallback, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, Image } from 'react-native';
import Slider from '@react-native-community/slider';
import Animated, { SharedValue, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { SUBTITLE_FONT_FAMILY, useAppStore } from '@/store/appStore';
import { create } from 'zustand';
import { SUBTITLE_COLORS } from '@/utils/constants';
import { Chip, ListGroup, ListRow, showDialog, Touchable, useUiTheme } from '@/components/ui';
import { TvStepper } from '@/components/ui/TvStepper';
import { metrics, type } from '@/theme/theme';
import { AppSettings } from '@/types';
import { IS_TV } from '@/utils/tv';
import {
    SUBTITLE_LINE_HEIGHT_RATIO,
    SUBTITLE_MAX_WIDTH,
    SUBTITLE_OUTLINE_OFFSET_Y,
    subtitleMinHeight,
    subtitlePreviewGeometry,
} from '@/utils/subtitleGeometry';

const AnimatedText = Animated.createAnimatedComponent(Text);
const PREVIEW_STILL = require('../../assets/subtitle-preview.jpg');

export const RESET_LABEL = 'Reset to default';

const SUBTITLE_STYLES = [
    { key: 'none', label: 'None' },
    { key: 'outline', label: 'Outline' },
    { key: 'box', label: 'Box' },
] as const;

// ---------------------------------------------------------------------------
// Rows the kit does not cover: a slider with its label, and a row of chips.

/**
 * A slider with its label. While the thumb drags only this row re-renders (label, and `onDrag`
 * for a live preview); the value is saved on release, or on the way out if the screen closes
 * first. TV steps and accessibility nudges have no release, so each one saves.
 */
export function SliderRow({ title, format, caption, value, onCommit, onDrag, minimumValue, maximumValue, step, tvStep, onPlayer }: {
    title: string;
    value: number;
    format: (value: number) => string;
    onCommit: (value: number) => void;
    onDrag?: (value: number) => void;
    minimumValue: number;
    maximumValue: number;
    step?: number;
    caption?: string;
    /** TV step where the slider has none (continuous). */
    tvStep?: number;
    onPlayer?: boolean;
}) {
    const { colors } = useUiTheme(onPlayer);
    // The slider's own `value` holds at `start` while dragging, so nothing pulls the thumb back.
    const [drag, setDrag] = React.useState<{ start: number; now: number } | null>(null);
    const sliding = useRef(false);
    const unsaved = useRef<number | null>(null);
    const commitRef = useRef(onCommit);
    commitRef.current = onCommit;
    useEffect(() => () => {
        if (unsaved.current !== null) { commitRef.current(unsaved.current); }
    }, []);
    const shown = drag?.now ?? value;
    const move = (v: number) => {
        onDrag?.(v);
        if (!sliding.current) { onCommit(v); return; }
        unsaved.current = v;
        setDrag(d => d && { ...d, now: v });
    };
    return (
        <View style={styles.block}>
            <View style={styles.blockHeader}>
                <View style={styles.flex}>
                    <Text style={[type.row, styles.regular, { color: colors.text }]}>{title}</Text>
                    {!!caption && <Text style={[type.caption, { color: colors.textSecondary }]}>{caption}</Text>}
                </View>
                {/* TV: the D-pad can't drag a slider, so the value gets − and + buttons instead. */}
                {IS_TV ? (
                    <TvStepper
                        value={shown}
                        min={minimumValue}
                        max={maximumValue}
                        step={tvStep ?? step ?? 1}
                        format={format}
                        onChange={move}
                        accessibilityLabel={title}
                    />
                ) : <Text style={[type.body, styles.tnum, { color: colors.textSecondary }]}>{format(shown)}</Text>}
            </View>
            {!IS_TV && <Slider
                style={styles.slider}
                accessibilityLabel={title}
                minimumTrackTintColor={colors.primary}
                maximumTrackTintColor={colors.fillStrong}
                thumbTintColor={colors.primary}
                minimumValue={minimumValue}
                maximumValue={maximumValue}
                step={step}
                value={drag?.start ?? value}
                onSlidingStart={v => { sliding.current = true; setDrag({ start: v, now: v }); }}
                onValueChange={move}
                onSlidingComplete={v => {
                    sliding.current = false;
                    unsaved.current = null;
                    onDrag?.(v);
                    onCommit(v);
                    setDrag(null);
                }}
            />}
        </View>
    );
}

export function ChipRow({ title, children, onPlayer }: { title: string; children: React.ReactNode; onPlayer?: boolean }) {
    const { colors } = useUiTheme(onPlayer);
    return (
        <View style={styles.block}>
            <Text style={[type.row, styles.regular, { color: colors.text }]}>{title}</Text>
            {children}
        </View>
    );
}

/**
 * The style values under a dragging slider, not saved yet: only the sample reads them, so it
 * follows the finger without the screen re-rendering or the store being written.
 */
const useSubtitleDraft = create<Partial<AppSettings>>(() => ({}));

/** The size as a shared value (what the sample follows while the slider drags), kept in step with the saved one. */
export function useFontSizeSV(saved: number) {
    const fontSizeSV = useSharedValue(saved);
    React.useEffect(() => { fontSizeSV.value = saved; }, [saved, fontSizeSV]);
    return fontSizeSV;
}

// ---------------------------------------------------------------------------

function toRgba(hex: string, opacity: number) {
    const channel = (i: number) => parseInt(hex.slice(i, i + 2), 16);
    return `rgba(${channel(1)}, ${channel(3)}, ${channel(5)}, ${opacity})`;
}

/**
 * The still with the subtitle on it, drawn as the player draws it with every dp times
 * k = frameW / playerW (1 in the editor, less in the Settings card). Only the slider's shared
 * value moves while dragging.
 */
export const SubtitleSample = React.memo(({ fontSizeSV, settings: saved, frameW, playerW, playerH, fill, coverRight = 0 }: {
    /** The editor: the still covers (crops) the whole frame instead of fitting inside it. */
    fill?: boolean;
    /** The editor: how much of the right its panel covers; the line is centred in the rest. */
    coverRight?: number;
    fontSizeSV: SharedValue<number>;
    settings: AppSettings;
    frameW: number;
    playerW: number;
    playerH: number;
}) => {
    const draft = useSubtitleDraft();
    const settings = { ...saved, ...draft };
    const g = subtitlePreviewGeometry(playerW, playerH, frameW, settings.subtitlePositionLandscape);

    // The scale lives in a shared value so the UI thread always has the measured one (before the
    // frame is measured k is 0, and Android refuses a text size of 0).
    const kSV = useSharedValue(g.k);
    React.useEffect(() => { kSV.value = g.k; }, [g.k, kSV]);
    const textStyle = useAnimatedStyle(() => {
        const size = Math.max(1, fontSizeSV.value * kSV.value);
        return { fontSize: size, lineHeight: size * SUBTITLE_LINE_HEIGHT_RATIO };
    });
    const boxStyle = useAnimatedStyle(() => ({ minHeight: subtitleMinHeight(fontSizeSV.value) * kSV.value }));

    const outlined = settings.subtitleEdgeStyle !== 'none';
    const boxColor = settings.subtitleBackgroundColor === 'transparent'
        ? 'transparent'
        : toRgba(settings.subtitleBackgroundColor, settings.subtitleBackgroundOpacity);

    return (
        <View style={{ width: frameW, height: g.frameH, backgroundColor: '#000' }}>
            <Image
                source={PREVIEW_STILL}
                // Exact size, no resizeMethod: "resize" cropped this bundled still on Android.
                style={{ width: frameW, height: g.frameH }}
                resizeMode={fill ? 'cover' : 'contain'}
            />
            <View style={[styles.previewLayer, { paddingLeft: g.sideMargin, paddingRight: g.sideMargin + coverRight, transform: [{ translateY: g.offsetY }] }]}>
                <Animated.View style={[
                    {
                        backgroundColor: boxColor,
                        paddingHorizontal: g.padX,
                        paddingVertical: g.padY,
                        borderRadius: g.radius,
                        maxWidth: `${SUBTITLE_MAX_WIDTH * 100}%`,
                        justifyContent: 'center',
                    },
                    boxStyle,
                ]}>
                    <AnimatedText numberOfLines={4} style={[
                        styles.previewText,
                        {
                            color: settings.subtitleColor,
                            fontWeight: String(settings.subtitleFontWeight) as any,
                            fontFamily: settings.subtitleFontFamily || 'Roboto',
                            letterSpacing: g.letterSpacing,
                        },
                        outlined && settings.subtitleOutlineWidth > 0 && {
                            textShadowColor: '#000000',
                            textShadowOffset: { width: 0, height: SUBTITLE_OUTLINE_OFFSET_Y * g.k },
                            textShadowRadius: settings.subtitleOutlineWidth * g.k,
                        },
                        textStyle,
                    ]}>
                        This is a subtitle preview
                    </AnimatedText>
                </Animated.View>
            </View>
        </View>
    );
});

// ---------------------------------------------------------------------------

/**
 * Font, size, weight, colour, style, outline / background and reset. The phone's editor shows them
 * in its dark panel (`onPlayer`); the TV's Settings shows them inline under the preview.
 */
export const SubtitleControls = React.memo(({ fontSizeSV, onPlayer }: {
    fontSizeSV: SharedValue<number>;
    onPlayer?: boolean;
}) => {
    const { colors } = useUiTheme(onPlayer);
    const settings = useAppStore((state) => state.settings);
    const updateSettings = useAppStore((state) => state.updateSettings);
    const resetSubtitleSettings = useAppStore((state) => state.resetSubtitleSettings);
    const preview = useCallback((patch: Partial<AppSettings>) => useSubtitleDraft.setState(patch), []);
    const save = useCallback((patch: Partial<AppSettings>) => {
        updateSettings(patch);
        useSubtitleDraft.setState({}, true);
    }, [updateSettings]);

    function confirmReset() {
        showDialog(
            'Reset subtitle appearance',
            'This will reset subtitle appearance to default. Continue?',
            [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Reset', style: 'destructive', onPress: resetSubtitleSettings },
            ]
        );
    }

    function selectSubtitleStyle(key: typeof SUBTITLE_STYLES[number]['key']) {
        if (key === 'box') {
            updateSettings({ subtitleBackgroundColor: '#000000', subtitleEdgeStyle: 'none' });
        } else {
            updateSettings({ subtitleBackgroundColor: 'transparent', subtitleEdgeStyle: key });
        }
    }

    const subtitleStyle = settings.subtitleEdgeStyle === 'outline'
        ? 'outline'
        : settings.subtitleBackgroundColor !== 'transparent' ? 'box' : 'none';

    return (
        <ListGroup onPlayer={onPlayer} bare={onPlayer}>
            <ChipRow title="Font" onPlayer={onPlayer}>
                <View style={styles.chips}>
                    {[
                        { key: SUBTITLE_FONT_FAMILY, label: 'Atkinson Hyperlegible' },
                        { key: 'sans-serif', label: 'System' },
                    ].map((opt) => (
                        <Chip
                            style={styles.chipFill}
                            key={opt.key}
                            label={opt.label}
                            onPlayer={onPlayer}
                            selected={settings.subtitleFontFamily === opt.key}
                            onPress={() => updateSettings({ subtitleFontFamily: opt.key })}
                        />
                    ))}
                </View>
            </ChipRow>
            <SliderRow
                onPlayer={onPlayer}
                title="Size"
                caption={IS_TV ? undefined : 'Pinch subtitles in the player to resize'}
                format={size => `${Math.round(size)} px`}
                minimumValue={12}
                maximumValue={40}
                tvStep={2}
                value={settings.subtitleFontSize}
                onDrag={size => { fontSizeSV.value = size; }}
                onCommit={size => save({ subtitleFontSize: Math.round(size) })}
            />
            <SliderRow
                onPlayer={onPlayer}
                title="Weight"
                format={weight => String(Math.round(weight))}
                minimumValue={300}
                maximumValue={900}
                step={100}
                value={settings.subtitleFontWeight}
                onDrag={subtitleFontWeight => preview({ subtitleFontWeight })}
                onCommit={subtitleFontWeight => save({ subtitleFontWeight })}
            />
            <ChipRow title="Colour" onPlayer={onPlayer}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.swatchRow}>
                    {SUBTITLE_COLORS.map(color => {
                        const selected = settings.subtitleColor === color.value;
                        return (
                            <Touchable
                                key={color.value}
                                onPress={() => updateSettings({ subtitleColor: color.value })}
                                scaleTo={0.9}
                                onPlayer={onPlayer}
                                // A colour, not a control: it grows, its ring says which is chosen.
                                tvFocus="picture"
                                accessibilityRole="button"
                                accessibilityLabel={color.name}
                                accessibilityState={{ selected }}
                                style={[styles.swatchRing, selected && { borderColor: colors.primary }]}
                            >
                                <View style={[styles.swatch, { backgroundColor: color.value, borderColor: colors.border }]} />
                            </Touchable>
                        );
                    })}
                </ScrollView>
            </ChipRow>
            <ChipRow title="Style" onPlayer={onPlayer}>
                <View style={styles.chips}>
                    {SUBTITLE_STYLES.map(opt => (
                        <Chip
                            style={styles.chipFill}
                            key={opt.key}
                            label={opt.label}
                            onPlayer={onPlayer}
                            selected={subtitleStyle === opt.key}
                            onPress={() => selectSubtitleStyle(opt.key)}
                        />
                    ))}
                </View>
            </ChipRow>
            {settings.subtitleEdgeStyle === 'outline' && (
                <SliderRow
                    onPlayer={onPlayer}
                    title="Outline width"
                    format={width => width.toFixed(1)}
                    minimumValue={0.5}
                    maximumValue={6}
                    tvStep={0.5}
                    value={settings.subtitleOutlineWidth}
                    onDrag={subtitleOutlineWidth => preview({ subtitleOutlineWidth })}
                    onCommit={subtitleOutlineWidth => save({ subtitleOutlineWidth })}
                />
            )}
            {settings.subtitleBackgroundColor !== 'transparent' && (
                <SliderRow
                    onPlayer={onPlayer}
                    title="Background opacity"
                    format={opacity => `${Math.round(opacity * 100)}%`}
                    minimumValue={0}
                    maximumValue={1}
                    tvStep={0.1}
                    value={settings.subtitleBackgroundOpacity}
                    onDrag={subtitleBackgroundOpacity => preview({ subtitleBackgroundOpacity })}
                    onCommit={subtitleBackgroundOpacity => save({ subtitleBackgroundOpacity })}
                />
            )}
            <ListRow
                onPlayer={onPlayer}
                icon="rotate-ccw"
                title={RESET_LABEL}
                caption="Subtitle appearance"
                onPress={confirmReset}
            />
        </ListGroup>
    );
});

const styles = StyleSheet.create({
    flex: { flex: 1 },
    regular: { fontWeight: '400' },
    tnum: { fontVariant: ['tabular-nums'] },
    block: {
        paddingHorizontal: metrics.space.lg,
        paddingVertical: metrics.space.md,
        gap: metrics.space.sm,
    },
    blockHeader: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.md },
    slider: { width: '100%', height: metrics.touch },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: metrics.space.sm },
    // Chips stretch to fill each line, so a row of them spans the card like the theme switch.
    chipFill: { flexGrow: 1 },
    swatchRow: { gap: metrics.space.xs },
    swatchRing: {
        width: metrics.touch,
        height: metrics.touch,
        borderRadius: metrics.touch / 2,
        borderWidth: 2,
        borderColor: 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
    },
    swatch: {
        width: 32,
        height: 32,
        borderRadius: 16,
        borderWidth: StyleSheet.hairlineWidth,
    },
    previewLayer: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
    previewText: { textAlign: 'center', includeFontPadding: false },
});

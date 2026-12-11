import React, { useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Image } from 'react-native';
import Slider from '@react-native-community/slider';
import Animated, { SharedValue, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { SUBTITLE_FONT_FAMILY, useAppStore } from '@/store/appStore';
import { SUBTITLE_COLORS } from '@/utils/constants';
import { Chip, ListGroup, ListRow, Touchable, useUiTheme } from '@/components/ui';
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

type SliderProps = React.ComponentProps<typeof Slider>;

export function SliderRow({ title, valueText, caption, tvStep, onPlayer, ...slider }: SliderProps & {
    title: string;
    valueText?: string;
    caption?: string;
    /** TV step where the slider has none (continuous). */
    tvStep?: number;
    onPlayer?: boolean;
}) {
    const { colors } = useUiTheme(onPlayer);
    const { minimumValue = 0, maximumValue = 1, step, value = minimumValue, onValueChange, onSlidingComplete } = slider;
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
                        value={value}
                        min={minimumValue}
                        max={maximumValue}
                        step={tvStep ?? step ?? 1}
                        format={() => valueText ?? String(value)}
                        onChange={v => {
                            onValueChange?.(v);
                            onSlidingComplete?.(v);
                        }}
                        accessibilityLabel={title}
                    />
                ) : !!valueText && <Text style={[type.body, styles.tnum, { color: colors.textSecondary }]}>{valueText}</Text>}
            </View>
            {!IS_TV && <Slider
                style={styles.slider}
                accessibilityLabel={title}
                minimumTrackTintColor={colors.primary}
                maximumTrackTintColor={colors.fillStrong}
                thumbTintColor={colors.primary}
                {...slider}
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

// Local state so dragging only re-renders this slider; the preview follows via the shared value.
const FontSizeSliderControl = React.memo(({ fontSizeSV, onFinalChange, onPlayer }: {
    fontSizeSV: SharedValue<number>;
    onFinalChange: (size: number) => void;
    onPlayer?: boolean;
}) => {
    const [displaySize, setDisplaySize] = React.useState(fontSizeSV.value);
    return (
        <SliderRow
            onPlayer={onPlayer}
            title="Size"
            caption={IS_TV ? undefined : 'Pinch subtitles in the player to resize'}
            valueText={`${Math.round(displaySize)} px`}
            minimumValue={12}
            maximumValue={40}
            tvStep={2}
            value={displaySize}
            onValueChange={(val) => {
                fontSizeSV.value = val;
                setDisplaySize(val);
            }}
            onSlidingComplete={(val) => onFinalChange(Math.round(val))}
        />
    );
});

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
export const SubtitleSample = React.memo(({ fontSizeSV, settings, frameW, playerW, playerH, fill }: {
    /** The editor: the still covers (crops) the whole frame instead of fitting inside it. */
    fill?: boolean;
    fontSizeSV: SharedValue<number>;
    settings: AppSettings;
    frameW: number;
    playerW: number;
    playerH: number;
}) => {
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
            <View style={[styles.previewLayer, { paddingHorizontal: g.sideMargin, transform: [{ translateY: g.offsetY }] }]}>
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
    // Stable, so the memoised slider skips this component's re-renders.
    const setSubtitleFontSize = useCallback((subtitleFontSize: number) => updateSettings({ subtitleFontSize }), [updateSettings]);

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
            <FontSizeSliderControl fontSizeSV={fontSizeSV} onFinalChange={setSubtitleFontSize} onPlayer={onPlayer} />
            <SliderRow
                onPlayer={onPlayer}
                title="Weight"
                valueText={String(Math.round(settings.subtitleFontWeight))}
                minimumValue={300}
                maximumValue={900}
                step={100}
                value={settings.subtitleFontWeight}
                onValueChange={subtitleFontWeight => updateSettings({ subtitleFontWeight })}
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
                    valueText={settings.subtitleOutlineWidth.toFixed(1)}
                    minimumValue={0.5}
                    maximumValue={6}
                    tvStep={0.5}
                    value={settings.subtitleOutlineWidth}
                    onValueChange={subtitleOutlineWidth => updateSettings({ subtitleOutlineWidth })}
                />
            )}
            {settings.subtitleBackgroundColor !== 'transparent' && (
                <SliderRow
                    onPlayer={onPlayer}
                    title="Background opacity"
                    valueText={`${Math.round(settings.subtitleBackgroundOpacity * 100)}%`}
                    minimumValue={0}
                    maximumValue={1}
                    tvStep={0.1}
                    value={settings.subtitleBackgroundOpacity}
                    onValueChange={subtitleBackgroundOpacity => updateSettings({ subtitleBackgroundOpacity })}
                />
            )}
            <ListRow
                onPlayer={onPlayer}
                icon="rotate-ccw"
                title={RESET_LABEL}
                caption="Subtitle appearance"
                onPress={resetSubtitleSettings}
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

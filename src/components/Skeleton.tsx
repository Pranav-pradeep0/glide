/**
 * Placeholder rows shown while a list loads, shaped like the real rows so nothing jumps
 * when they arrive. Placeholders show only after 300 ms (a fast load flashes nothing), then
 * fade in over 120 ms; one shared pulse on the UI thread fades every bone on screen together.
 * With less motion the bones appear at once and sit still (docs/ux-overhaul.md §12.3).
 */
import React, { useEffect } from 'react';
import { useLessMotion } from '@/hooks/useLessMotion';
import { DimensionValue, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
    cancelAnimation,
    Easing,
    makeMutable,
    ReduceMotion,
    useAnimatedStyle,
    useSharedValue,
    withDelay,
    withRepeat,
    withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/hooks/useTheme';
import { metrics } from '@/theme/theme';

const { space, radius } = metrics;
const GRID_HALF_GAP = metrics.grid.halfGap; // as in VideoRow / MusicScreen grids

interface Shape {
    /** The artwork bone. */
    thumb: ViewStyle;
    /** Row padding and height, matching the real row; unset for a two-column card. */
    row?: ViewStyle;
    /** List side padding, matching the real list's contentContainerStyle. */
    gutter: number;
}

const SHAPES = {
    /** VideoRow. */
    video: {
        thumb: { width: 128, height: 72, borderRadius: radius.sm },
        row: { paddingVertical: space.sm, paddingLeft: space.sm, marginBottom: 2 },
        gutter: metrics.gutter - space.sm,
    },
    /** VideoCard. */
    videoCard: { thumb: { aspectRatio: 16 / 9, borderRadius: radius.sm }, gutter: metrics.gutter - GRID_HALF_GAP },
    /** FoldersScreen list row. */
    folder: {
        thumb: { width: 88, height: 56, borderRadius: radius.sm },
        row: { minHeight: 72, padding: space.sm, marginBottom: 2 },
        gutter: metrics.gutter - space.sm,
    },
    /** FoldersScreen grid card. */
    folderCard: { thumb: { aspectRatio: 16 / 10, borderRadius: radius.sm }, gutter: metrics.gutter - GRID_HALF_GAP },
    /** TrackRow. */
    track: {
        thumb: { width: 44, height: 44, borderRadius: radius.sm },
        row: { minHeight: 58, paddingVertical: space.xs, paddingHorizontal: space.sm },
        gutter: metrics.gutter,
    },
    /** MusicScreen artist row. */
    artist: {
        thumb: { width: 48, height: 48, borderRadius: 24 },
        row: { minHeight: 64, padding: space.sm },
        gutter: metrics.gutter,
    },
    /** MusicScreen folder row. */
    musicFolder: {
        thumb: { width: 48, height: 48, borderRadius: radius.sm },
        row: { minHeight: 64, padding: space.sm },
        gutter: metrics.gutter,
    },
    /** MusicScreen album card. */
    album: { thumb: { aspectRatio: 1, borderRadius: radius.card }, gutter: metrics.gutter - GRID_HALF_GAP },
} satisfies Record<string, Shape>;

type SkeletonKind = keyof typeof SHAPES;

// Varied title widths so the rows read as text, not a barcode.
const TITLE_WIDTHS: DimensionValue[] = ['72%', '54%', '84%', '63%', '78%', '46%'];
const ROWS = 10;
const CARDS = 6;
const PULSE_MS = 900;
const SHOW_DELAY_MS = 300;
const FADE_MS = 120;

/** The one pulse every bone on screen shares; it runs only while a placeholder that pulses is mounted. */
const pulse = makeMutable(1);
let pulsing = 0;

function usePulseClock(on: boolean) {
    useEffect(() => {
        if (!on) {return;}
        if (pulsing++ === 0) {
            pulse.value = withRepeat(withTiming(0.5, { duration: PULSE_MS, easing: Easing.inOut(Easing.ease) }), -1, true);
        }
        return () => {
            if (--pulsing === 0) {
                cancelAnimation(pulse);
                pulse.value = 1;
            }
        };
    }, [on]);
}

/** A placeholder's opacity: hidden for 300 ms, a 120 ms fade in, then the shared pulse (still with less motion). */
export function usePulseStyle() {
    const lessMotion = useLessMotion();
    const shown = useSharedValue(0);
    usePulseClock(!lessMotion);

    // The delay isn't motion: it holds with animations off too, only the fade goes.
    useEffect(() => {
        shown.value = withDelay(
            SHOW_DELAY_MS,
            withTiming(1, { duration: lessMotion ? 0 : FADE_MS, reduceMotion: ReduceMotion.Never }),
            ReduceMotion.Never,
        );
    }, [lessMotion, shown]);

    return useAnimatedStyle(() => ({ opacity: shown.value * (lessMotion ? 1 : pulse.value) }));
}

/** Bones laid out by the caller, under the shared delay and pulse; screen readers skip them. */
export function Bones({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
    const pulseStyle = usePulseStyle();
    return <Animated.View style={[style, pulseStyle]} importantForAccessibility="no-hide-descendants">{children}</Animated.View>;
}

export function SkeletonList({ kind }: { kind: SkeletonKind }) {
    const { colors } = useTheme();
    const pulseStyle = usePulseStyle();

    const shape: Shape = SHAPES[kind];
    const bone = { backgroundColor: colors.fillStrong };
    const lines = (i: number, row: boolean) => (
        <View style={[styles.lines, row && styles.rowLines]}>
            <View style={[styles.title, bone, { width: TITLE_WIDTHS[i % TITLE_WIDTHS.length] }]} />
            <View style={[styles.caption, bone]} />
        </View>
    );

    return (
        <View
            style={[styles.container, { paddingHorizontal: shape.gutter }]}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Loading"
            accessibilityState={{ busy: true }}
        >
            <Animated.View
                style={[shape.row ? null : styles.grid, pulseStyle]}
                importantForAccessibility="no-hide-descendants"
            >
                {Array.from({ length: shape.row ? ROWS : CARDS }, (_, i) =>
                    shape.row ? (
                        <View key={i} style={[styles.row, shape.row]}>
                            <View style={[shape.thumb, bone]} />
                            {lines(i, true)}
                        </View>
                    ) : (
                        <View key={i} style={styles.cell}>
                            <View style={[shape.thumb, bone]} />
                            {lines(i, false)}
                        </View>
                    ),
                )}
            </Animated.View>
        </View>
    );
}

// Bones are the text's cap height, centred in its line box (type.row 20, type.caption 16).
const styles = StyleSheet.create({
    container: { flex: 1, overflow: 'hidden' },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    cell: { width: `${100 / metrics.grid.columns}%`, paddingHorizontal: GRID_HALF_GAP, paddingBottom: space.lg, gap: space.sm },
    lines: { gap: 2 },
    rowLines: { flex: 1 },
    title: { height: 12, marginVertical: 4, borderRadius: radius.xs },
    caption: { width: '38%', height: 9, marginVertical: 3.5, borderRadius: radius.xs },
});

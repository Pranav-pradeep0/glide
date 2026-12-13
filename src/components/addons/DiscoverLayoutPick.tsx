// TV Discover: choosing rows or the wheel (docs/ux-overhaul.md §12.9 part 4). The small previews
// are drawn from plain shapes, shared by the first-time card and Settings.
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { Gradient, Touchable } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useTvFocusScope } from '@/hooks/video-player/useTvRemote';

export type DiscoverLayout = 'rows' | 'wheel';

const POSTER = '#40445a';
const BAR = 'rgba(255,255,255,.5)';
const CLEAR = 'rgba(17,17,17,0)';

function Box({ left, top, width, height, bg, opacity, radius = 4, shadow }: { left: number; top: number; width: number; height: number; bg: string; opacity?: number; radius?: number; shadow?: boolean }) {
    return <View style={[styles.abs, { left, top, width, height, borderRadius: radius, backgroundColor: bg, opacity }, shadow && styles.lift]} />;
}

// Wheel posters: x, y, width, height, opacity (from the board).
const WHEEL: [number, number, number, number, number][] = [
    [0, 51, 25, 37, 0.51], [25, 53, 28, 42, 0.64], [49, 60, 31, 46, 0.77], [90, 95, 31, 46, 0.77], [106, 120, 28, 42, 0.64],
];

/** Static: drawn once, never re-rendered. 272 x 153. */
export const LayoutPreview = React.memo(function LayoutPreview({ layout, dim, ring }: { layout: DiscoverLayout; dim?: boolean; ring?: boolean }) {
    const rows = layout === 'rows';
    return (
        <View style={[styles.pv, dim && styles.dim, ring && styles.ring]}>
            <Gradient colors={['#3a3f52', '#14151a']} style={[styles.abs, { left: 0, top: 0, width: 272, height: rows ? 80 : 153 }]} />
            {rows ? (
                <>
                    <Gradient horizontal colors={['#111111', 'rgba(17,17,17,.3)', CLEAR]} locations={[0, 0.6, 1]} style={[styles.abs, { left: 0, top: 0, width: 272, height: 82 }]} />
                    <Gradient colors={[CLEAR, '#111111']} style={[styles.abs, { left: 0, top: 41, width: 272, height: 41 }]} />
                    <Box left={12} top={22} width={80} height={9} radius={3} bg="#fff" />
                    <Box left={12} top={36} width={54} height={5} radius={2} bg={BAR} />
                    <Text allowFontScaling={false} style={[styles.abs, styles.name, { left: 12, top: 78 }]}>Popular</Text>
                    {[12, 56, 100, 144, 188, 232].map((x, i) => <Box key={x} left={x} top={92} width={38} height={57} bg={POSTER} opacity={i === 1 ? 1 : 0.45} />)}
                </>
            ) : (
                <>
                    <Gradient horizontal colors={['rgba(17,17,17,.9)', 'rgba(17,17,17,.4)', CLEAR]} locations={[0, 0.5, 0.8]} style={[styles.abs, { left: 0, top: 0, width: 272, height: 153 }]} />
                    <Box left={12} top={14} width={70} height={9} radius={3} bg="#fff" />
                    <Box left={12} top={28} width={50} height={5} radius={2} bg={BAR} />
                    <View style={[styles.abs, { left: 10, top: 116 }]}>
                        <Text allowFontScaling={false} style={styles.near}>Trending</Text>
                        <Text allowFontScaling={false} style={styles.name}>Popular</Text>
                        <Text allowFontScaling={false} style={styles.near}>New releases</Text>
                    </View>
                    {WHEEL.map(([x, y, w, h, o]) => <Box key={x} left={x} top={y} width={w} height={h} bg={POSTER} opacity={o} />)}
                    <Box left={69} top={71} width={36} height={55} bg={POSTER} shadow />
                </>
            )}
        </View>
    );
});

const CHOICES: DiscoverLayout[] = ['rows', 'wheel'];
const LABEL = { rows: 'Rows', wheel: 'Wheel' } as const;

/**
 * The first time Discover has titles (TV): a card over the dimmed screen. OK picks; Back keeps Rows.
 * The remote stays on the tiles (useTvFocusScope) until `onPick`.
 */
export function DiscoverLayoutCard({ onPick }: { onPick: (layout: DiscoverLayout) => void }) {
    const { colors } = useTheme();
    const ref = useRef<HostInstance>(null);
    useTvFocusScope(ref, true);
    // Mounted only while open, and the last listener added answers Back first.
    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => { onPick('rows'); return true; });
        return () => sub.remove();
    }, [onPick]);
    return (
        <View style={styles.wrap} pointerEvents="box-none">
            {/* One black layer; no blur. */}
            <View style={[StyleSheet.absoluteFill, styles.shade]} pointerEvents="none" />
            <View ref={ref} collapsable={false} style={styles.card} accessibilityRole="alert">
                <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">How should Discover look?</Text>
                <View style={styles.tiles}>
                    {CHOICES.map(c => (
                        <Touchable key={c} onPress={() => onPick(c)} preferFocus={c === 'rows'} accessibilityLabel={LABEL[c]} style={styles.tile}>
                            {focused => (
                                <>
                                    <LayoutPreview layout={c} />
                                    <Text style={[styles.tileName, { color: focused ? colors.onPrimary : colors.text }]}>{LABEL[c]}</Text>
                                </>
                            )}
                        </Touchable>
                    ))}
                </View>
                <Text style={[styles.note, { color: colors.textSecondary }]}>You can change this later in Settings.</Text>
            </View>
        </View>
    );
}

/** Settings: both previews side by side, the chosen one ringed, the other faded. */
export function LayoutPreviews({ value }: { value: DiscoverLayout }) {
    // The drawings are fixed at 272 x 153; Settings' pane can be narrower than two side by side,
    // so both shrink together to fit it (one re-render, once the pane's width is known).
    const [scale, setScale] = useState(1);
    const fit = (width: number) => setScale(Math.min(1, (width - 2 * PREVIEWS_PAD - PREVIEWS_GAP) / (2 * 272)));
    return (
        <View style={styles.previews} onLayout={e => fit(e.nativeEvent.layout.width)}>
            {CHOICES.map(c => (
                <View key={c} style={{ width: 272 * scale, height: 153 * scale }}>
                    <View style={{ transform: [{ scale }], transformOrigin: 'top left' }}>
                        <LayoutPreview layout={c} dim={c !== value} ring={c === value} />
                    </View>
                </View>
            ))}
        </View>
    );
}

const PREVIEWS_PAD = 16;
const PREVIEWS_GAP = 20;

const styles = StyleSheet.create({
    abs: { position: 'absolute' },
    pv: { width: 272, height: 153, borderRadius: 10, overflow: 'hidden', backgroundColor: '#111111' },
    dim: { opacity: 0.55 },
    ring: { borderWidth: 2, borderColor: '#fff' },
    lift: { boxShadow: '0 8px 14px rgba(0,0,0,.7)' },
    name: { fontSize: 10, lineHeight: 12, fontWeight: '700', color: '#fff' },
    near: { fontSize: 7, lineHeight: 9, fontWeight: '600', color: 'rgba(255,255,255,.4)' },
    wrap: { ...StyleSheet.absoluteFill, zIndex: 10, alignItems: 'center', justifyContent: 'center' },
    shade: { backgroundColor: 'rgba(0,0,0,.72)' },
    card: { alignItems: 'center', gap: 26 },
    title: { fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.4 },
    tiles: { flexDirection: 'row', gap: 28 },
    tile: { width: 300, alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,.06)' },
    tileName: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
    note: { fontSize: 14, lineHeight: 20 },
    previews: { flexDirection: 'row', gap: PREVIEWS_GAP, paddingHorizontal: PREVIEWS_PAD, paddingTop: 18, alignItems: 'flex-start' },
});

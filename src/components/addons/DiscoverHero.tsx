// Phone Discover's top (board page 3 phone-discover): a large featured title over its picture with
// Play and Details and page dots, "Discover" and the search button over it, and the type chips; then
// Continue watching as wide cards, each with a small Resume pill.
import React, { useState } from 'react';
import { FlatList, Image, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Polygon } from 'react-native-svg';
import { Button, Gradient, IconButton, Touchable } from '@/components/ui';
import { joinMeta } from '@/components/VideoRow';
import { useTheme } from '@/hooks/useTheme';
import { imageSource } from '@/services/addons/http';
import { typeLabel } from '@/services/addons/parse';
import type { MetaPreview } from '@/services/addons/types';
import { metrics, type } from '@/theme/theme';

/** Board: the featured block is 540 high on a 390 wide phone. */
const HERO_RATIO = 540 / 390;
/** How many titles the featured block pages through. */
export const FEATURED = 5;

export function DiscoverHero({ items, chips, onSearch, onPlay, onDetails }: {
    items: MetaPreview[];
    chips: React.ReactNode;
    onSearch: () => void;
    onPlay: (item: MetaPreview) => void;
    onDetails: (item: MetaPreview) => void;
}) {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const height = Math.round(width * HERO_RATIO);
    const [page, setPage] = useState(0);
    return (
        <View style={{ height, backgroundColor: colors.surfaceVariant }}>
            <FlatList
                horizontal
                pagingEnabled
                data={items}
                keyExtractor={i => `${i.type}/${i.id}`}
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={e => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
                renderItem={({ item }) => <Featured item={item} width={width} height={height} onPlay={onPlay} onDetails={onDetails} />}
            />
            <View style={[styles.bar, { top: insets.top + 4 }]} pointerEvents="box-none">
                <Text style={styles.heading} accessibilityRole="header">Discover</Text>
                <IconButton icon="search" onPress={onSearch} accessibilityLabel="Search films and shows" color="#fff" fill="rgba(0,0,0,0.35)" />
            </View>
            <View style={[styles.chips, { top: insets.top + 54 }]} pointerEvents="box-none">
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>{chips}</ScrollView>
            </View>
            {items.length > 1 && (
                <View style={styles.dots} pointerEvents="none">
                    {items.map((i, n) => <View key={`${i.type}/${i.id}`} style={[styles.dot, n === page && styles.dotOn]} />)}
                </View>
            )}
        </View>
    );
}

function Featured({ item, width, height, onPlay, onDetails }: {
    item: MetaPreview; width: number; height: number; onPlay: (i: MetaPreview) => void; onDetails: (i: MetaPreview) => void;
}) {
    const picture = item.background ?? item.poster;
    const info = joinMeta(item.releaseInfo, item.genres[0] ?? typeLabel(item.type), item.imdbRating && `★ ${item.imdbRating}`);
    return (
        <View style={{ width, height }}>
            {!!picture && <Image source={imageSource(picture)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
            {/* Board: dark at the top for the heading, clear in the middle, black at the foot for the title. */}
            <Gradient colors={['rgba(0,0,0,0.7)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.88)', '#000']} locations={[0, 0.26, 0.48, 0.82, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            <View style={styles.foot}>
                <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
                {!!info && <Text style={[type.caption, styles.info]} numberOfLines={1}>{info}</Text>}
                <View style={styles.buttons}>
                    <Button label="Play" icon="play" variant="primary" size="lg" onPress={() => onPlay(item)} style={styles.flex} />
                    <Button label="Details" size="lg" onPress={() => onDetails(item)} style={[styles.flex, styles.details]} />
                </View>
            </View>
        </View>
    );
}

/** Continue watching on the phone: wide cards with the picture and a small Resume pill ("S1 E2 · 6 min left"). */
export function ContinueCards({ items, onOpen }: {
    items: { key: string; name: string; picture?: string; line: string; progress: number }[];
    onOpen: (key: string) => void;
}) {
    const { colors } = useTheme();
    return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cards}>
            {items.map(i => (
                <Touchable key={i.key} onPress={() => onOpen(i.key)} accessibilityLabel={`${i.name}, ${i.line}`} style={styles.card}>
                    <View style={[styles.cardPicture, { backgroundColor: colors.surfaceVariant }]}>
                        {!!i.picture && <Image source={imageSource(i.picture)} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />}
                        <View style={styles.pill}>
                            <Ring progress={i.progress} />
                            <Text style={styles.pillText} numberOfLines={1}>{i.line}</Text>
                        </View>
                    </View>
                    <Text style={[type.row, styles.cardName, { color: colors.text }]} numberOfLines={1}>{i.name}</Text>
                </Touchable>
            ))}
        </ScrollView>
    );
}

/** The Resume ring, small (22 dp), black on the white pill. */
function Ring({ progress }: { progress: number }) {
    const r = 9;
    const c = 2 * Math.PI * r;
    return (
        <Svg width={22} height={22} viewBox="0 0 22 22">
            <Circle cx={11} cy={11} r={r} fill="none" stroke="#000" strokeOpacity={0.15} strokeWidth={2.5} />
            <Circle cx={11} cy={11} r={r} fill="none" stroke="#000" strokeWidth={2.5} strokeLinecap="round"
                strokeDasharray={`${c * Math.min(1, progress)} ${c}`} transform="rotate(-90 11 11)" />
            <Polygon points="9,7 15.5,11 9,15" fill="#000" />
        </Svg>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    bar: { position: 'absolute', left: metrics.gutter, right: 4, flexDirection: 'row', alignItems: 'center' },
    heading: { flex: 1, fontSize: 26, lineHeight: 32, fontWeight: '700', letterSpacing: -0.4, color: '#fff' },
    chips: { position: 'absolute', left: 0, right: 0 },
    chipRow: { gap: metrics.space.sm, paddingHorizontal: metrics.gutter },
    foot: { position: 'absolute', left: metrics.gutter, right: metrics.gutter, bottom: 28, alignItems: 'center', gap: 10 },
    name: { fontSize: 34, lineHeight: 38, fontWeight: '700', letterSpacing: -0.8, color: '#fff', textAlign: 'center' },
    info: { color: 'rgba(255,255,255,0.78)' },
    buttons: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 6 },
    details: { backgroundColor: 'rgba(255,255,255,0.16)' },
    dots: { position: 'absolute', bottom: 12, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6 },
    dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)' },
    dotOn: { width: 18, backgroundColor: '#fff' },
    cards: { gap: 12, paddingHorizontal: metrics.gutter },
    card: { width: 250, gap: 8 },
    cardPicture: { width: 250, height: 141, borderRadius: 16, overflow: 'hidden' },
    pill: {
        position: 'absolute', left: 8, bottom: 8, height: 30, paddingLeft: 4, paddingRight: 12, borderRadius: 15,
        flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.95)', maxWidth: 234,
    },
    pillText: { fontSize: 12, fontWeight: '600', color: '#000', flexShrink: 1 },
    cardName: { fontWeight: '500', paddingLeft: 2 },
});

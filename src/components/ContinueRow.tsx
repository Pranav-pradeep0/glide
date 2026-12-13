// Continue watching, one look for Discover and Telegram (board 3). Phone: wide cards with the picture
// and a small Resume pill. TV: wide pictures with the progress, the name and the time left under them.
import React, { useRef } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Polygon } from 'react-native-svg';
import { Gradient, IconButton, PictureRow, Touchable } from '@/components/ui';
import { joinMeta } from '@/components/VideoRow';
import { RowHeader } from '@/components/addons/Posters';
import { TV_ROW_TOP } from '@/components/addons/DiscoverHero';
import { useTheme } from '@/hooks/useTheme';
import { useThumbnail } from '@/hooks/useThumbnails';
import { useTvRow } from '@/hooks/video-player/useTvRemote';
import { imageSource } from '@/services/addons/http';
import { metrics, type } from '@/theme/theme';
import { IS_TV } from '@/utils/tv';

export type ContinueItem = {
    key: string;
    name: string;
    /** "S1 E2 · 6 min left"; empty when there is nothing to say. */
    line: string;
    progress: number;
    /** An image address (an addon's picture), or else a frame of the local video. */
    picture?: string;
    videoPath?: string;
    frameMs?: number;
};

type Handlers = {
    onOpen: (key: string) => void;
    /** More on the picture (phone) or hold OK (TV): Start over, Mark as watched, Remove. */
    onMore: (key: string) => void;
    onFocusItem?: (key: string) => void;
};

/** The card's picture: the image, or the video's frame (the same loader the library's cards use). */
function CardPicture({ item }: { item: ContinueItem }) {
    const { thumbnail } = useThumbnail(item.picture ? undefined : item.videoPath, item.frameMs);
    const source = item.picture ? imageSource(item.picture) : thumbnail ? { uri: thumbnail } : undefined;
    return source ? <Image source={source} resizeMethod="resize" resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors /> : null;
}

const PhoneCard = React.memo(function PhoneCard({ item, onOpen, onMore }: { item: ContinueItem } & Handlers) {
    const { colors } = useTheme();
    const line = item.line || 'Resume';
    return (
        <Touchable onPress={() => onOpen(item.key)} onLongPress={() => onMore(item.key)} accessibilityLabel={`${item.name}, ${line}`} style={styles.card}>
            <View style={[styles.cardPicture, { backgroundColor: colors.surfaceVariant }]}>
                <CardPicture item={item} />
                <Gradient colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)']} locations={[0, 0.35]} style={StyleSheet.absoluteFill} pointerEvents="none" />
                <IconButton icon="more-horizontal" iconSize={20} color="#fff" onPress={() => onMore(item.key)} accessibilityLabel="More" style={styles.cardMore} />
                <View style={styles.pill}>
                    <Ring progress={item.progress} />
                    <Text style={styles.pillText} numberOfLines={1}>{line}</Text>
                </View>
            </View>
            <Text style={[type.row, styles.cardName, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
        </Touchable>
    );
});

const TvCard = React.memo(function TvCard({ item, onOpen, onMore, onFocusItem, preferFocus }: { item: ContinueItem; preferFocus?: boolean } & Handlers) {
    const { colors } = useTheme();
    return (
        <Touchable onPress={() => onOpen(item.key)} onLongPress={() => onMore(item.key)} onFocus={() => onFocusItem?.(item.key)} tvFocus="picture" preferFocus={preferFocus} accessibilityLabel={joinMeta(item.name, item.line) || item.name} style={styles.cardTv}>
            <>
                <View style={[styles.cardTvPicture, { backgroundColor: colors.surfaceVariant }]}>
                    <CardPicture item={item} />
                    <View style={styles.cardTvTrack}><View style={[styles.cardTvFill, { width: `${item.progress * 100}%` }]} /></View>
                </View>
                <Text style={[type.row, styles.cardTvName, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
                {!!item.line && <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>{item.line}</Text>}
            </>
        </Touchable>
    );
});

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

/**
 * A row with its title line. TV: one row for the remote (useTvRow), so Down from the row above goes
 * into its pictures and the row scrolls sideways with the focus. `top`: where the page puts the row
 * on Up / Down (-1 leaves the page alone).
 */
export function TvRowBox({ posters, top = TV_ROW_TOP, children }: { posters: unknown; top?: number; children: React.ReactNode }) {
    const ref = useRef<React.ComponentRef<typeof View>>(null);
    useTvRow(ref, posters, top);
    return <View ref={ref} collapsable={false} style={styles.row}>{children}</View>;
}

/** "Continue watching" with its title line; nothing when there are no items. */
export const ContinueRow = React.memo(function ContinueRow({ items, onOpen, onMore, onFocusItem, top, preferFocus }: { items: ContinueItem[]; top?: number; /** TV: the first card takes the focus on mount. */ preferFocus?: boolean } & Handlers) {
    if (items.length === 0) { return null; }
    if (IS_TV) {
        return (
            <TvRowBox posters={true} top={top}>
                <RowHeader title="Continue watching" />
                <PictureRow>
                    <ScrollView scrollsChildToFocus={false} horizontal showsHorizontalScrollIndicator={false} style={styles.cardsTv} contentContainerStyle={styles.cardsTvBody}>
                        {items.map((i, n) => <TvCard key={i.key} item={i} onOpen={onOpen} onMore={onMore} onFocusItem={onFocusItem} preferFocus={preferFocus && n === 0} />)}
                    </ScrollView>
                </PictureRow>
            </TvRowBox>
        );
    }
    return (
        <View style={styles.row}>
            <RowHeader title="Continue watching" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cards}>
                {items.map(i => <PhoneCard key={i.key} item={i} onOpen={onOpen} onMore={onMore} />)}
            </ScrollView>
        </View>
    );
});

const CARD = { w: 240, h: 135 };
const CARD_GAP = 24;

const styles = StyleSheet.create({
    // Board: 12 from a row's title to its pictures, 26 from the pictures to the next title.
    row: { gap: IS_TV ? metrics.space.sm : metrics.space.md, paddingBottom: metrics.space.xl },
    cards: { gap: 12, paddingHorizontal: metrics.gutter },
    card: { width: 250, gap: 8 },
    cardPicture: { width: 250, height: 141, borderRadius: 16, overflow: 'hidden' },
    // Board 6 phone-more-card: top right of the picture, a 40 dp touch box 4 dp in.
    cardMore: { position: 'absolute', top: 0, right: 0 },
    pill: {
        position: 'absolute', left: 8, bottom: 8, height: 30, paddingLeft: 4, paddingRight: 12, borderRadius: 15,
        flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.95)', maxWidth: 234,
    },
    pillText: { fontSize: 12, fontWeight: '600', color: '#000', flexShrink: 1 },
    cardName: { fontWeight: '500', paddingLeft: 2 },
    cardsTv: { marginTop: -36, flexGrow: 0 },
    // Room for the focused card's grow, which the row would clip; pulled up under the title.
    cardsTvBody: { gap: CARD_GAP, paddingHorizontal: metrics.gutter, paddingVertical: 48 },
    cardTv: { width: CARD.w },
    cardTvPicture: { width: CARD.w, height: CARD.h, borderRadius: 10, overflow: 'hidden', justifyContent: 'flex-end' },
    cardTvTrack: { height: 4, backgroundColor: 'rgba(255,255,255,0.25)' },
    cardTvFill: { height: 4, backgroundColor: '#fff' },
    cardTvName: { marginTop: metrics.space.sm, fontWeight: '600' },
});

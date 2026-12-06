import React, { useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View, type HostInstance } from 'react-native';
import Feather from '@react-native-vector-icons/feather';
import { Button } from '@/components/ui';
import { metrics, playerTheme, type } from '@/theme/theme';
import { describePlayerError } from '@/utils/playerErrors';
import { useTvFocusScope } from '@/hooks/video-player/useTvRemote';
import { IS_TV } from '@/utils/tv';
import { Backdrop, cardStyle } from './PlayerMessages';

const { colors } = playerTheme;

interface Props {
    code: string;
    /** The share's host, when the video is on one. */
    server?: string;
    /** The app that sent the video, for "{App} stopped". */
    sourceApp?: string;
    onRetry: () => void;
    onNext?: () => void;
    /** An addon play: back to its source list. Leads the card, which speaks of sources. */
    onChooseSource?: () => void;
    /** An addon source's "4K HEVC", for "can't play this video's format". */
    format?: string;
    /** An addon play: the next source, offered in the card with its own Play (board page 2). */
    tryInstead?: { quality: string; badges: string[]; line: string; onPlay: () => void };
    /** An addon play's picture, blurred behind the card before the video has started. */
    picture?: string;
    started?: boolean;
    /** Where the video stopped ("4:53"): the sending app closed, continue from here. */
    position?: string;
    onClose: () => void;
}

/** Sits over the video, outside the auto-hiding controls, so it stays until acted on. */
export function PlayerErrorCard({ code, server, sourceApp, onRetry, onNext, onChooseSource, format, tryInstead, picture, started, position, onClose }: Props) {
    const addon = !!onChooseSource;
    const { title, body } = describePlayerError(code, server, sourceApp, addon ? { format } : undefined, position);
    // Addon plays: the code is for reports, behind Details.
    const [details, setDetails] = useState(!addon);
    // The sender is gone: closing hands the stop point back to it, so Close is all it offers.
    const closeFirst = code === 'SOURCE_APP_STOPPED';
    // TV: the remote stays on the card's buttons until it goes.
    const cardRef = useRef<HostInstance>(null);
    useTvFocusScope(cardRef, true);
    if (addon) {
        return (
            <View style={styles.wrap} pointerEvents="box-none">
                <Backdrop uri={started ? undefined : picture} kind="blur" />
                <View ref={cardRef} collapsable={false} style={[styles.card, styles.addonCard, cardStyle]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
                    <View style={styles.head}>
                        <View style={styles.iconDot}>
                            <Feather name="alert-circle" size={22} color={colors.error} />
                        </View>
                        <View style={styles.flex}>
                            <Text style={[type.heading, styles.text]}>{title}</Text>
                            {!!body && <Text style={[type.body, styles.sub]}>{body}</Text>}
                        </View>
                    </View>
                    {tryInstead && (
                        <View style={styles.instead}>
                            <View style={styles.flex}>
                                <Text style={[type.caption, styles.sub]}>Try instead</Text>
                                <View style={styles.qualityLine}>
                                    <Text style={[styles.quality, styles.text]}>{tryInstead.quality}</Text>
                                    {tryInstead.badges.map(b => (
                                        <Text key={b} style={[styles.badge, { borderColor: colors.textTertiary, color: colors.text }]}>{b}</Text>
                                    ))}
                                </View>
                                {!!tryInstead.line && <Text style={[type.caption, styles.sub]} numberOfLines={1}>{tryInstead.line}</Text>}
                            </View>
                            {/* First: where the TV remote lands. */}
                            <Button label="Play" variant="primary" onPress={tryInstead.onPlay} onPlayer />
                        </View>
                    )}
                    <View style={styles.row}>
                        <Button label="All sources" variant={tryInstead ? undefined : 'primary'} onPress={onChooseSource} onPlayer />
                        <Button label="Close" onPress={onClose} onPlayer />
                        <View style={styles.flex} />
                        {!details && <Button label="Details" icon="chevron-down" variant="ghost" onPress={() => setDetails(true)} onPlayer />}
                    </View>
                    {details && <Text style={[type.caption, styles.codeBox]} selectable={!IS_TV}>{code}</Text>}
                </View>
            </View>
        );
    }
    // The sending app closed (board): what to do, and Close.
    if (closeFirst) {
        return (
            <View style={styles.wrap} pointerEvents="box-none">
                <View style={[StyleSheet.absoluteFill, styles.dim]} pointerEvents="none" />
                <View ref={cardRef} collapsable={false} style={[styles.card, styles.closedCard]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
                    <Text style={[type.heading, styles.text]}>{title}</Text>
                    <Text style={[type.body, styles.sub]}>{body}</Text>
                    <View style={[styles.row, styles.closedActions]}>
                        <Button label="Close" variant="primary" onPress={onClose} onPlayer style={styles.flex} />
                    </View>
                </View>
            </View>
        );
    }
    return (
        <View style={styles.wrap} pointerEvents="box-none">
            <View ref={cardRef} collapsable={false} style={styles.card} accessibilityRole="alert" accessibilityLiveRegion="assertive">
                <Feather name="alert-circle" size={28} color={colors.text} />
                <Text style={[type.heading, styles.title]}>{title}</Text>
                <Text style={[type.body, styles.body]}>{body}</Text>
                {details && <Text style={[type.caption, styles.code]} selectable={!IS_TV}>{code}</Text>}
                <View style={styles.actions}>
                    <Button label="Close" onPress={onClose} onPlayer />
                    {onNext && <Button label="Next video" onPress={onNext} onPlayer />}
                    {/LOCAL_NETWORK_DENIED/.test(code) && <Button label="Open settings" onPress={() => Linking.openSettings()} onPlayer />}
                    <Button label="Retry" variant="primary" icon="rotate-cw" onPress={onRetry} onPlayer />
                </View>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    // Above PlayerControls (10), whose centre buttons otherwise draw over the card.
    wrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: metrics.gutter, zIndex: 50, elevation: 10 },
    card: {
        width: '100%',
        maxWidth: 420,
        alignItems: 'center',
        gap: metrics.space.sm,
        padding: metrics.space.xl,
        borderRadius: metrics.radius.card,
        backgroundColor: colors.cardElevated,
    },
    title: { color: colors.text, textAlign: 'center' },
    body: { color: colors.textSecondary, textAlign: 'center' },
    code: { color: colors.textTertiary, textAlign: 'center' },
    actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: metrics.space.sm, marginTop: metrics.space.md },
    // The addon card (board page 2): left-aligned, the next source offered inside it.
    addonCard: { maxWidth: 480, alignItems: 'stretch', gap: metrics.space.lg, padding: metrics.space.xl },
    head: { flexDirection: 'row', gap: metrics.space.lg, alignItems: 'flex-start' },
    iconDot: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: `${colors.error}2E` },
    flex: { flex: 1, minWidth: 0 },
    text: { color: colors.text },
    sub: { color: colors.textSecondary, marginTop: 2 },
    instead: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.md, padding: metrics.space.lg, borderRadius: metrics.radius.lg, backgroundColor: colors.fill },
    qualityLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
    quality: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
    badge: { fontSize: 11, lineHeight: 15, fontWeight: '600', paddingHorizontal: 5, borderWidth: 1, borderRadius: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm },
    codeBox: { color: colors.textSecondary, fontFamily: 'monospace', padding: metrics.space.md, borderRadius: metrics.radius.md, backgroundColor: 'rgba(0,0,0,0.35)' },
    dim: { backgroundColor: 'rgba(0,0,0,0.78)' },
    closedCard: { maxWidth: 480, alignItems: 'stretch', gap: metrics.space.xs, padding: metrics.space.xl, backgroundColor: 'rgba(28,28,31,0.98)' },
    closedActions: { marginTop: metrics.space.lg },
});

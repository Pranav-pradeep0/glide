import React, { useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View, type HostInstance } from 'react-native';
import Feather from '@react-native-vector-icons/feather';
import { Button } from '@/components/ui';
import { metrics, playerTheme, type } from '@/theme/theme';
import { describePlayerError, retryHelps } from '@/utils/playerErrors';
import { useTvFocusScope } from '@/hooks/video-player/useTvRemote';
import { IS_TV } from '@/utils/tv';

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
    onClose: () => void;
}

/** Sits over the video, outside the auto-hiding controls, so it stays until acted on. */
export function PlayerErrorCard({ code, server, sourceApp, onRetry, onNext, onChooseSource, format, onClose }: Props) {
    const addon = !!onChooseSource;
    const { title, body } = describePlayerError(code, server, sourceApp, addon ? { format } : undefined);
    // Addon plays: the code is for reports, behind Details.
    const [details, setDetails] = useState(!addon);
    // The sender is gone: closing hands the stop point back to it, so Close leads.
    const closeFirst = code === 'SOURCE_APP_STOPPED';
    // TV: the remote stays on the card's buttons until it goes.
    const cardRef = useRef<HostInstance>(null);
    useTvFocusScope(cardRef, true);
    return (
        <View style={styles.wrap} pointerEvents="box-none">
            <View ref={cardRef} collapsable={false} style={styles.card} accessibilityRole="alert" accessibilityLiveRegion="assertive">
                <Feather name="alert-circle" size={28} color={colors.text} />
                <Text style={[type.heading, styles.title]}>{title}</Text>
                <Text style={[type.body, styles.body]}>{body}</Text>
                {details && <Text style={[type.caption, styles.code]} selectable={!IS_TV}>{code}</Text>}
                {addon ? (
                    // First is where the TV remote lands.
                    <View style={styles.actions}>
                        <Button label="Choose another source" variant="primary" onPress={onChooseSource} onPlayer />
                        {retryHelps(code) && <Button label="Retry" icon="rotate-cw" onPress={onRetry} onPlayer />}
                        {onNext && <Button label="Next video" onPress={onNext} onPlayer />}
                        <Button label="Close" onPress={onClose} onPlayer />
                        {!details && <Button label="Details" variant="ghost" onPress={() => setDetails(true)} onPlayer />}
                    </View>
                ) : (
                    <View style={styles.actions}>
                        <Button label="Close" variant={closeFirst ? 'primary' : undefined} onPress={onClose} onPlayer />
                        {onNext && <Button label="Next video" onPress={onNext} onPlayer />}
                        {/LOCAL_NETWORK_DENIED/.test(code) && <Button label="Open settings" onPress={() => Linking.openSettings()} onPlayer />}
                        <Button label="Retry" variant={closeFirst ? undefined : 'primary'} icon="rotate-cw" onPress={onRetry} onPlayer />
                    </View>
                )}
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
});

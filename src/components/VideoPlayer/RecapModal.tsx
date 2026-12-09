import React, { memo, useMemo, useRef, useState } from 'react';
import {
    StyleSheet,
    View,
    Text,
    ScrollView,
    ActivityIndicator,
    useWindowDimensions,
    type HostInstance,
} from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Button, Gradient, IconButton, ResumeButton, Touchable } from '@/components/ui';
import { useTvFocusScope } from '@/hooks/video-player/useTvRemote';
import { IS_TV } from '@/utils/tv';
import { useFadePresence } from '@/hooks/useFadePresence';
import { motion, playerTheme, type } from '@/theme/theme';
import { parseEmphasis } from '@/utils/markdownEmphasis';
import { RecapService } from '@/services/RecapService';

const { colors } = playerTheme;

interface RecapModalProps {
    visible: boolean;
    /** ✕ and Back: closes; the video carries on. */
    onClose: () => void;
    /** The Resume button: closes and plays. */
    onResume: () => void;
    /** Start over: plays from the beginning. */
    onStartOver: () => void;
    recapText: string | null; // null means loading
    /** The film or show ("Previously on {title}"). */
    title: string;
    /** "S1 E2 · Elephants Dream · up to 4:53". */
    line: string;
    /** Where Resume continues from ("4:53") and how far in that is (the ring). */
    at: string;
    progress?: number;
    isLoading?: boolean;
    loadingMessage?: string;
}

/**
 * Recap (board page 2b): the paused picture stays on the left, the recap reads on the right, then
 * Resume (from where you were) and Start over. Shows while the recap loads with Skip and resume.
 * Drawn in the player's own window, not a Modal, and stays mounted so both fades play. Back is the
 * player screen's.
 */
export const RecapModal: React.FC<RecapModalProps> = memo(({
    visible,
    onClose,
    onResume,
    onStartOver,
    recapText,
    title,
    line,
    at,
    progress,
    isLoading = false,
    loadingMessage,
}) => {
    const { width } = useWindowDimensions();
    // Keyed by text, so a new recap can be reported again without a reset effect.
    const [reported, setReported] = useState<{ text: string; status: 'sending' | 'sent' | 'failed' } | null>(null);
    const reportStatus = reported && reported.text === recapText ? reported.status : null;
    const spans = useMemo(() => (recapText ? parseEmphasis(recapText) : []), [recapText]);

    // TV: the remote starts on Resume and stays in here until it closes.
    const overlayRef = useRef<HostInstance>(null);
    const resumeRef = useRef<HostInstance>(null);
    useTvFocusScope(overlayRef, visible, resumeRef);

    const fade = useFadePresence(visible);
    if (!fade.mounted) {return null;}

    const report = (text: string) => {
        setReported({ text, status: 'sending' });
        RecapService.reportRecap(text, title).then(ok => setReported({ text, status: ok ? 'sent' : 'failed' }));
    };

    const showLoading = isLoading || recapText === null;
    const panelWidth = Math.min(width, IS_TV ? 470 : 420);

    return (
        <Animated.View
            ref={overlayRef}
            collapsable={false}
            style={[StyleSheet.absoluteFill, fade.style]}
            pointerEvents={visible ? 'auto' : 'none'}
            accessibilityViewIsModal
        >
            <Gradient horizontal colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0.75)', 'rgba(0,0,0,0.92)']} locations={[0, 0.45, 0.7]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            <View style={[styles.panel, { width: panelWidth }]}>
                <View style={styles.head}>
                    <View style={styles.flex}>
                        <Text style={styles.caption}>Previously on</Text>
                        <Text style={styles.title} numberOfLines={2} accessibilityRole="header">{title}</Text>
                        {!!line && <Text style={[styles.caption, styles.line]} numberOfLines={1}>{line}</Text>}
                    </View>
                    <IconButton icon="x" onPress={onClose} accessibilityLabel="Close" iconSize={18} onPlayer fill="rgba(255,255,255,0.1)" />
                </View>

                {showLoading ? (
                    <View style={styles.loading} accessibilityLiveRegion="polite">
                        <ActivityIndicator size="small" color={colors.textSecondary} />
                        <Text style={styles.loadingText}>{loadingMessage ?? 'Preparing your recap…'}</Text>
                    </View>
                ) : (
                    <ScrollView style={styles.text} showsVerticalScrollIndicator={false}>
                        <Animated.Text entering={FadeIn.duration(motion.fadeIn)} style={styles.recapText}>
                            {spans.map((span, i) => (span.bold || span.italic
                                ? <Text key={i} style={span.bold ? styles.bold : styles.italic}>{span.text}</Text>
                                : span.text
                            ))}
                        </Animated.Text>
                        <View style={styles.note}>
                            <Text style={styles.disclosure}>Written by AI from the subtitles. It may be wrong.</Text>
                            <Touchable
                                onPress={() => report(recapText)}
                                disabled={reportStatus === 'sending' || reportStatus === 'sent'}
                                hitSlop={12}
                                scaleTo={1}
                                onPlayer
                                accessibilityRole="button"
                            >
                                <Text style={[styles.disclosure, styles.report]}>
                                    {reportStatus === 'sent' ? 'Reported. Thanks.'
                                        : reportStatus === 'sending' ? 'Reporting…'
                                        : reportStatus === 'failed' ? 'Could not send. Tap to try again.'
                                        : 'Report'}
                                </Text>
                            </Touchable>
                        </View>
                    </ScrollView>
                )}

                <View style={styles.buttons}>
                    <View ref={resumeRef} collapsable={false}>
                        <ResumeButton
                            label={showLoading ? 'Skip and resume' : 'Resume'}
                            sub={`From ${at}`}
                            progress={progress ?? 0}
                            onPress={onResume}
                            onPlayer
                            compact
                        />
                    </View>
                    <Button label="Start over" size="lg" onPress={onStartOver} onPlayer style={styles.startOver} />
                </View>
            </View>
        </Animated.View>
    );
});

RecapModal.displayName = 'RecapModal';

const BUTTON = IS_TV ? 56 : 50;

const styles = StyleSheet.create({
    flex: { flex: 1 },
    panel: {
        position: 'absolute',
        right: 0,
        top: 0,
        bottom: 0,
        paddingTop: IS_TV ? 42 : 22,
        paddingBottom: IS_TV ? 32 : 22,
        paddingLeft: IS_TV ? 32 : 22,
        paddingRight: IS_TV ? 48 : 22,
        gap: IS_TV ? 14 : 10,
        // Solid, not see-through, and its contents centred top to bottom rather than packed at the
        // top with an empty middle (owner, 2026-12-09).
        backgroundColor: '#161619',
        borderTopLeftRadius: 24,
        borderBottomLeftRadius: 24,
        justifyContent: 'center',
    },
    text: { flexGrow: 0, flexShrink: 1 },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    caption: { ...type.caption, color: colors.textSecondary },
    line: { marginTop: 2 },
    title: { fontSize: IS_TV ? 26 : 20, lineHeight: IS_TV ? 32 : 26, fontWeight: '700', letterSpacing: -0.3, color: colors.text },
    loading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: IS_TV ? 28 : 20 },
    loadingText: { ...type.body, color: colors.textSecondary },
    recapText: { ...type.body, color: 'rgba(255,255,255,0.82)', lineHeight: IS_TV ? 26 : 24 },
    bold: { fontWeight: '600', color: colors.text },
    italic: { fontStyle: 'italic' },
    note: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, marginTop: IS_TV ? 14 : 10 },
    disclosure: { ...type.caption, color: colors.textTertiary },
    report: { textDecorationLine: 'underline' },
    buttons: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    startOver: { height: BUTTON, borderRadius: BUTTON / 2, paddingHorizontal: 22 },
});

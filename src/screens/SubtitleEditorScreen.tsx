import React from 'react';
import { View, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { SystemBars } from 'react-native-edge-to-edge';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { IconButton } from '@/components/ui';
import { SubtitleControls, SubtitleSample, useFontSizeSV } from '@/components/settings/SubtitleControls';
import { VideoOrientationService } from '@/services/VideoOrientationService';
import { usePlayerActivity } from '@/navigation/ExternalPlayerContext';
import { useAppStore } from '@/store/appStore';
import { HUD_PILL, playerColors } from '@/theme/colors';
import { metrics } from '@/theme/theme';

/**
 * Phone only. The still full screen in landscape with the subtitle at true size (k = 1) at its
 * saved height, centred beside the panel, and the controls in a dark panel on the right. The size slider moves a shared
 * value, so the sample follows on the UI thread.
 */
export default function SubtitleEditorScreen() {
    const navigation = useNavigation();
    const activity = usePlayerActivity();
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const settings = useAppStore((state) => state.settings);
    const fontSizeSV = useFontSizeSV(settings.subtitleFontSize);

    React.useEffect(() => {
        VideoOrientationService.lockLandscape(activity);
        return () => VideoOrientationService.release(activity);
    }, [activity]);

    // Black until the window is landscape, so nothing lays out twice.
    if (width <= height) { return <View style={styles.root}><SystemBars style="light" hidden /></View>; }

    const panelWidth = Math.min(360, width * 0.4) + insets.right;
    return (
        <View style={styles.root}>
            <SystemBars style="light" hidden />
            <SubtitleSample fontSizeSV={fontSizeSV} settings={settings} frameW={width} playerW={width} playerH={height} fill coverRight={panelWidth} />
            <View style={[styles.panel, { width: panelWidth }]}>
                <ScrollView
                    contentContainerStyle={{
                        paddingTop: insets.top + metrics.space.md,
                        paddingRight: insets.right,
                        paddingBottom: Math.max(insets.bottom, metrics.space.lg),
                    }}
                >
                    <SubtitleControls fontSizeSV={fontSizeSV} onPlayer />
                </ScrollView>
            </View>
            <IconButton
                icon="x"
                onPress={() => navigation.goBack()}
                accessibilityLabel="Close"
                onPlayer
                fill={HUD_PILL}
                color="#FFFFFF"
                style={{ position: 'absolute', top: insets.top + metrics.space.sm, left: insets.left + metrics.space.sm }}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: '#000' },
    panel: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        right: 0,
        backgroundColor: playerColors.panel,
        borderTopLeftRadius: metrics.radius.lg,
        borderBottomLeftRadius: metrics.radius.lg,
    },
});

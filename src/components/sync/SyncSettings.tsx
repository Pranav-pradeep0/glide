// Settings › Sync (docs/after-addons.md section 9): on the TV the code to scan, on the phone how to send.
import React, { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button, ListGroup, ListRow, Sheet } from '@/components/ui';
import { Steps } from '@/components/addons/AddAddonSheet';
import { QrDots } from '@/components/QrDots';
import { metrics } from '@/theme/theme';
import type { RootStackParamList } from '@/types';
import { IS_TV } from '@/utils/tv';
import { SyncFromDeviceSheet } from './SyncFromDeviceSheet';

export function SyncSettings() {
    const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
    const [open, setOpen] = useState(false);
    const close = () => setOpen(false);
    return (
        <>
            <ListGroup>
                {IS_TV
                    ? <ListRow icon="smartphone" title="Sync from device" caption="Copy addons, progress and settings from Glide on your phone" chevron onPress={() => setOpen(true)} />
                    : <ListRow icon="tv" title="Send to TV" caption="Copy addons, progress and settings to Glide on your TV" chevron onPress={() => setOpen(true)} />}
            </ListGroup>
            {IS_TV ? (
                <SyncFromDeviceSheet
                    visible={open}
                    onClose={close}
                    onOpenShares={() => { close(); navigation.navigate('MainTabs', { screen: 'Network' }); }}
                />
            ) : (
                <Sheet visible={open} onClose={close} title="Send to TV">
                    <ScrollView contentContainerStyle={styles.how}>
                        <QrDots subject="tv" style={styles.dots} />
                        <Steps steps={[
                            'In Glide on the TV, open Settings › Sync, then Sync from device.',
                            "Scan the code on the TV with this phone's camera.",
                            'Choose what to copy, then press Send.',
                        ]} />
                        <Button label="Got it" variant="primary" size="lg" block onPress={close} />
                    </ScrollView>
                </Sheet>
            )}
        </>
    );
}

const styles = StyleSheet.create({
    how: { paddingHorizontal: metrics.space.lg, paddingBottom: metrics.space.sm, gap: metrics.space.xl },
    // Edge to edge, so the plane's wake runs off the side.
    dots: { height: 250, marginHorizontal: -metrics.space.lg, marginBottom: -metrics.space.md },
});

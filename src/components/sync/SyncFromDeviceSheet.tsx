// TV, Settings › Sync › Sync from device (docs/after-addons.md section 9): the QR code, then what was
// added. A code ends after 5 minutes, once used, or when this leaves the screen; while it is open,
// the next one takes its place.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Image, StyleSheet, Text, View } from 'react-native';
import { Button, ListGroup, ListRow, Sheet, useUiTheme } from '@/components/ui';
import { Steps } from '@/components/addons/AddAddonSheet';
import { CODE_MS, showCode, type SyncResult } from '@/services/sync/SyncService';
import { metrics, type } from '@/theme/theme';

const PROBLEMS = {
    failed: 'Nothing was copied. Scan the new code to try again.',
    update: 'Update Glide on this TV, then try again.',
};

export function SyncFromDeviceSheet({ visible, onClose, onOpenShares }: {
    visible: boolean;
    onClose: () => void;
    /** The Network shares row: closes this and opens the TV's Network page. */
    onOpenShares: () => void;
}) {
    const { colors } = useUiTheme();
    const [qr, setQr] = useState<string | null>(null);
    const [offline, setOffline] = useState(false);
    const [problem, setProblem] = useState<keyof typeof PROBLEMS | null>(null);
    const [result, setResult] = useState<SyncResult | null>(null);
    /** Bumped for a new code. */
    const [round, setRound] = useState(0);
    const [onScreen, setOnScreen] = useState(true);

    // Each opening starts clean (state adjusted while rendering).
    const [open, setOpen] = useState(false);
    if (visible !== open) {
        setOpen(visible);
        if (visible) {
            setResult(null);
            setProblem(null);
        }
    }

    useEffect(() => {
        const sub = AppState.addEventListener('change', s => setOnScreen(s === 'active'));
        return () => sub.remove();
    }, []);

    const waiting = visible && onScreen && !result;
    useEffect(() => {
        if (!waiting) { return; }
        let live = true;
        const { page, stop } = showCode(r => {
            if (typeof r === 'string') {
                setProblem(r);
                setRound(n => n + 1);
            } else {
                setResult(r);
            }
        });
        page.then(
            code => { if (live) { setQr(code); setOffline(false); } },
            () => { if (live) { setOffline(true); } },
        );
        const timer = setTimeout(() => setRound(n => n + 1), CODE_MS);
        return () => {
            live = false;
            clearTimeout(timer);
            stop();
            setQr(null);
        };
    }, [waiting, round]);

    return (
        <Sheet visible={visible} onClose={onClose} title={result ? 'Copied from your phone' : 'Sync from device'}>
            <View style={styles.body}>
                {result ? <Added result={result} onOpenShares={onOpenShares} /> : (
                    <View style={styles.code}>
                        <View style={[styles.qr, { backgroundColor: colors.fill }]}>
                            {qr ? <Image source={{ uri: qr }} style={styles.qrImage} accessibilityLabel="QR code" />
                                : offline ? <Text style={[type.body, styles.offline, { color: colors.textSecondary }]}>Not connected to a network</Text>
                                : <ActivityIndicator color={colors.primary} />}
                        </View>
                        <View style={styles.steps}>
                            <Steps steps={[
                                'Connect your phone to the same Wi-Fi as this TV.',
                                "Scan the code with your phone's camera.",
                                'Choose what to copy, then press Send.',
                            ]} />
                            <Text style={[type.caption, { color: problem ? colors.warning : colors.textSecondary }]} accessibilityLiveRegion="polite">
                                {problem ? PROBLEMS[problem] : 'Waiting for your phone…'}
                            </Text>
                        </View>
                    </View>
                )}
                {/* One button throughout, so the remote stays on it when the result comes in. */}
                <Button label={result ? 'Done' : 'Cancel'} variant="primary" size="lg" block preferFocus onPress={onClose} />
            </View>
        </Sheet>
    );
}

function Added({ result, onOpenShares }: { result: SyncResult; onOpenShares: () => void }) {
    const { addons, watched, saved, shares, settings } = result;
    return (
        <ListGroup inset style={styles.added}>
            {addons !== undefined && <ListRow icon="package" title="Addons" value={`${addons} added`} />}
            {watched !== undefined && <ListRow icon="clock" title="Continue watching" value={`${watched} updated`} />}
            {saved !== undefined && <ListRow icon="bookmark" title="Saved" value={`${saved} added`} />}
            {shares && (
                <ListRow
                    icon="server"
                    title="Network shares"
                    caption={shares.needsPassword ? 'Enter the password to open it' : undefined}
                    value={`${shares.added} added`}
                    chevron={shares.added > 0}
                    onPress={shares.added > 0 ? onOpenShares : undefined}
                />
            )}
            {settings && <ListRow icon="sliders" title="Settings" value="Updated" />}
        </ListGroup>
    );
}

const styles = StyleSheet.create({
    body: { paddingHorizontal: metrics.space.lg, paddingBottom: metrics.space.sm, gap: metrics.space.xl },
    code: { flexDirection: 'row', alignItems: 'center', gap: 28 },
    // The code's own white margin is in the picture.
    qr: { width: 224, height: 224, borderRadius: metrics.radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
    qrImage: { width: 224, height: 224 },
    offline: { textAlign: 'center', padding: metrics.space.lg },
    steps: { flex: 1, gap: metrics.space.lg },
    added: { marginHorizontal: 0 },
});

// TV, Settings › Sync › Sync from device (docs/after-addons.md section 9): the QR code, then what was
// added. A code ends after 5 minutes, once used, or when this leaves the screen; while it is open,
// the next one takes its place.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native';
import { Button, ListGroup, ListRow, QrCode, TvPage, useUiTheme } from '@/components/ui';
import { QrDots } from '@/components/QrDots';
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
        <TvPage visible={visible} onClose={onClose}>
            <QrDots subject="tv" arrived={!!result} waitingInset={106} style={styles.dots} />
            {!result && (qr ? <QrCode uri={qr} size={270} style={styles.qr} /> : (
                <View style={[styles.qr, styles.blank, { backgroundColor: colors.fill }]}>
                    {offline
                        ? <Text style={[type.body, styles.offline, { color: colors.textSecondary }]}>Not connected to a network</Text>
                        : <ActivityIndicator size="large" color={colors.primary} />}
                </View>
            ))}
            <View style={[styles.column, result ? styles.done : styles.words]}>
                <Text style={[type.title, { color: colors.text }]} accessibilityRole="header">
                    {result ? 'Copied from your phone' : 'Sync from device'}
                </Text>
                {result ? <Added result={result} onOpenShares={onOpenShares} /> : (
                    <>
                        <Steps steps={[
                            'Connect your phone to the same Wi-Fi as this TV.',
                            "Scan the code with your phone's camera.",
                            'Choose what to copy, then press Send.',
                        ]} />
                        <Text style={[type.caption, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
                            {problem ? PROBLEMS[problem] : 'Waiting for your phone…'}
                        </Text>
                    </>
                )}
                {/* One button throughout, so the remote stays on it when the result comes in. */}
                <View style={styles.action}>
                    <Button label={result ? 'Done' : 'Cancel'} variant="primary" size="lg" preferFocus onPress={onClose} style={styles.button} />
                </View>
            </View>
        </TvPage>
    );
}

function Added({ result, onOpenShares }: { result: SyncResult; onOpenShares: () => void }) {
    const { addons, watched, saved, shares, settings } = result;
    return (
        <ListGroup>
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
    // The shapes keep 16 inside this (DotsMath.layout): the page's 48 at the right, level with the code.
    dots: { position: 'absolute', left: 520, top: 66, width: 408, height: 408 },
    qr: { position: 'absolute', left: 48, top: 135 },
    blank: { width: 270, height: 270, borderRadius: metrics.radius.lg, alignItems: 'center', justifyContent: 'center' },
    offline: { textAlign: 'center', padding: metrics.space.xxl },
    column: { position: 'absolute', justifyContent: 'center', gap: metrics.space.lg },
    words: { left: 346, top: 112, width: 264, height: 316 },
    done: { left: 48, top: 27, width: 440, height: 486 },
    action: { flexDirection: 'row', paddingTop: metrics.space.xs },
    button: { minWidth: 150 },
});

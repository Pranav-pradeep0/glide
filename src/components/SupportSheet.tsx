import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import Feather from '@react-native-vector-icons/feather';
import Svg, { Path } from 'react-native-svg';
import { Bones } from '@/components/Skeleton';
import { Button, type IconName, ListGroup, ListRow, Sheet, SHEET_EXIT_MS } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { buyTip, openTips, tipsView, tipThanked, watchTips, type TipOutcome, type TipsState } from '@/native/TipsNative';
import { metrics, type } from '@/theme/theme';
import { IS_TV } from '@/utils/tv';

/** Each tip's name and treat, by its Google Play id. Pizza and cake: Lucide, which Feather lacks. */
const TIPS: Record<string, { name: string; icon: IconName | string[] }> = {
    tip_small: { name: 'Small tip', icon: 'coffee' },
    tip_medium: {
        name: 'Medium tip',
        icon: [
            'm12 14-1 1',
            'm13.75 18.25-1.25 1.42',
            'M17.775 5.654a15.68 15.68 0 0 0-12.121 12.12',
            'M18.8 9.3a1 1 0 0 0 2.1 7.7',
            'M21.964 20.732a1 1 0 0 1-1.232 1.232l-18-5a1 1 0 0 1-.695-1.232A19.68 19.68 0 0 1 15.732 2.037a1 1 0 0 1 1.232.695z',
        ],
    },
    tip_large: {
        name: 'Large tip',
        icon: [
            'M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8',
            'M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1',
            'M2 21h20M7 8v3M12 8v3M17 8v3M7 4h.01M12 4h.01M17 4h.01',
        ],
    },
};

/** The line under the tips, once there is something to say. */
const STATUS: Record<TipOutcome | 'pending', [IconName, string]> = {
    pending: ['clock', 'Waiting for your payment to go through. You can close this.'],
    cancelled: ['x', 'Payment cancelled.'],
    failed: ['alert-circle', "The payment didn't go through. Try again later."],
    offline: ['wifi-off', 'No internet connection. Try again when you are online.'],
    declined: ['alert-circle', 'Payment declined. Try another payment method in Google Play.'],
    unfinished: ['clock', 'Your last tip is still being confirmed. Try again in a few minutes.'],
};

const LOADING: TipsState = {
    offered: true, products: [], loading: true, loadFailed: false, buying: null, outcome: null, pending: [], thanks: false, supported: false,
};

const noop = () => {};

/** Settings › About › Support Glide: optional tips through Google Play (docs/after-addons.md §3). */
export function SupportSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
    const { colors } = useTheme();
    const [state, setState] = useState(LOADING);
    useEffect(() => watchTips(setState), []);
    useEffect(() => { if (visible) { openTips(); } }, [visible]);

    const { page, rows, status } = tipsView(state);
    const close = () => {
        onClose();
        // Seen, however it was closed. After the slide out, or the tips would show through it.
        if (page === 'thanks') { setTimeout(tipThanked, SHEET_EXIT_MS); }
    };
    // TV: the middle tip, or the nearest one that isn't being paid already.
    const start = [rows[1], ...rows].find(r => r && !r.pending)?.id;

    let body: React.ReactNode;
    if (page === 'thanks') {
        body = <Message icon="heart" title="Thank you" text="Your tip helps keep Glide free." button="Done" onPress={close} />;
    } else if (page === 'noPrices') {
        body = (
            <Message icon="wifi-off" title="Couldn't load prices" text="Check your internet connection and try again." button="Try again" onPress={openTips} />
        );
    } else {
        const [icon, line] = status ? STATUS[status] : [];
        body = (
            <View style={styles.tips}>
                <Text style={[type.body, { color: colors.textSecondary }]}>
                    Glide is free and has no ads. If you enjoy it, you can buy the developer a coffee. Tips don't unlock anything.
                </Text>
                <ListGroup inset>
                    {rows.map(row => {
                        const { name, icon: treat } = TIPS[row.id] ?? { name: row.id, icon: 'coffee' };
                        const can = !row.disabled;
                        return (
                            <ListRow
                                key={row.id}
                                title={name}
                                caption={row.pending ? 'Payment pending' : undefined}
                                accessibilityLabel={row.price && !row.pending ? `${name}, ${row.price}` : name}
                                leading={typeof treat === 'string'
                                    ? <Feather name={treat} size={20} color={colors.textSecondary} />
                                    : <Treat paths={treat} color={colors.textSecondary} />}
                                // TV: a row that can't be bought just now stays a focus stop, or the remote would lose its place.
                                onPress={can ? () => buyTip(row.id) : row.price && (IS_TV || !row.pending) ? noop : undefined}
                                disabled={!IS_TV && !can && !row.pending && !row.busy}
                                preferFocus={row.id === start}
                                trailing={row.busy ? <ActivityIndicator size="small" color={colors.text} />
                                    : row.pending ? <Feather name="clock" size={20} color={colors.textSecondary} />
                                    : row.price ? <Text style={[type.row, { color: colors.text }]}>{row.price}</Text>
                                    : <Bones><View style={[styles.bone, { backgroundColor: colors.fillStrong }]} /></Bones>}
                            />
                        );
                    })}
                </ListGroup>
                <View style={styles.status} accessibilityLiveRegion="polite">
                    {icon && <Feather name={icon} size={16} color={colors.text} />}
                    {line && <Text style={[type.caption, styles.statusText, { color: colors.text }]}>{line}</Text>}
                </View>
            </View>
        );
    }

    return (
        <Sheet visible={visible} onClose={close} title="Support Glide" side>
            {IS_TV ? body : <ScrollView style={styles.scroll} contentContainerStyle={styles.phone}>{body}</ScrollView>}
        </Sheet>
    );
}

function Treat({ paths, color }: { paths: string[]; color: string }) {
    return (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            {paths.map(d => <Path key={d} d={d} />)}
        </Svg>
    );
}

function Message({ icon, title, text, button, onPress }: { icon: IconName; title: string; text: string; button: string; onPress: () => void }) {
    const { colors } = useTheme();
    return (
        <>
            <View style={styles.message} accessibilityLiveRegion="polite">
                <View style={[styles.messageIcon, { backgroundColor: colors.fill }]}>
                    <Feather name={icon} size={30} color={colors.text} />
                </View>
                <Text style={[type.display, styles.messageText, { color: colors.text }]}>{title}</Text>
                <Text style={[type.body, styles.messageText, { color: colors.textSecondary }]}>{text}</Text>
                {IS_TV && <Button key={button} label={button} variant="primary" size="lg" preferFocus style={styles.tvButton} onPress={onPress} />}
            </View>
            {!IS_TV && <Button label={button} variant="primary" size="lg" block onPress={onPress} />}
        </>
    );
}

const styles = StyleSheet.create({
    scroll: { flexGrow: 0 },
    // As tall for the tips as for a message, so the sheet doesn't jump between them.
    // The sheet itself ends at the navigation bar: the padding keeps Done off it.
    phone: { flexGrow: 1, minHeight: 300 + metrics.space.xl, paddingBottom: metrics.space.xl },
    tips: { gap: metrics.space.lg },
    bone: { width: 44, height: 12, borderRadius: 6 },
    // Two lines high from the start: a longer line moves nothing.
    status: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm, minHeight: IS_TV ? 40 : 32, paddingHorizontal: metrics.space.xs },
    statusText: { flexShrink: 1 },
    message: IS_TV
        ? { flex: 1, justifyContent: 'center', alignItems: 'flex-start', gap: metrics.space.md, paddingHorizontal: metrics.space.xl, paddingBottom: 40 }
        : { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: metrics.space.md, paddingBottom: metrics.space.lg },
    messageIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: metrics.space.sm },
    messageText: { textAlign: IS_TV ? 'left' : 'center' },
    tvButton: { marginTop: metrics.space.md, minWidth: 150 },
});

// Phone: "Send to TV", opened by scanning the TV's code (docs/after-addons.md section 9). Finds the TV,
// lets the user tick what to copy, sends it once, and says how it went.
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from '@react-native-vector-icons/feather';
import { Button, IconName, ListGroup, ListRow, SectionLabel } from '@/components/ui';
import { Loader } from '@/components/Loader';
import { ListHeader } from '@/components/VideoRow';
import { useTheme } from '@/hooks/useTheme';
import type { SyncCopy } from '@/services/sync/payload';
import { findTv, sendCopy, whatToSend, type SendError } from '@/services/sync/SyncService';
import { metrics, type } from '@/theme/theme';

type Part = keyof SyncCopy;
type Step = { at: 'finding' | 'choose' | 'sending' | 'sent' } | { at: 'error'; error: SendError };

const ERRORS: Record<SendError, { icon: IconName; title: string; text: string }> = {
    unreachable: { icon: 'wifi', title: "Couldn't reach the TV", text: 'Check that both devices are on the same Wi-Fi and the code is still on the TV.' },
    updateTv: { icon: 'download', title: 'Update Glide on the TV', text: 'The TV has an older version of Glide. Update it, then scan the code again.' },
    updatePhone: { icon: 'download', title: 'Update Glide on this phone', text: 'The TV has a newer version of Glide. Update this phone, then scan the code again.' },
    failed: { icon: 'alert-circle', title: "Couldn't copy to the TV", text: 'Nothing on the TV was changed. Scan the new code on the TV to try again.' },
};

/** The rows, in order; a part this phone has nothing of gets none. */
export function rowsFor(all: Required<SyncCopy>): { part: Part; icon: IconName; title: string; caption: string }[] {
    const n = { addons: all.addons.length, watched: all.watched.length, saved: all.saved.length, shares: all.shares.length };
    return [
        ...(n.addons ? [{ part: 'addons' as const, icon: 'package' as const, title: 'Addons', caption: n.addons === 1 ? '1 addon, with its link' : `${n.addons} addons, with their links` }] : []),
        ...(n.watched ? [{ part: 'watched' as const, icon: 'clock' as const, title: 'Continue watching', caption: n.watched === 1 ? '1 film or episode' : `${n.watched} films and episodes` }] : []),
        ...(n.saved ? [{ part: 'saved' as const, icon: 'bookmark' as const, title: 'Saved', caption: n.saved === 1 ? '1 film or show' : `${n.saved} films and shows` }] : []),
        ...(n.shares ? [{ part: 'shares' as const, icon: 'server' as const, title: 'Network shares', caption: `${n.shares} ${n.shares === 1 ? 'share' : 'shares'}. Passwords are not copied` }] : []),
        { part: 'settings', icon: 'sliders', title: 'Settings', caption: "Replaces the TV's subtitle style and audio language" },
    ];
}

const NAMES: Record<Part, string> = { addons: 'addons', watched: 'progress', saved: 'saved titles', shares: 'network shares', settings: 'settings' };

/** "Your addons, progress and saved titles are on the TV." */
export function sentLine(parts: Part[]): string {
    const names = parts.map(p => NAMES[p]);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    return `Your ${list} ${names.length === 1 && parts[0] === 'watched' ? 'is' : 'are'} on the TV.`;
}

export default function SendToTvScreen({ route, navigation }: { route: { params: { link: string } }; navigation: { goBack: () => void } }) {
    // A new code scanned while this is open starts over.
    return <SendToTv key={route.params.link} link={route.params.link} onDone={navigation.goBack} />;
}

function SendToTv({ link, onDone }: { link: string; onDone: () => void }) {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const [step, setStep] = useState<Step>({ at: 'finding' });
    const [tv, setTv] = useState('');
    const [all, setAll] = useState<Required<SyncCopy> | null>(null);
    // Settings starts unticked: it replaces what the TV has.
    const [ticked, setTicked] = useState<ReadonlySet<Part>>(() => new Set<Part>(['addons', 'watched', 'saved', 'shares']));

    const finding = step.at === 'finding';
    useEffect(() => {
        if (!finding) { return; }
        let live = true;
        Promise.all([findTv(link), whatToSend()]).then(([found, mine]) => {
            if (!live) { return; }
            if ('error' in found) {
                setStep({ at: 'error', error: found.error });
                return;
            }
            setTv(found.name);
            setAll(mine);
            setStep({ at: 'choose' });
        }, () => { if (live) { setStep({ at: 'error', error: 'failed' }); } });
        return () => { live = false; };
    }, [finding, link]);

    const rows = all ? rowsFor(all) : [];
    const chosen = rows.map(r => r.part).filter(p => ticked.has(p));
    const toggle = (part: Part) => {
        const next = new Set(ticked);
        if (!next.delete(part)) { next.add(part); }
        setTicked(next);
    };
    const send = async () => {
        if (!all) { return; }
        setStep({ at: 'sending' });
        const error = await sendCopy(link, Object.fromEntries(chosen.map(p => [p, all[p]])));
        setStep(error ? { at: 'error', error } : { at: 'sent' });
    };

    const error = step.at === 'error' ? ERRORS[step.error] : null;
    return (
        <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top }]}>
            <ListHeader title="Send to TV" onBack={onDone} />
            {finding && <Loader />}
            {(step.at === 'choose' || step.at === 'sending') && (
                <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
                    <View style={styles.tv}>
                        <View style={[styles.tvIcon, { backgroundColor: colors.fill }]}>
                            <Feather name="tv" size={24} color={colors.text} />
                        </View>
                        <View style={styles.flex}>
                            <Text style={[type.row, { color: colors.text }]} numberOfLines={1}>{tv}</Text>
                            <Text style={[type.caption, { color: colors.textSecondary }]}>Connected on your Wi-Fi</Text>
                        </View>
                    </View>
                    <SectionLabel title="Copy to the TV" />
                    <ListGroup>
                        {rows.map(r => (
                            <ListRow
                                key={r.part}
                                icon={r.icon}
                                title={r.title}
                                caption={r.caption}
                                selected={ticked.has(r.part)}
                                disabled={step.at === 'sending'}
                                onPress={() => toggle(r.part)}
                            />
                        ))}
                    </ListGroup>
                    <Text style={[type.caption, styles.note, { color: colors.textSecondary }]}>
                        Nothing on the TV is deleted. Videos stored on this phone and your Telegram sign-in are not copied.
                    </Text>
                </ScrollView>
            )}
            {step.at === 'sent' && <Message icon="check" title={`Sent to ${tv}`} text={sentLine(chosen)} />}
            {error && <Message {...error} />}
            <View style={[styles.buttons, { paddingBottom: insets.bottom + metrics.space.lg }]}>
                {(step.at === 'choose' || step.at === 'sending') && (
                    <Button label="Send" variant="primary" size="lg" style={styles.flex} loading={step.at === 'sending'} disabled={chosen.length === 0} onPress={send} />
                )}
                {step.at === 'sent' && <Button label="Done" variant="primary" size="lg" style={styles.flex} onPress={onDone} />}
                {step.at === 'error' && (step.error === 'unreachable' ? <>
                    <Button label="Cancel" size="lg" style={styles.flex} onPress={onDone} />
                    <Button label="Try again" variant="primary" size="lg" style={styles.flex} onPress={() => setStep({ at: 'finding' })} />
                </> : <Button label="Got it" variant="primary" size="lg" style={styles.flex} onPress={onDone} />)}
            </View>
        </View>
    );
}

function Message({ icon, title, text }: { icon: IconName; title: string; text: string }) {
    const { colors } = useTheme();
    return (
        <View style={styles.message} accessibilityLiveRegion="polite">
            <View style={[styles.messageIcon, { backgroundColor: colors.fill }]}>
                <Feather name={icon} size={30} color={colors.text} />
            </View>
            <Text style={[type.display, styles.centred, { color: colors.text }]}>{title}</Text>
            <Text style={[type.body, styles.centred, { color: colors.textSecondary }]}>{text}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    content: { paddingHorizontal: metrics.gutter, paddingBottom: metrics.space.xl },
    tv: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: metrics.space.xs, paddingVertical: metrics.space.sm },
    tvIcon: { width: 52, height: 52, borderRadius: metrics.radius.lg, alignItems: 'center', justifyContent: 'center' },
    note: { paddingHorizontal: metrics.space.xs, paddingTop: 14 },
    message: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: metrics.space.md, paddingHorizontal: metrics.space.xxl },
    messageIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: metrics.space.sm },
    centred: { textAlign: 'center' },
    buttons: { flexDirection: 'row', gap: 10, paddingHorizontal: metrics.gutter, paddingTop: metrics.space.sm },
});

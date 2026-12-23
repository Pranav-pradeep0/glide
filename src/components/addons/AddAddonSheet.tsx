// The Add addon sheet (docs/addons.md 5.1; design S2, S2b sources only, S2c needs setup, S2d adult,
// S10 on TV: a QR code for sending the link from a phone).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Feather from '@react-native-vector-icons/feather';
import { Button, IconName, ListGroup, ListRow, QrCode, Sheet, showSnackbar, TvPage, useUiTheme } from '@/components/ui';
import { QrDots } from '@/components/QrDots';
import { readClipboard, servePhoneLink, type PhonePage } from '@/native/GlideNative';
import { AddonService, type Preview } from '@/services/addons/AddonService';
import { typeLabel } from '@/services/addons/parse';
import { capabilities, offerLabels } from '@/services/addons/route';
import type { Manifest } from '@/services/addons/types';
import { baseOf, hostOf, sharedAddonLink } from '@/services/addons/url';
import { useAddonStore } from '@/store/addonStore';
import { metrics, type } from '@/theme/theme';
import { IS_TV, KEEP_COLOURS } from '@/utils/tv';
import { imageSource } from '@/services/addons/http';

interface Props {
    visible: boolean;
    onClose: () => void;
    /** A link to check at once (shared to Glide). */
    link?: string;
    /** S2d "Go to setting": the sheet closes and Settings › Addons shows the adult switch. */
    onAdultSetting: () => void;
}

const ERRORS: Record<string, string> = {
    invalid: "That isn't a web link. It should start with https://",
    legacy: "This addon uses an old format Glide can't read.",
    notManifest: "This link isn't an addon. Check that you copied all of it.",
    unreachable: "Couldn't reach this addon. Check the link and your connection.",
};

type Found = Extract<Preview, { manifest: Manifest }>;

export function AddAddonSheet({ visible, onClose, link, onAdultSetting }: Props) {
    const { colors } = useUiTheme();
    const [text, setText] = useState('');
    const [result, setResult] = useState<Preview | null>(null);
    const [checking, setChecking] = useState(false);
    const [installing, setInstalling] = useState(false);
    const [focused, setFocused] = useState(false);
    /** A link found on the clipboard, offered once. */
    const [offer, setOffer] = useState<string>();
    const offered = useRef<string | null>(null);
    const request = useRef<AbortController | null>(null);

    /** The preview of a link; null when a newer check (or closing) replaced it. */
    const fetchPreview = useCallback(async (input: string): Promise<Preview | null> => {
        request.current?.abort();
        const ac = new AbortController();
        request.current = ac;
        const p = await AddonService.preview(input, ac.signal).catch((): Preview => ({ status: 'unreachable' }));
        return ac.signal.aborted ? null : p;
    }, []);
    const show = useCallback((p: Preview | null) => {
        if (!p) { return; }
        setResult(p);
        setChecking(false);
    }, []);
    const check = useCallback((input: string) => {
        setText(input);
        setResult(null);
        setChecking(true);
        fetchPreview(input).then(show);
    }, [fetchPreview, show]);

    // TV (S10): while the sheet is open, a phone on the same Wi-Fi can send the link instead of
    // the remote typing it. A link sent is checked here; Install stays on the TV.
    const [phone, setPhone] = useState<PhonePage | null>(null);
    useEffect(() => {
        if (!visible || !IS_TV) { return; }
        const served = servePhoneLink(l => check(sharedAddonLink(l) ?? l));
        if (!served) { return; }
        served.page.then(setPhone, () => setPhone(null));
        return () => {
            served.stop();
            setPhone(null);
        };
    }, [visible, check]);

    // Once each time the sheet opens, and on coming back from the addon's website (S2c).
    const offerClipboard = useCallback(async () => {
        const clip = await readClipboard();
        const found = clip ? sharedAddonLink(clip) : undefined;
        if (found && found !== offered.current) {
            offered.current = found;
            setOffer(found);
        }
    }, []);

    // Each opening starts clean (state adjusted while rendering, before the effect below runs).
    const [open, setOpen] = useState(false);
    if (visible !== open) {
        setOpen(visible);
        if (visible) {
            setText(link ?? '');
            setResult(null);
            setChecking(!!link);
            setOffer(undefined);
        }
    }

    useEffect(() => {
        if (!visible) {
            request.current?.abort();
            return;
        }
        offered.current = null;
        if (link) {
            fetchPreview(link).then(show);
        } else {
            offerClipboard();
        }
        const sub = AppState.addEventListener('change', s => { if (s === 'active') { offerClipboard(); } });
        return () => sub.remove();
    }, [visible, link, fetchPreview, show, offerClipboard]);

    const paste = async () => {
        const clip = (await readClipboard())?.trim();
        if (clip) { check(sharedAddonLink(clip) ?? clip); }
    };

    const install = async (p: Found) => {
        setInstalling(true);
        try {
            await AddonService.install(p);
            onClose();
            showSnackbar({ text: `Added ${p.manifest.name}`, tone: 'confirm' });
        } catch {
            showSnackbar({ text: "Couldn't add this addon. Try again.", tone: 'reject' });
        } finally {
            setInstalling(false);
        }
    };

    const found = result && 'manifest' in result ? result : null;
    const primary = !found
        ? { label: 'Check link', onPress: () => check(text), disabled: !text.trim() || checking }
        : found.status === 'ok' ? { label: 'Install', onPress: () => install(found) }
        : found.status === 'replace' ? { label: 'Replace', onPress: () => install(found) }
        : found.status === 'needsSetup' ? { label: 'Open website', icon: 'external-link' as IconName, onPress: () => openWebsite(found.url) }
        : found.status === 'adultBlocked' ? { label: 'Go to setting', onPress: onAdultSetting }
        : { label: 'Done', onPress: onClose };

    const input = (
        <View style={[styles.input, IS_TV && (found ? styles.tvInputSetup : styles.flex), { backgroundColor: colors.fill, borderColor: focused ? colors.primary : colors.fill }]}>
            <TextInput
                value={text}
                onChangeText={t => {
                    request.current?.abort();
                    setText(t);
                    setResult(null);
                    setChecking(false);
                }}
                onSubmitEditing={() => text.trim() && check(text)}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                placeholder="https://"
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="go"
                // The link can hold a sign-in: never offered to autofill.
                importantForAutofill="no"
                accessibilityLabel="Addon link"
                style={[type.body, styles.inputText, { color: colors.text }]}
            />
            <Button label="Paste" icon="clipboard" onPress={paste} />
        </View>
    );
    const offerRow = !!offer && offer !== text && !checking && (
        <ListGroup inset>
            <ListRow icon="clipboard" title="Use the copied link" caption={hostOf(offer)} onPress={() => check(offer)} />
        </ListGroup>
    );
    const progress = checking && (
        <View style={styles.checking}>
            <ActivityIndicator color={colors.primary} />
            <Text style={[type.body, { color: colors.textSecondary }]}>Checking the link…</Text>
        </View>
    );
    const errorLine = result && !found && <Text style={[type.body, { color: colors.error }]}>{ERRORS[result.status]}</Text>;
    const cancel = (style?: object, preferFocus?: boolean) => (
        <Button label="Cancel" onPress={onClose} size="lg" style={style} preferFocus={preferFocus} />
    );
    const main = (style?: object, preferFocus?: boolean) => (
        <Button variant="primary" size="lg" style={style} loading={installing} preferFocus={preferFocus} {...primary} />
    );

    if (IS_TV) {
        // A full page: the code and what's happening above, the link field across the bottom. A
        // found addon takes the left side; one that needs setup keeps the code and field beside it.
        const setup = found?.status === 'needsSetup';
        const wide = !!found && !setup;
        return (
            <TvPage visible={visible} onClose={onClose}>
                {!setup && <QrDots subject="parcel" arrived={wide} waitingInset={114} style={[styles.dots, wide ? styles.dotsArrived : styles.dotsWaiting]} />}
                {!wide && phone && <QrCode uri={phone.qr} size={259} style={setup ? styles.tvQrSetup : styles.tvQr} />}
                {!found && (
                    <View style={styles.tvWords}>
                        <Text style={[type.title, { color: colors.text }]} accessibilityRole="header">Add addon</Text>
                        {phone && <>
                            <Text style={[type.row, { color: colors.text }]}>Send the link from your phone</Text>
                            <Text style={[type.body, { color: colors.textSecondary }]}>
                                Scan the code with your phone's camera, or open <Text style={{ color: colors.text }}>{phone.url}</Text>
                            </Text>
                        </>}
                        {progress || errorLine || offerRow || (phone && <Text style={[type.caption, { color: colors.textTertiary }]}>Or type it below.</Text>)}
                    </View>
                )}
                {found && (
                    <View style={[styles.tvFound, setup && styles.tvFoundSetup]}>
                        <Text style={[type.title, { color: colors.text }]} accessibilityRole="header">Add addon</Text>
                        <ScrollView style={styles.tvScroll} contentContainerStyle={styles.tvScrollBody} showsVerticalScrollIndicator={false}>
                            <Found p={found} />
                            {wide && <View style={styles.tvButtons}>{cancel(styles.flex)}{main(styles.flex, true)}</View>}
                        </ScrollView>
                    </View>
                )}
                {/* One field through waiting and setup: typing in it must not remount it. */}
                {!wide && (
                    <View style={[styles.tvBand, setup && styles.tvBandSetup]}>
                        <Text style={[type.label, styles.fieldLabel, { color: colors.textSecondary }]}>Addon link</Text>
                        {/* The same buttons in both, only wrapped: new ones would take focus from the field mid-typing. */}
                        <View style={[styles.tvRow, setup && styles.tvRowSetup]}>
                            {input}
                            {cancel(undefined, !setup)}
                            {main(setup ? styles.flex : undefined, setup)}
                        </View>
                    </View>
                )}
            </TvPage>
        );
    }

    return (
        <Sheet visible={visible} onClose={onClose} title="Add addon">
            <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <View style={styles.field}>
                    <Text style={[type.label, styles.fieldLabel, { color: colors.textSecondary }]}>Addon link</Text>
                    {input}
                </View>

                {offerRow}

                {progress}
                {errorLine}
                {found && <Found p={found} />}

                <View style={styles.buttons}>
                    {cancel(styles.flex)}
                    {main(styles.flex)}
                </View>
            </ScrollView>
        </Sheet>
    );
}

/** The addon's setup page in the browser; Glide has no WebView (decision 9). */
export function openWebsite(manifestUrl: string) {
    Linking.openURL(`${baseOf(manifestUrl)}/configure`).catch(() =>
        showSnackbar({ text: "Couldn't open the addon's website", tone: 'reject' }));
}

function Found({ p }: { p: Found }) {
    const { colors } = useUiTheme();
    const allowAdult = useAddonStore(s => s.allowAdult);
    const m = p.manifest;
    const header = <AddonHeader manifest={m} host={p.host} />;

    if (p.status === 'needsSetup') {
        return (
            <>
                <Panel>{header}</Panel>
                <Panel>
                    <Text style={[type.heading, { color: colors.text }]}>Set it up on its website first</Text>
                    <Text style={[type.body, { color: colors.textSecondary }]}>
                        This addon needs your settings before it can work. Its website gives you a new link with them built in.
                    </Text>
                    <Steps steps={IS_TV ? [
                        'Open its website and choose your settings. No browser on this TV? Use your phone.',
                        'Copy the link it gives you at the end.',
                        'Send it with the QR code above, or type it.',
                    ] : [
                        'Open its website and choose your settings.',
                        'Copy the link it gives you at the end.',
                        'Come back: Glide offers to add it.',
                    ]} />
                    <Text style={[type.caption, { color: colors.textTertiary }]}>
                        That link can hold your sign-in for the addon. Glide keeps it encrypted on this device and never shows it in full.
                    </Text>
                </Panel>
            </>
        );
    }
    if (p.status === 'adultBlocked') {
        return (
            <>
                <Panel>{header}</Panel>
                <Panel>
                    <Text style={[type.heading, { color: colors.text }]}>This addon is marked as adult</Text>
                    <Text style={[type.body, { color: colors.textSecondary }]}>
                        Its rows and sources may show sexual content. To add it, first turn on Allow adult addons in Settings › Addons.
                    </Text>
                    <Text style={[type.caption, { color: colors.textTertiary }]}>
                        Only for people 18 or over. You can turn the setting off again at any time; adult addons then stop showing.
                    </Text>
                </Panel>
            </>
        );
    }

    const caps = capabilities(m);
    const { adds, types } = offerLabels(m);
    return (
        <>
            <Panel>
                {header}
                {!!m.description && <Text style={[type.body, { color: colors.textSecondary }]} numberOfLines={4}>{m.description}</Text>}
                {m.adult && allowAdult && (
                    <Text style={[type.body, { color: colors.warning }]}>
                        This addon is marked as adult: its rows and sources may show sexual content. Only for people 18 or over.
                    </Text>
                )}
                <View style={styles.section}>
                    <Text style={[type.caption, { color: colors.textTertiary }]}>It adds</Text>
                    <View style={styles.pills}>
                        {[...adds, ...types].map(label => (
                            <View key={label} style={[styles.pill, { backgroundColor: colors.fill }]}>
                                <Text style={[type.label, { color: colors.text }]}>{label}</Text>
                            </View>
                        ))}
                    </View>
                </View>
                {caps.rows.length > 0 && (
                    <View style={styles.section}>
                        <Text style={[type.caption, { color: colors.textTertiary }]}>Rows it adds to Discover</Text>
                        {caps.rows.map(c => (
                            <Text key={`${c.type}/${c.id}`} style={[type.body, { color: colors.text }]}>
                                {c.name} <Text style={{ color: colors.textTertiary }}>· {typeLabel(c.type)}</Text>
                            </Text>
                        ))}
                    </View>
                )}
            </Panel>
            {p.status === 'already' && <Note icon="check-circle" title="Already added" text="This addon is in your list with this link." />}
            {p.status === 'replace' && (
                <Note
                    icon="refresh-cw"
                    title="You already have this addon"
                    text="It's in your list with another link. Replace it to use this one; its place in the list and your row choices stay."
                />
            )}
            {caps.rows.length === 0 && caps.sources && (
                <Note
                    icon="info"
                    title="This addon adds no rows to Discover"
                    text="It finds sources for films and shows you open from another addon. Without an addon that lists films, you won't see it working."
                />
            )}
            {caps.sources && (
                <Text style={[type.caption, styles.footnote, { color: colors.textTertiary }]}>
                    Glide only plays links that work in its player. Sources it can't play are left out.
                </Text>
            )}
        </>
    );
}

/** Logo, name, version and host: the top of the preview card and of the details screen. */
export function AddonHeader({ manifest, host, large }: { manifest: Manifest; host: string; large?: boolean }) {
    const { colors } = useUiTheme();
    return (
        <View style={styles.header}>
            <AddonLogo manifest={manifest} size={large ? 64 : 52} />
            <View style={styles.flex}>
                <Text style={[large ? type.title : type.heading, { color: colors.text }]} numberOfLines={2}>{manifest.name}</Text>
                <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>Version {manifest.version} · {host}</Text>
            </View>
        </View>
    );
}

/** The addon's logo, or its first letter when it has none or it doesn't load (SVG logos don't). */
export function AddonLogo({ manifest, size }: { manifest: Manifest; size: number }) {
    const { colors } = useUiTheme();
    const [failed, setFailed] = useState(false);
    const box = { width: size, height: size, borderRadius: size * 0.27, backgroundColor: colors.fillStrong };
    if (manifest.logo && !failed) {
        return <Image nativeID={KEEP_COLOURS} source={imageSource(manifest.logo)} resizeMethod="resize" onError={() => setFailed(true)} style={box} accessibilityIgnoresInvertColors />;
    }
    return (
        <View style={[box, styles.letter]}>
            <Text style={[type.heading, { color: colors.text, fontSize: size * 0.4, lineHeight: size * 0.5 }]}>
                {manifest.name.trim().charAt(0).toUpperCase() || '?'}
            </Text>
        </View>
    );
}

function Panel({ children }: { children: React.ReactNode }) {
    const { colors } = useUiTheme();
    return <View style={[styles.panel, { backgroundColor: colors.fill }]}>{children}</View>;
}

function Note({ icon, title, text }: { icon: IconName; title: string; text: string }) {
    const { colors } = useUiTheme();
    return (
        <View style={[styles.note, { backgroundColor: colors.fill }]}>
            <Feather name={icon} size={20} color={colors.text} />
            <View style={styles.flex}>
                <Text style={[type.row, { color: colors.text }]}>{title}</Text>
                <Text style={[type.body, { color: colors.textSecondary }]}>{text}</Text>
            </View>
        </View>
    );
}

export function Steps({ steps }: { steps: string[] }) {
    const { colors } = useUiTheme();
    return (
        <View style={styles.steps}>
            {steps.map((s, i) => (
                <View key={s} style={styles.step}>
                    <Text style={[type.row, styles.stepNumber, { color: colors.text }]}>{i + 1}</Text>
                    <Text style={[type.body, styles.flex, { color: colors.text }]}>{s}</Text>
                </View>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    body: { paddingHorizontal: metrics.space.lg, paddingBottom: metrics.space.sm, gap: metrics.space.lg },
    field: { gap: metrics.space.xs },
    fieldLabel: { paddingLeft: metrics.space.xs },
    input: {
        flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm,
        height: 52, borderRadius: metrics.radius.pill, borderWidth: 2, paddingLeft: metrics.space.lg, paddingRight: 4,
    },
    inputText: { flex: 1, paddingVertical: 0 },
    // The shapes keep 16 inside this (DotsMath.layout): the page's 48 at the right, level with the code.
    dots: { position: 'absolute', left: 520, width: 408 },
    dotsWaiting: { top: 43, height: 343 },
    dotsArrived: { top: 66, height: 408 },
    tvQr: { position: 'absolute', left: 48, top: 85 },
    tvQrSetup: { position: 'absolute', left: 626, top: 27 },
    tvWords: { position: 'absolute', left: 335, top: 66, width: 288, height: 296, justifyContent: 'center', gap: metrics.space.md },
    tvFound: { position: 'absolute', left: 48, top: 27, width: 440, height: 486, justifyContent: 'center', gap: metrics.space.sm },
    tvFoundSetup: { width: 520 },
    // Room round the buttons for their focus growth and shadow, which a ScrollView would clip.
    tvScroll: { flexGrow: 0, marginHorizontal: -metrics.space.md },
    tvScrollBody: { gap: metrics.space.lg, paddingHorizontal: metrics.space.md, paddingVertical: metrics.space.sm },
    tvButtons: { flexDirection: 'row', gap: metrics.space.xl },
    tvBand: { position: 'absolute', left: 48, top: 390, width: 864, gap: 6 },
    tvBandSetup: { left: 600, top: 302, width: 312 },
    tvRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
    tvRowSetup: { flexWrap: 'wrap' },
    // As wide as the row, so the buttons wrap under it.
    tvInputSetup: { width: '100%' },
    checking: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.md },
    panel: { borderRadius: metrics.radius.card, padding: metrics.space.lg, gap: metrics.space.md },
    header: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.md },
    letter: { alignItems: 'center', justifyContent: 'center' },
    section: { gap: metrics.space.sm },
    pills: { flexDirection: 'row', flexWrap: 'wrap', gap: metrics.space.sm },
    pill: { height: 32, paddingHorizontal: metrics.space.md, borderRadius: metrics.radius.pill, justifyContent: 'center' },
    note: { flexDirection: 'row', gap: metrics.space.md, borderRadius: metrics.radius.lg, padding: metrics.space.lg },
    footnote: { paddingHorizontal: metrics.space.xs },
    steps: { gap: 10 },
    step: { flexDirection: 'row', gap: 14 },
    stepNumber: { width: 12 },
    buttons: { flexDirection: 'row', gap: 10 },
});

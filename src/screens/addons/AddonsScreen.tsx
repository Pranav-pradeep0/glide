// Settings › Addons (docs/addons.md design S1): explainer, installed list, Add addon, adult and Discover switches.
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from '@react-native-vector-icons/feather';
import { Card, focusColors, groupItemStyle, ListGroup, ListRow, SectionLabel, Sheet, showDialog, Switch, Touchable } from '@/components/ui';
import { ListHeader } from '@/components/VideoRow';
import { AddAddonSheet, AddonLogo, Steps } from '@/components/addons/AddAddonSheet';
import { useTheme } from '@/hooks/useTheme';
import { haptic } from '@/native/HapticModule';
import { AddonService } from '@/services/addons/AddonService';
import { offersLine } from '@/services/addons/route';
import { shownAddons, useAddonStore, type InstalledAddon } from '@/store/addonStore';
import { metrics, type } from '@/theme/theme';
import type { RootStackParamList } from '@/types';
import { IS_TV, KEEP_HUE } from '@/utils/tv';
import { LANGUAGES } from '@/utils/languages';

/** Every addon row is this tall, which turns a drag distance into a place in the list. */
const ROW = 68;
const STEP = ROW + 2; // ListGroup's 2 dp gap

export default function AddonsScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Addons'>) {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const all = useAddonStore(s => s.addons);
    const allowAdult = useAddonStore(s => s.allowAdult);
    const autoNextSource = useAddonStore(s => s.autoNextSource);
    const setAutoNextSource = useAddonStore(s => s.setAutoNextSource);
    const dataSaver = useAddonStore(s => s.dataSaver);
    const setDataSaver = useAddonStore(s => s.setDataSaver);
    const showDiscover = useAddonStore(s => s.showDiscover);
    const setShowDiscover = useAddonStore(s => s.setShowDiscover);
    const recommendLanguage = useAddonStore(s => s.recommendLanguage);
    const [languages, setLanguages] = useState(false);
    const broken = useAddonStore(s => s.broken);
    const addons = useMemo(() => shownAddons({ addons: all, allowAdult }), [all, allowAdult]);
    // A shared link, or "Add it again" from an addon's page, opens the sheet. Params are a new
    // object on every navigate, so asking again reopens it (state adjusted while rendering).
    const params = route.params;
    const asked = (p: typeof params) => (p?.link || p?.add ? { link: p.link } : null);
    const [sheet, setSheet] = useState<{ link?: string } | null>(() => asked(params));
    const [seenParams, setSeenParams] = useState(params);
    if (params !== seenParams) {
        setSeenParams(params);
        const ask = asked(params);
        if (ask) { setSheet(ask); }
    }
    const scroll = useRef<ScrollViewInstance>(null);
    const adultY = useRef(0);
    // Bumped by S2d's "Go to setting": the switch row remounts and takes the TV focus.
    const [adultFocus, setAdultFocus] = useState(0);

    // Manifests older than a day; also opens the links, so ones that can't be say "Add it again".
    useFocusEffect(useCallback(() => { AddonService.refreshManifests().catch(() => {}); }, []));

    const setAllowAdult = (allow: boolean) => {
        if (!allow) {
            useAddonStore.getState().setAllowAdult(false);
            return;
        }
        showDialog('Allow adult addons?', 'Addons marked as adult may show sexual content. Only for people 18 or over.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Allow', onPress: () => useAddonStore.getState().setAllowAdult(true) },
        ]);
    };

    return (
        <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top }]}>
            <ListHeader title="Addons" onBack={IS_TV ? undefined : navigation.goBack} />
            <ScrollView
                ref={scroll}
                contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + metrics.space.xxl + metrics.overscanY }]}
            >
                <Card style={styles.intro}>
                    <Text style={[type.heading, { color: colors.text }]}>Add sources from the web</Text>
                    <Text style={[type.body, { color: colors.textSecondary }]}>
                        Addons are small web services you add by link. They can list films and shows to browse, find subtitles,
                        or play videos from your own server. Glide comes with none: you choose what to add. Addons made for
                        Stremio work here.
                    </Text>
                    <Steps steps={["Copy the addon's link.", 'Choose Add addon and paste it.', 'Check what it offers, then install.']} />
                    <Text style={[type.caption, { color: colors.textTertiary }]}>
                        Addons are made by other people, not by Glide, and Glide doesn't host any content. Only add ones
                        you trust, and only watch what you have the right to.
                    </Text>
                </Card>

                {addons.length > 0 && <SectionLabel title="Installed" />}
                <AddonList
                    addons={addons}
                    broken={broken}
                    onOpen={id => navigation.navigate('AddonDetail', { id })}
                    onAdd={() => setSheet({})}
                />
                {addons.length > 1 && (
                    <Text style={[type.caption, styles.footnote, { color: colors.textTertiary }]}>
                        {IS_TV ? "Change the order on each addon's page. " : 'Drag ≡ to change the order. '}
                        The order decides which addon's sources and subtitles are listed first.
                    </Text>
                )}

                <View onLayout={e => { adultY.current = e.nativeEvent.layout.y; }} style={styles.adult}>
                    <ListGroup>
                        <ListRow
                            key={adultFocus}
                            preferFocus={adultFocus > 0}
                            title="Allow adult addons"
                            caption={allowAdult
                                ? 'On: addons marked as adult can be added and are shown'
                                : "Off: addons marked as adult can't be added and are hidden"}
                            toggle={{ value: allowAdult, onChange: setAllowAdult }}
                        />
                        <ListRow
                            title="Try the next source automatically"
                            caption="When a source fails to start, play the next one after 5 seconds."
                            toggle={{ value: autoNextSource, onChange: setAutoNextSource }}
                        />
                        <ListRow
                            title="Recommended language"
                            caption="Sources in this language are recommended first."
                            value={LANGUAGES.find(l => l.code === recommendLanguage)?.name ?? 'Any'}
                            chevron
                            onPress={() => setLanguages(true)}
                        />
                        <ListRow
                            title="Data saver"
                            caption="Choose the smallest file at each quality."
                            toggle={{ value: dataSaver, onChange: setDataSaver }}
                        />
                        <ListRow
                            title="Show Discover"
                            toggle={{ value: showDiscover, onChange: setShowDiscover }}
                        />
                    </ListGroup>
                </View>
            </ScrollView>

            <RecommendLanguageSheet visible={languages} onClose={() => setLanguages(false)} />

            <AddAddonSheet
                visible={!!sheet}
                link={sheet?.link}
                onClose={() => setSheet(null)}
                onAdultSetting={() => {
                    setSheet(null);
                    setAdultFocus(n => n + 1);
                    scroll.current?.scrollTo({ y: Math.max(0, adultY.current - metrics.space.lg) });
                }}
            />
        </View>
    );
}

/** The board's order (§12.8, Sources page): the languages Glide's users watch most, then the rest. */
const FIRST = ['en', 'hi', 'ta', 'te', 'ml', 'kn', 'ja', 'ko', 'es', 'fr'];
const LANGUAGE_CHOICES = [
    { code: null, name: 'Any' },
    ...FIRST.map(c => LANGUAGES.find(l => l.code === c)!),
    ...LANGUAGES.filter(l => !FIRST.includes(l.code)),
];

/** Recommended language: Any (no language rule), else sources in that language first (board, Sources page). */
function RecommendLanguageSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
    const { colors } = useTheme();
    const current = useAddonStore(s => s.recommendLanguage);
    const set = useAddonStore(s => s.setRecommendLanguage);
    return (
        <Sheet visible={visible} onClose={onClose} title="Recommended language" maxHeight={0.8} side>
            <Text style={[type.caption, styles.footnote, { color: colors.textSecondary }]}>Sources in this language are recommended first.</Text>
            <ScrollView>
                <ListGroup inset>
                    {LANGUAGE_CHOICES.map(l => (
                        <ListRow
                            key={l.name}
                            title={l.name}
                            selected={l.code === current}
                            preferFocus={visible && l.code === current}
                            onPress={() => { set(l.code); onClose(); }}
                        />
                    ))}
                </ListGroup>
            </ScrollView>
        </Sheet>
    );
}

interface Drag {
    /** Place of the row being dragged, or -1. */
    from: SharedValue<number>;
    /** Where it would land if dropped now. */
    over: SharedValue<number>;
    finger: SharedValue<number>;
}

// ponytail: no auto-scroll while dragging; a handful of addons fits on screen. QueueList has it if needed.
function AddonList({ addons, broken, onOpen, onAdd }: {
    addons: InstalledAddon[];
    broken: string[];
    onOpen: (id: string) => void;
    onAdd: () => void;
}) {
    const { colors } = useTheme();
    const from = useSharedValue(-1);
    const over = useSharedValue(-1);
    const finger = useSharedValue(0);
    const drag = useMemo(() => ({ from, over, finger }), [from, over, finger]);
    // The new order has rendered: drop the drag offsets in the same pass.
    useLayoutEffect(() => {
        drag.from.set(-1);
        drag.over.set(-1);
    }, [addons, drag]);
    const onMove = useCallback((id: string, to: number) => useAddonStore.getState().move(id, to), []);
    const count = addons.length;

    return (
        <View style={styles.group}>
            {addons.map((a, i) => (
                <AddonRow
                    key={a.id}
                    addon={a}
                    index={i}
                    count={count}
                    broken={broken.includes(a.id)}
                    drag={drag}
                    onOpen={onOpen}
                    onMove={onMove}
                />
            ))}
            <View style={[groupItemStyle(count, count + 1), { backgroundColor: colors.surface }]}>
                <ListRow icon="plus" title="Add addon" onPress={onAdd} />
            </View>
        </View>
    );
}

function AddonRow({ addon, index, count, broken, drag, onOpen, onMove }: {
    addon: InstalledAddon;
    index: number;
    count: number;
    broken: boolean;
    drag: Drag;
    onOpen: (id: string) => void;
    onMove: (id: string, to: number) => void;
}) {
    const { colors } = useTheme();
    const { id, manifest } = addon;
    const on = addon.enabled && !broken;
    const line = broken ? 'Add it again' : offersLine(manifest);

    const pan = useMemo(() => Gesture.Pan()
        .minDistance(0)
        .onStart(() => {
            drag.finger.set(0);
            drag.over.set(index);
            drag.from.set(index);
            runOnJS(haptic)('longPress');
        })
        .onUpdate(e => {
            drag.finger.set(e.translationY);
            const slot = Math.min(count - 1, Math.max(0, Math.round(index + e.translationY / STEP)));
            if (slot !== drag.over.get()) {
                drag.over.set(slot);
                runOnJS(haptic)('segmentTick');
            }
        })
        .onEnd((_e, success) => {
            const to = drag.over.get();
            if (success && drag.from.get() === index && to !== index) {
                // Offsets stay until the new order renders (AddonList's layout effect).
                runOnJS(onMove)(id, to);
            } else {
                drag.from.set(-1);
                drag.over.set(-1);
            }
        }), [drag, index, count, id, onMove]);

    const moving = useAnimatedStyle(() => {
        const from = drag.from.get();
        if (from < 0) { return { transform: [{ translateY: 0 }], zIndex: 0, elevation: 0 }; }
        if (from === index) { return { transform: [{ translateY: drag.finger.get() }], zIndex: 1, elevation: 8 }; }
        const o = drag.over.get();
        const shift = from < index && index <= o ? -STEP : o <= index && index < from ? STEP : 0;
        return { transform: [{ translateY: withTiming(shift, { duration: 150 }) }], zIndex: 0, elevation: 0 };
    });

    return (
        <Animated.View style={[groupItemStyle(index, count + 1), { backgroundColor: colors.surface }, moving]}>
            <View style={styles.row}>
                {/* Touch only: TV moves addons with the buttons on their page. */}
                {!IS_TV && count > 1 && (
                    <GestureDetector gesture={pan}>
                        <View
                            style={styles.handle}
                            accessible
                            accessibilityLabel={`Reorder ${manifest.name}`}
                            accessibilityActions={[
                                ...(index > 0 ? [{ name: 'moveUp', label: 'Move up' }] : []),
                                ...(index < count - 1 ? [{ name: 'moveDown', label: 'Move down' }] : []),
                            ]}
                            onAccessibilityAction={e => onMove(id, e.nativeEvent.actionName === 'moveUp' ? index - 1 : index + 1)}
                        >
                            <Feather name="menu" size={20} color={colors.textTertiary} />
                        </View>
                    </GestureDetector>
                )}
                <Touchable
                    style={[styles.main, (IS_TV || count < 2) && styles.mainAlone]}
                    stateLayer
                    scaleTo={1}
                    onPress={() => onOpen(id)}
                    accessibilityLabel={manifest.name}
                    accessibilityHint={line}
                >
                    {tvFocused => (<>
                        <AddonLogo manifest={manifest} size={40} />
                        <View style={[styles.text, !on && styles.off]}>
                            <Text style={[type.row, { color: focusColors(colors, tvFocused).text }]} numberOfLines={1}>{manifest.name}</Text>
                            <Text nativeID={broken ? KEEP_HUE : undefined} style={[type.caption, { color: broken ? colors.error : focusColors(colors, tvFocused).textSecondary }]} numberOfLines={1}>{line}</Text>
                        </View>
                    </>)}
                </Touchable>
                <View style={styles.switch}>
                    <Switch
                        value={on}
                        disabled={broken}
                        onValueChange={v => useAddonStore.getState().setEnabled(id, v)}
                        accessibilityLabel={`Use ${manifest.name}`}
                    />
                </View>
            </View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    content: { paddingHorizontal: metrics.gutter, paddingTop: metrics.space.sm, gap: metrics.space.sm },
    intro: { gap: metrics.space.md, marginBottom: metrics.space.md },
    group: { gap: 2 },
    footnote: { paddingHorizontal: metrics.space.xs },
    adult: { marginTop: metrics.space.lg },
    row: { flexDirection: 'row', alignItems: 'center', height: ROW },
    handle: { width: 44, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
    main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, alignSelf: 'stretch' },
    mainAlone: { paddingLeft: metrics.space.lg },
    text: { flex: 1, gap: 2 },
    off: { opacity: 0.5 },
    switch: { paddingHorizontal: metrics.space.lg },
});

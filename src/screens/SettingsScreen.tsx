import React, { useCallback, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    FlatList,
    TextInput,
    Image,
    useWindowDimensions,
    Linking,
    DeviceEventEmitter,
    ScrollViewInstance,
} from 'react-native';
import Slider from '@react-native-community/slider';
import { DEFAULT_APP_SETTINGS, HAPTIC_PRESETS, HAPTIC_STRENGTH_MIN, hapticPresetAt, SUBTITLE_FONT_FAMILY, useAppStore } from '../store/appStore';
import { useVideoHistoryStore } from '../store/videoHistoryStore';
import { useTheme } from '../hooks/useTheme';
import { ADDONS_ENABLED, PRIVACY_POLICY_URL, SUBTITLE_COLORS } from '../utils/constants';
import { shownAddons, useAddonStore } from '@/store/addonStore';
import { FileService } from '@/services/FileService';
import { LANGUAGES } from '@/utils/languages';
import HapticModule from '../native/HapticModule';
import { ShakeDetector } from '../hooks/video-player';
import Feather from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { SharedValue, runOnJS, useAnimatedScrollHandler, useSharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useLessMotion } from '@/hooks/useLessMotion';
import { LicencesSheet } from '@/components/LicencesSheet';
import { TvStepper } from '@/components/ui/TvStepper';
import { Chip, focusColors, groupItemStyle, IconButton, ListGroup, ListRow, SectionLabel, Segmented, Sheet, showDialog, showSnackbar, Touchable } from '@/components/ui';
import { metrics, type } from '@/theme/theme';
import { AppSettings, ShakeAction, ThemeMode } from '../types';
import pkg from '../../package.json';
import { LOW_MEMORY, NATIVE_API_LEVEL } from '@/native/GlideNative';
import { ACTIVE_RELEASE_HASH } from 'react-native-stallion';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { TelegramService, useTelegramSaves } from '@/services/TelegramService';
import { formatFileSize } from '@/utils/formatUtils';
import { IS_TV } from '@/utils/tv';
import {
    SUBTITLE_LINE_HEIGHT_RATIO,
    SUBTITLE_MAX_WIDTH,
    SUBTITLE_OUTLINE_OFFSET_Y,
    subtitleMinHeight,
    subtitlePreviewGeometry,
} from '@/utils/subtitleGeometry';
import { LayoutPreviews } from '@/components/addons/DiscoverLayoutPick';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { MainTabParamList, RootStackParamList } from '@/types';
import { useAlbums } from '@/hooks/useMediaService';
import { useHiddenFolders } from '@/storage/prefs';

const AnimatedText = Animated.createAnimatedComponent(Text);

// Phone: once the chips have scrolled away, a column of section icons keeps the jump (board settings-phone-rail).
const RAIL_W = 56;
const RAIL_ICONS: Record<string, React.ComponentProps<typeof Feather>['name']> = {
    addons: 'package', playback: 'play-circle', display: 'sun', home: 'home', gestures: 'smartphone',
    subtitles: 'message-square', music: 'music', storage: 'archive', about: 'info',
};

const RailButton = React.memo(function RailButton({ id, title, lit, onJump }: { id: string; title: string; lit: boolean; onJump: (id: string) => void }) {
    const { colors } = useTheme();
    return (
        <Touchable
            onPress={() => onJump(id)}
            accessibilityLabel={title}
            accessibilityState={{ selected: lit }}
            style={[styles.railBtn, lit && { backgroundColor: colors.primary }]}
        >
            <Feather name={RAIL_ICONS[id] ?? 'circle'} size={22} color={lit ? colors.onPrimary : colors.textSecondary} />
        </Touchable>
    );
});
const noop = () => {};
const PREVIEW_STILL = require('../assets/subtitle-preview.jpg');

const RESET_LABEL = 'Reset to default';

const SUBTITLE_STYLES = [
    { key: 'none', label: 'None' },
    { key: 'outline', label: 'Outline' },
    { key: 'box', label: 'Box' },
] as const;

const THEME_MODES: { key: ThemeMode; label: string }[] = [
    { key: 'system', label: 'Device' },
    { key: 'light', label: 'Light' },
    { key: 'dark', label: 'Dark' },
];

// ---------------------------------------------------------------------------
// Rows the kit does not cover: a slider with its label, and a row of chips.

type SliderProps = React.ComponentProps<typeof Slider>;

function SliderRow({ title, valueText, caption, tvStep, ...slider }: SliderProps & {
    title: string;
    valueText?: string;
    caption?: string;
    /** TV step where the slider has none (continuous). */
    tvStep?: number;
}) {
    const { colors } = useTheme();
    const { minimumValue = 0, maximumValue = 1, step, value = minimumValue, onValueChange, onSlidingComplete } = slider;
    return (
        <View style={styles.block}>
            <View style={styles.blockHeader}>
                <View style={styles.flex}>
                    <Text style={[type.row, styles.regular, { color: colors.text }]}>{title}</Text>
                    {!!caption && <Text style={[type.caption, { color: colors.textSecondary }]}>{caption}</Text>}
                </View>
                {/* TV: the D-pad can't drag a slider, so the value gets − and + buttons instead. */}
                {IS_TV ? (
                    <TvStepper
                        value={value}
                        min={minimumValue}
                        max={maximumValue}
                        step={tvStep ?? step ?? 1}
                        format={() => valueText ?? String(value)}
                        onChange={v => {
                            onValueChange?.(v);
                            onSlidingComplete?.(v);
                        }}
                        accessibilityLabel={title}
                    />
                ) : !!valueText && <Text style={[type.body, styles.tnum, { color: colors.textSecondary }]}>{valueText}</Text>}
            </View>
            {!IS_TV && <Slider
                style={styles.slider}
                accessibilityLabel={title}
                minimumTrackTintColor={colors.primary}
                maximumTrackTintColor={colors.fillStrong}
                thumbTintColor={colors.primary}
                {...slider}
            />}
        </View>
    );
}

const LAYOUTS = [{ key: 'rows' as const, label: 'Rows' }, { key: 'wheel' as const, label: 'Wheel' }];

function ChipRow({ title, children }: { title: string; children: React.ReactNode }) {
    const { colors } = useTheme();
    return (
        <View style={styles.block}>
            <Text style={[type.row, styles.regular, { color: colors.text }]}>{title}</Text>
            {children}
        </View>
    );
}

// ---------------------------------------------------------------------------

// Local state so dragging only re-renders this slider; the preview follows via the shared value.
const FontSizeSliderControl = React.memo(({ fontSizeSV, onFinalChange }: {
    fontSizeSV: SharedValue<number>;
    onFinalChange: (size: number) => void;
}) => {
    const [displaySize, setDisplaySize] = React.useState(fontSizeSV.value);
    return (
        <SliderRow
            title="Size"
            caption={IS_TV ? undefined : 'Pinch subtitles in the player to resize'}
            valueText={`${Math.round(displaySize)} px`}
            minimumValue={12}
            maximumValue={40}
            tvStep={2}
            value={displaySize}
            onValueChange={(val) => {
                fontSizeSV.value = val;
                setDisplaySize(val);
            }}
            onSlidingComplete={(val) => onFinalChange(Math.round(val))}
        />
    );
});

function toRgba(hex: string, opacity: number) {
    const channel = (i: number) => parseInt(hex.slice(i, i + 2), 16);
    return `rgba(${channel(1)}, ${channel(3)}, ${channel(5)}, ${opacity})`;
}

// The still is 2.4:1 (3840x1600 original, stored 960 wide).
const PREVIEW_STILL_ASPECT = 960 / 400;

/**
 * A miniature of the player: the screen as full-screen landscape (long side first), the still
 * letterboxed in it, the subtitle drawn as SubtitleOverlay does with every dp times
 * k = frame width / player width. Only the slider's shared value moves while dragging.
 */
const SubtitlePreviewSection = React.memo(({ fontSizeSV, settings }: {
    fontSizeSV: SharedValue<number>;
    settings: AppSettings;
}) => {
    const { width: winW, height: winH } = useWindowDimensions();
    const [frameW, setFrameW] = React.useState(0);
    const playerW = Math.max(winW, winH);
    const playerH = Math.min(winW, winH);
    const g = subtitlePreviewGeometry(playerW, playerH, frameW, settings.subtitlePositionLandscape);

    // The scale lives in a shared value so the UI thread always has the measured one (before the
    // frame is measured k is 0, and Android refuses a text size of 0).
    const kSV = useSharedValue(g.k);
    React.useEffect(() => { kSV.value = g.k; }, [g.k, kSV]);
    const textStyle = useAnimatedStyle(() => {
        const size = Math.max(1, fontSizeSV.value * kSV.value);
        return { fontSize: size, lineHeight: size * SUBTITLE_LINE_HEIGHT_RATIO };
    });
    const boxStyle = useAnimatedStyle(() => ({ minHeight: subtitleMinHeight(fontSizeSV.value) * kSV.value }));

    const outlined = settings.subtitleEdgeStyle !== 'none';
    const boxColor = settings.subtitleBackgroundColor === 'transparent'
        ? 'transparent'
        : toRgba(settings.subtitleBackgroundColor, settings.subtitleBackgroundOpacity);

    return (
        <View style={styles.block}>
            <View
                style={styles.previewFrame}
                onLayout={e => setFrameW(e.nativeEvent.layout.width)}
                accessibilityLabel="Subtitle preview"
            >
                {frameW > 0 && (
                    <View style={{ width: frameW, height: g.frameH, backgroundColor: '#000' }}>
                        <Image
                            source={PREVIEW_STILL}
                            // Exact size, no resizeMethod: "resize" cropped this bundled still on Android.
                            style={{ width: frameW, height: g.frameH }}
                            resizeMode="contain"
                        />
                        <View style={[styles.previewLayer, { paddingHorizontal: g.sideMargin, transform: [{ translateY: g.offsetY }] }]}>
                            <Animated.View style={[
                                {
                                    backgroundColor: boxColor,
                                    paddingHorizontal: g.padX,
                                    paddingVertical: g.padY,
                                    borderRadius: g.radius,
                                    maxWidth: `${SUBTITLE_MAX_WIDTH * 100}%`,
                                    justifyContent: 'center',
                                },
                                boxStyle,
                            ]}>
                                <AnimatedText numberOfLines={4} style={[
                                    styles.previewText,
                                    {
                                        color: settings.subtitleColor,
                                        fontWeight: String(settings.subtitleFontWeight) as any,
                                        fontFamily: settings.subtitleFontFamily || 'Roboto',
                                        letterSpacing: g.letterSpacing,
                                    },
                                    outlined && settings.subtitleOutlineWidth > 0 && {
                                        textShadowColor: '#000000',
                                        textShadowOffset: { width: 0, height: SUBTITLE_OUTLINE_OFFSET_Y * g.k },
                                        textShadowRadius: settings.subtitleOutlineWidth * g.k,
                                    },
                                    textStyle,
                                ]}>
                                    This is a subtitle preview
                                </AnimatedText>
                            </Animated.View>
                        </View>
                    </View>
                )}
            </View>
        </View>
    );
});

// ---------------------------------------------------------------------------

interface Section { key: string; title: string; body: React.ReactNode }

/**
 * TV: one name in the section list. Memoised with stable callbacks, so a focus move re-renders only
 * the row that gains the "chosen" state and the one that loses it. Focus chooses (no picture loads).
 */
const SectionRow = React.memo(function SectionRow({ id, title, chosen, focusable, preferFocus, onChoose, onTag }: {
    id: string;
    title: string;
    chosen: boolean;
    focusable: boolean;
    preferFocus: boolean;
    onChoose: (id: string) => void;
    onTag: (tag: number) => void;
}) {
    const { colors } = useTheme();
    return (
        <Touchable
            onPress={() => onChoose(id)}
            onFocus={e => { onTag(e.nativeEvent.target); onChoose(id); }}
            focusable={focusable}
            preferFocus={preferFocus}
            accessibilityLabel={title}
            accessibilityState={{ selected: chosen }}
            // Touchable's TV focus fill (white) replaces this grey while the row has focus.
            style={[styles.tvSection, chosen && { backgroundColor: colors.stripChosen }]}
        >
            {tvFocused => (
                <Text
                    style={[type.row, chosen && styles.bold, { color: tvFocused ? colors.onPrimary : chosen ? colors.text : colors.textSecondary }]}
                    numberOfLines={1}
                >
                    {title}
                </Text>
            )}
        </Touchable>
    );
});

export default function SettingsScreen() {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
    const versionTaps = useRef(0);

    const settings = useAppStore((state) => state.settings);
    const updateSettings = useAppStore((state) => state.updateSettings);
    const toggleHaptics = useAppStore((state) => state.toggleHaptics);
    const setHapticStrength = useAppStore((state) => state.setHapticStrength);
    const resetSubtitleSettings = useAppStore((state) => state.resetSubtitleSettings);
    const setCrashReportsEnabled = useAppStore((state) => state.setCrashReportsEnabled);
    const clearAllHistory = useVideoHistoryStore((state) => state.clearAllHistory);
    const [languageModalVisible, setLanguageModalVisible] = React.useState(false);
    const [foldersVisible, setFoldersVisible] = React.useState(false);
    // Params are a new object on every navigate, so asking again reopens it.
    const params = useRoute<RouteProp<MainTabParamList, 'Settings'>>().params;
    React.useEffect(() => {
        if (params?.openFolders) setFoldersVisible(true);
    }, [params]);
    const [licencesVisible, setLicencesVisible] = React.useState(false);
    const [searchQuery, setSearchQuery] = React.useState('');
    const [searchFocused, setSearchFocused] = React.useState(false);
    const [shakeTestEnabled, setShakeTestEnabled] = React.useState(false);

    const fontSizeSV = useSharedValue(settings.subtitleFontSize);
    // Stable, so the memoised slider below skips the screen's re-renders.
    const setSubtitleFontSize = useCallback((subtitleFontSize: number) => updateSettings({ subtitleFontSize }), [updateSettings]);
    React.useEffect(() => {
        fontSizeSV.value = settings.subtitleFontSize;
    }, [settings.subtitleFontSize, fontSizeSV]);

    const filteredLanguages = React.useMemo(() => {
        const query = searchQuery.toLowerCase();
        const autoOption = { code: 'auto', name: 'Auto', nativeName: 'Automatic', aliases: [] };
        if (!query) {
            return [autoOption, ...LANGUAGES];
        }
        const matches = LANGUAGES.filter(l =>
            l.name.toLowerCase().includes(query) ||
            l.nativeName.toLowerCase().includes(query) ||
            l.code.toLowerCase().includes(query)
        );
        return [autoOption, ...matches];
    }, [searchQuery]);

    const { hapticSettings } = settings;

    const handleShakeTestHit = useCallback(() => {
        if (HapticModule) {
            HapticModule.vibrate(80, 160);
        }
    }, []);

    function handleClearCache() {
        showDialog(
            'Clear subtitle cache',
            'This will delete all cached subtitles. Continue?',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Clear',
                    style: 'destructive',
                    onPress: async () => {
                        await FileService.cleanSubtitleCache();
                        showSnackbar({ text: 'Subtitle cache cleared', tone: 'confirm' });
                    },
                },
            ]
        );
    }

    // Null until Telegram has been used here, so the row stays hidden.
    const [telegramBytes, setTelegramBytes] = React.useState<number | null>(null);
    useFocusEffect(useCallback(() => { TelegramService.cacheSize().then(setTelegramBytes, () => {}); }, []));
    const telegramSaves = useTelegramSaves();
    const savedBytes = telegramSaves.reduce((n, x) => n + x.done, 0);

    function handleDeleteSaves() {
        showDialog(
            'Delete downloaded films',
            'Films downloaded from Telegram to watch offline are deleted from this device. They stay in Telegram.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        await TelegramService.deleteSaves();
                        showSnackbar({ text: 'Downloaded films deleted', tone: 'confirm' });
                    },
                },
            ]
        );
    }

    function handleClearTelegram() {
        showDialog(
            'Clear Telegram cache',
            'Parts of Telegram videos kept from streaming are deleted. Downloaded films stay.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Clear',
                    style: 'destructive',
                    onPress: async () => {
                        await TelegramService.clearCache();
                        setTelegramBytes(0);
                        showSnackbar({ text: 'Telegram cache cleared', tone: 'confirm' });
                    },
                },
            ]
        );
    }

    function handleResetShakeIntensity() {
        showDialog(
            'Reset shake strength',
            'This will reset shake strength to default. Continue?',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Reset',
                    style: 'destructive',
                    onPress: () => updateSettings({ shakeThreshold: DEFAULT_APP_SETTINGS.shakeThreshold }),
                },
            ]
        );
    }

    function handleClearHistory() {
        showDialog(
            'Clear watch history',
            'This will delete all playback progress and bookmarks. Continue?',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Clear',
                    style: 'destructive',
                    onPress: () => {
                        clearAllHistory();
                        showSnackbar({ text: 'Watch history cleared', tone: 'confirm' });
                    },
                },
            ]
        );
    }

    function selectSubtitleStyle(key: typeof SUBTITLE_STYLES[number]['key']) {
        if (key === 'box') {
            updateSettings({ subtitleBackgroundColor: '#000000', subtitleEdgeStyle: 'none' });
        } else {
            updateSettings({ subtitleBackgroundColor: 'transparent', subtitleEdgeStyle: key });
        }
    }

    const subtitleStyle = settings.subtitleEdgeStyle === 'outline'
        ? 'outline'
        : settings.subtitleBackgroundColor !== 'transparent' ? 'box' : 'none';

    function closeLanguages() {
        setLanguageModalVisible(false);
        setSearchQuery('');
    }

    // One entry per section: the phone stacks them under sticky chips, the TV lists the names and shows one.
    // Shaking and vibration need a phone in hand; TV is videos only, so music stays on phones.
    const sections: Section[] = [
        ...(ADDONS_ENABLED ? [
    { key: 'addons', title: 'Addons', body: (
        <>
            <ListGroup>
                <AddonsRow onPress={() => navigation.navigate('Addons')} />
            </ListGroup>
        </>
    ) },
        ] : []),
        ...(ADDONS_ENABLED && IS_TV ? [
    { key: 'discover', title: 'Discover', body: (
        <>
            <ListGroup>
                <ListRow
                    title="Layout"
                    caption="Rows of posters, or one row at a time on a wheel"
                    trailing={<Segmented
                        options={LAYOUTS}
                        value={settings.discoverLayout}
                        onChange={discoverLayout => updateSettings({ discoverLayout, discoverLayoutAsked: true })}
                        style={styles.layoutPill}
                    />}
                />
            </ListGroup>
            <LayoutPreviews value={settings.discoverLayout} />
        </>
    ) },
        ] : []),
    { key: 'playback', title: 'Playback', body: (
        <>
            <ListGroup>
                <ListRow
                    icon="skip-forward"
                    title="Auto-play next"
                    caption="Next video in the folder"
                    toggle={{ value: settings.autoPlayNext, onChange: autoPlayNext => updateSettings({ autoPlayNext }) }}
                />
                <ListRow
                    icon="fast-forward"
                    title="Seek buttons"
                    toggle={{ value: settings.showSeekButtons, onChange: showSeekButtons => updateSettings({ showSeekButtons }) }}
                />
                <SliderRow
                    title="Seek by"
                    valueText={`${settings.seekDuration} s`}
                    minimumValue={5}
                    maximumValue={60}
                    step={5}
                    value={settings.seekDuration}
                    onValueChange={seekDuration => updateSettings({ seekDuration })}
                />
                <ListRow
                    icon="volume-2"
                    title="Volume leveler"
                    caption="Evens out loud action and quiet voices. Best on TV and 2.1 audio systems"
                    toggle={{ value: settings.volumeLevelerDefault, onChange: on => updateSettings({ volumeLevelerDefault: on }) }}
                />
                <ListRow
                    icon="globe"
                    title="Audio language"
                    value={settings.defaultAudioLanguage || 'Auto'}
                    chevron
                    onPress={() => setLanguageModalVisible(true)}
                />
            </ListGroup>
        </>
    ) },
    { key: 'display', title: 'Display', body: (
        <>
            <ListGroup>
                <ChipRow title="Theme">
                    <Segmented
                        options={THEME_MODES}
                        value={settings.darkMode}
                        onChange={mode => updateSettings({ darkMode: mode })}
                    />
                </ChipRow>
                <ListRow
                    icon="zap-off"
                    title="Lighter animations"
                    toggle={{ value: settings.lighterAnimations, onChange: lighterAnimations => updateSettings({ lighterAnimations }) }}
                />
                {/* A TV has no screen brightness to set, nor a phone's picture-in-picture. */}
                {!IS_TV && <ListRow
                    icon="sun"
                    title="Same brightness for all videos"
                    caption="Otherwise each video keeps its own"
                    toggle={{
                        value: settings.brightnessMode === 'global',
                        onChange: (val) => updateSettings({ brightnessMode: val ? 'global' : 'video' }),
                    }}
                />}
                {!IS_TV && <ListRow
                    icon="minimize-2"
                    title="System brightness in picture-in-picture"
                    toggle={{
                        value: settings.pipBrightnessMode === 'system',
                        onChange: (val) => updateSettings({ pipBrightnessMode: val ? 'system' : 'player' }),
                    }}
                />}
            </ListGroup>
        </>
    ) },
    { key: 'home', title: 'Home', body: (
        <>
            <ListGroup>
                <HomeFoldersRow onPress={() => setFoldersVisible(true)} />
            </ListGroup>
        </>
    ) },
        ...(!IS_TV ? [
    { key: 'gestures', title: 'Gestures & haptics', body: (
        <>
            <ListGroup>
                <ListRow
                    icon="smartphone"
                    title="Shake to control"
                    caption="Control playback by shaking device"
                    toggle={{ value: settings.shakeEnabled, onChange: shakeEnabled => updateSettings({ shakeEnabled }) }}
                />
                {settings.shakeEnabled && (
                    <ChipRow title="Shake action">
                        <View style={styles.chips}>
                            {[
                                { key: 'play_pause', label: 'Play/Pause' },
                                { key: 'next', label: 'Next' },
                                { key: 'previous', label: 'Previous' },
                                { key: 'seek_forward', label: `Forward ${settings.seekDuration} s` },
                                { key: 'seek_backward', label: `Backward ${settings.seekDuration} s` },
                            ].map((opt) => (
                                <Chip
                                    style={styles.chipFill}
                                    key={opt.key}
                                    label={opt.label}
                                    selected={settings.shakeAction === opt.key}
                                    onPress={() => updateSettings({ shakeAction: opt.key as ShakeAction })}
                                />
                            ))}
                        </View>
                    </ChipRow>
                )}
                <SliderRow
                    title="Shake strength"
                    caption="How hard to shake before it counts"
                    valueText={`${settings.shakeThreshold.toFixed(1)} g`}
                    minimumValue={0.8}
                    maximumValue={4.0}
                    step={0.1}
                    value={settings.shakeThreshold}
                    onValueChange={shakeThreshold => updateSettings({ shakeThreshold })}
                />
                <ListRow
                    icon="smartphone"
                    title="Test shake"
                    caption="Vibrates when a shake counts"
                    toggle={{ value: shakeTestEnabled, onChange: setShakeTestEnabled }}
                />
                <ListRow
                    icon="rotate-ccw"
                    title={RESET_LABEL}
                    caption="Shake strength"
                    onPress={handleResetShakeIntensity}
                />
            </ListGroup>
            <ListGroup style={styles.gap}>
                <ListRow
                    icon="activity"
                    title="Haptic feedback"
                    badge="Experimental"
                    caption="Rumbles with loud scenes and deep sounds"
                    toggle={{ value: hapticSettings.enabled, onChange: toggleHaptics }}
                />
                {hapticSettings.enabled && (
                    <ChipRow title="Style">
                        <View style={styles.chips}>
                            {HAPTIC_PRESETS.map(p => (
                                <Chip
                                    style={styles.chipFill}
                                    key={p.key}
                                    label={p.label}
                                    selected={hapticPresetAt(hapticSettings.strength).key === p.key}
                                    onPress={() => setHapticStrength(p.strength)}
                                />
                            ))}
                        </View>
                        <Text style={[type.caption, { color: colors.textSecondary }]}>
                            {hapticPresetAt(hapticSettings.strength).caption}
                        </Text>
                    </ChipRow>
                )}
                {hapticSettings.enabled && (
                    <SliderRow
                        title="Strength"
                        valueText={`${Math.round(hapticSettings.strength * 100)}%`}
                        minimumValue={HAPTIC_STRENGTH_MIN}
                        maximumValue={1}
                        step={0.05}
                        value={hapticSettings.strength}
                        onValueChange={setHapticStrength}
                    />
                )}
            </ListGroup>
        </>
    ) },
        ] : []),
    { key: 'subtitles', title: 'Subtitles', body: (
        <>
            <ListGroup>
                <SubtitlePreviewSection fontSizeSV={fontSizeSV} settings={settings} />
                <ChipRow title="Font">
                    <View style={styles.chips}>
                        {[
                            { key: SUBTITLE_FONT_FAMILY, label: 'Atkinson Hyperlegible' },
                            { key: 'sans-serif', label: 'System' },
                        ].map((opt) => (
                            <Chip
                                style={styles.chipFill}
                                key={opt.key}
                                label={opt.label}
                                selected={settings.subtitleFontFamily === opt.key}
                                onPress={() => updateSettings({ subtitleFontFamily: opt.key })}
                            />
                        ))}
                    </View>
                </ChipRow>
                <FontSizeSliderControl fontSizeSV={fontSizeSV} onFinalChange={setSubtitleFontSize} />
                <SliderRow
                    title="Weight"
                    valueText={String(Math.round(settings.subtitleFontWeight))}
                    minimumValue={300}
                    maximumValue={900}
                    step={100}
                    value={settings.subtitleFontWeight}
                    onValueChange={subtitleFontWeight => updateSettings({ subtitleFontWeight })}
                />
                <ChipRow title="Colour">
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.swatchRow}>
                        {SUBTITLE_COLORS.map(color => {
                            const selected = settings.subtitleColor === color.value;
                            return (
                                <Touchable
                                    key={color.value}
                                    onPress={() => updateSettings({ subtitleColor: color.value })}
                                    scaleTo={0.9}
                                    // A colour, not a control: it grows, its ring says which is chosen.
                                    tvFocus="picture"
                                    accessibilityRole="button"
                                    accessibilityLabel={color.name}
                                    accessibilityState={{ selected }}
                                    style={[styles.swatchRing, selected && { borderColor: colors.primary }]}
                                >
                                    <View style={[styles.swatch, { backgroundColor: color.value, borderColor: colors.border }]} />
                                </Touchable>
                            );
                        })}
                    </ScrollView>
                </ChipRow>
                <ChipRow title="Style">
                    <View style={styles.chips}>
                        {SUBTITLE_STYLES.map(opt => (
                            <Chip
                                style={styles.chipFill}
                                key={opt.key}
                                label={opt.label}
                                selected={subtitleStyle === opt.key}
                                onPress={() => selectSubtitleStyle(opt.key)}
                            />
                        ))}
                    </View>
                </ChipRow>
                {settings.subtitleEdgeStyle === 'outline' && (
                    <SliderRow
                        title="Outline width"
                        valueText={settings.subtitleOutlineWidth.toFixed(1)}
                        minimumValue={0.5}
                        maximumValue={6}
                        tvStep={0.5}
                        value={settings.subtitleOutlineWidth}
                        onValueChange={subtitleOutlineWidth => updateSettings({ subtitleOutlineWidth })}
                    />
                )}
                {settings.subtitleBackgroundColor !== 'transparent' && (
                    <SliderRow
                        title="Background opacity"
                        valueText={`${Math.round(settings.subtitleBackgroundOpacity * 100)}%`}
                        minimumValue={0}
                        maximumValue={1}
                        tvStep={0.1}
                        value={settings.subtitleBackgroundOpacity}
                        onValueChange={subtitleBackgroundOpacity => updateSettings({ subtitleBackgroundOpacity })}
                    />
                )}
                <ListRow
                    icon="rotate-ccw"
                    title={RESET_LABEL}
                    caption="Subtitle appearance"
                    onPress={resetSubtitleSettings}
                />
            </ListGroup>
        </>
    ) },
        ...(!IS_TV ? [
    { key: 'music', title: 'Music', body: (
        <>
            <ListGroup>
                <ListRow
                    icon="music"
                    title="Online lyrics"
                    caption="Fetch lyrics from LRCLIB when not found locally"
                    toggle={{ value: settings.onlineLyricsEnabled, onChange: onlineLyricsEnabled => updateSettings({ onlineLyricsEnabled }) }}
                />
            </ListGroup>
        </>
    ) },
        ] : []),
    { key: 'storage', title: 'Storage', body: (
        <>
            <ListGroup>
                <ListRow icon="trash-2" title="Clear subtitle cache" destructive onPress={handleClearCache} />
                {telegramBytes !== null && (
                    <ListRow icon="trash-2" title="Clear Telegram cache" value={formatFileSize(telegramBytes)} destructive onPress={handleClearTelegram} />
                )}
                {telegramSaves.length > 0 && (
                    <ListRow icon="trash-2" title="Delete downloaded films" value={formatFileSize(savedBytes)} destructive onPress={handleDeleteSaves} />
                )}
                <ListRow icon="trash-2" title="Clear watch history" destructive onPress={handleClearHistory} />
            </ListGroup>
        </>
    ) },
    { key: 'about', title: 'About', body: (
        <>
            <ListGroup>
                {/* In debug builds, seven taps open the Haptics Lab, a dev screen. */}
                <ListRow
                    icon="info"
                    title="Version"
                    // The JS version alone can't tell an OTA from a new APK; the native level can.
                    value={`${pkg.version} (${NATIVE_API_LEVEL})${ACTIVE_RELEASE_HASH ? ` · OTA ${ACTIVE_RELEASE_HASH.slice(0, 7)}` : ''}${LOW_MEMORY ? ' · low-memory mode' : ''}`}
                    onPress={__DEV__ && !IS_TV ? () => { if (++versionTaps.current % 7 === 0) navigation.navigate('HapticsLab'); } : undefined}
                />
                <ListRow
                    icon="send"
                    title="Offer to send crash reports"
                    caption="After a crash, ask to email the error details. Nothing is sent unless you press Send"
                    toggle={{ value: settings.crashReportsEnabled, onChange: setCrashReportsEnabled }}
                />
                <ListRow
                    icon="shield"
                    title="Privacy policy"
                    chevron
                    onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => showSnackbar({ text: PRIVACY_POLICY_URL }))}
                />
                <ListRow
                    icon="file-text"
                    title="Open source licences"
                    chevron
                    onPress={() => setLicencesVisible(true)}
                />
            </ListGroup>
        </>
    ) },
    ];

    // --- Layout state: phone = sticky chips over one scroll, TV = section list + one section ---
    const [active, setActive] = React.useState(sections[0].key);
    const current = sections.find(s => s.key === active) ?? sections[0];

    // Phone
    const lessMotion = useLessMotion();
    const scrollRef = useRef<ScrollViewInstance>(null);
    const chipsRef = useRef<ScrollViewInstance>(null);
    const sectionY = useRef<Record<string, number>>({});
    const chipX = useRef<Record<string, number>>({});
    const keys = useRef(sections.map(s => s.key)).current;
    // UI-thread copies for the scroll handler: section tops (in `keys` order), the chip bar's bottom edge,
    // the lit section, and whether a tap owns the highlight until the finger drags again (the last
    // sections can't reach the top).
    const tops = useSharedValue<number[]>([]);
    const barBottom = useSharedValue(1e9);
    const litKey = useSharedValue(keys[0]);
    const pinned = useSharedValue(false);
    // `railed`: 0 = chips at the top, 1 = icon column. Only the crossing re-renders (the list shifts right once).
    const railed = useSharedValue(0);
    const [railOn, setRailOn] = React.useState(false);

    const jumpTo = useCallback((key: string) => {
        pinned.value = true;
        litKey.value = key;
        setActive(key);
        scrollRef.current?.scrollTo({ y: sectionY.current[key] ?? 0, animated: false });
    }, [pinned, litKey]);
    const onScroll = useAnimatedScrollHandler({
        onBeginDrag: () => { pinned.value = false; },
        onScroll: e => {
            const y = e.contentOffset.y;
            const on = y >= barBottom.value;
            if (on !== (railed.value === 1)) {
                railed.value = lessMotion ? (on ? 1 : 0) : withTiming(on ? 1 : 0, { duration: 180 });
                runOnJS(setRailOn)(on);
            }
            if (pinned.value) { return; }
            let k = 0;
            for (let i = 0; i < tops.value.length; i++) { if (tops.value[i] <= y + 1) { k = i; } }
            if (keys[k] !== litKey.value) {
                litKey.value = keys[k];
                runOnJS(setActive)(keys[k]);
            }
        },
    }, [lessMotion]);
    const railStyle = useAnimatedStyle(() => ({
        opacity: railed.value,
        transform: [{ translateX: (railed.value - 1) * RAIL_W }],
    }));
    React.useEffect(() => {
        if (!IS_TV) { chipsRef.current?.scrollTo({ x: Math.max(0, (chipX.current[active] ?? 0) - metrics.gutter * 2), animated: true }); }
    }, [active]);

    // TV: while focus is in the right pane, only the chosen list row can take Left, so Left lands on
    // it (not on whichever row is level, which would switch section).
    const listTags = useRef(new Set<number>());
    const [inList, setInList] = React.useState(true);
    const noteListTag = useCallback((tag: number) => { listTags.current.add(tag); }, []);
    React.useEffect(() => {
        if (!IS_TV) { return; }
        const sub = DeviceEventEmitter.addListener('onTvFocus', (id: number) => {
            if (id >= 0) { setInList(listTags.current.has(id)); }
        });
        return () => sub.remove();
    }, []);

    const shake = shakeTestEnabled && (
        <ShakeDetector
            onShake={noop}
            onThresholdHit={handleShakeTestHit}
            mode="tuning"
            shakeThreshold={settings.shakeThreshold}
        />
    );

    return (
        <View style={[styles.flex, { backgroundColor: colors.background }]}>
            {shake}
            {IS_TV ? (
                <View style={[styles.tvRow, { paddingTop: insets.top + metrics.space.lg + metrics.overscanY }]}>
                    <View style={styles.tvList}>
                        <Text style={[type.title, styles.tvTitle, { color: colors.text }]} accessibilityRole="header">Settings</Text>
                        {sections.map((s, i) => (
                            <SectionRow
                                key={s.key}
                                id={s.key}
                                title={s.title}
                                chosen={s.key === current.key}
                                focusable={inList || s.key === current.key}
                                preferFocus={i === 0}
                                onChoose={setActive}
                                onTag={noteListTag}
                            />
                        ))}
                    </View>
                    <ScrollView key={current.key} style={styles.flex} contentContainerStyle={[styles.content, styles.contentTv, styles.tvBody]} keyboardShouldPersistTaps="handled">
                        <SectionLabel title={current.title} />
                        {current.body}
                    </ScrollView>
                </View>
            ) : (
                <View style={[styles.flex, { paddingTop: insets.top }]}>
                    <Animated.ScrollView
                        ref={scrollRef}
                        contentContainerStyle={[styles.content, styles.contentPhone]}
                        keyboardShouldPersistTaps="handled"
                        onScroll={onScroll}
                        scrollEventThrottle={16}
                    >
                        <Text style={[type.title, { color: colors.text }]} accessibilityRole="header">Settings</Text>
                        <View
                            style={[styles.chipBar, { borderBottomColor: colors.border }]}
                            onLayout={e => { barBottom.value = e.nativeEvent.layout.y + e.nativeEvent.layout.height; }}
                        >
                            <ScrollView ref={chipsRef} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipBarRow} keyboardShouldPersistTaps="handled">
                                {sections.map(s => (
                                    <View key={s.key} onLayout={e => { chipX.current[s.key] = e.nativeEvent.layout.x; }}>
                                        <Chip label={s.title} selected={s.key === active} onPress={() => jumpTo(s.key)} />
                                    </View>
                                ))}
                            </ScrollView>
                        </View>
                        {sections.map((s, i) => (
                            <View
                                key={s.key}
                                style={railOn && styles.railed}
                                onLayout={e => {
                                    sectionY.current[s.key] = e.nativeEvent.layout.y;
                                    tops.value = keys.map(k => sectionY.current[k] ?? Infinity);
                                }}
                            >
                                <SectionLabel title={s.title} style={i === 0 && styles.firstLabel} />
                                {s.body}
                            </View>
                        ))}
                    </Animated.ScrollView>
                    <Animated.View
                        style={[styles.rail, { backgroundColor: colors.background, borderRightColor: colors.border, top: insets.top }, railStyle]}
                        pointerEvents={railOn ? 'box-none' : 'none'}
                        importantForAccessibility={railOn ? 'auto' : 'no-hide-descendants'}
                    >
                        {sections.map(s => <RailButton key={s.key} id={s.key} title={s.title} lit={s.key === active} onJump={jumpTo} />)}
                    </Animated.View>
                </View>
            )}

            <Sheet visible={languageModalVisible} onClose={closeLanguages} title="Audio language" maxHeight={0.8}>
                <View style={[styles.search, { backgroundColor: focusColors(colors, searchFocused).fill ?? colors.fill }]}>
                    <Feather name="search" size={16} color={focusColors(colors, searchFocused).textSecondary} />
                    <TextInput
                        onFocus={IS_TV ? () => setSearchFocused(true) : undefined}
                        onBlur={IS_TV ? () => setSearchFocused(false) : undefined}
                        style={[type.row, styles.searchInput, { color: focusColors(colors, searchFocused).text }]}
                        placeholder="Search languages"
                        placeholderTextColor={searchFocused ? colors.onPrimaryMuted : colors.textTertiary}
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                        accessibilityLabel="Search languages"
                    />
                    {searchQuery.length > 0 && (
                        <IconButton
                            icon="x-circle"
                            iconSize={16}
                            color={colors.textSecondary}
                            onPress={() => setSearchQuery('')}
                            accessibilityLabel="Clear search"
                        />
                    )}
                </View>

                <FlatList
                    style={{ height: windowHeight * 0.5 }}
                    data={filteredLanguages}
                    keyExtractor={(item) => item.code}
                    keyboardShouldPersistTaps="handled"
                    ItemSeparatorComponent={Gap}
                    renderItem={({ item, index }) => {
                        const isSelected = item.code === 'auto'
                            ? settings.defaultAudioLanguage === null
                            : settings.defaultAudioLanguage === item.name;
                        return (
                            <View style={[groupItemStyle(index, filteredLanguages.length), { backgroundColor: colors.fill }]}>
                                <ListRow
                                    title={item.name}
                                    caption={item.code !== 'auto' ? item.nativeName : undefined}
                                    selected={isSelected}
                                    onPress={() => {
                                        updateSettings({ defaultAudioLanguage: item.code === 'auto' ? null : item.name });
                                        closeLanguages();
                                    }}
                                />
                            </View>
                        );
                    }}
                />
            </Sheet>

            <Sheet visible={foldersVisible} onClose={() => setFoldersVisible(false)} title="Folders on Home" maxHeight={0.8}>
                <HomeFolders maxHeight={windowHeight * 0.65} />
            </Sheet>

            <LicencesSheet visible={licencesVisible} onClose={() => setLicencesVisible(false)} />
        </View>
    );
}

const Gap = () => <View style={styles.languageGap} />;

/** Settings › Addons, with how many are installed (adult ones count only while allowed). */
function AddonsRow({ onPress }: { onPress: () => void }) {
    const count = useAddonStore(s => shownAddons(s).length);
    return <ListRow icon="package" title="Addons" value={count ? String(count) : undefined} chevron onPress={onPress} />;
}

/**
 * "Folders on Home", with how many show. Its own component: the library loading in (cached, Home
 * already read it) re-renders this row, not all of Settings.
 */
function HomeFoldersRow({ onPress }: { onPress: () => void }) {
    const { albums } = useAlbums();
    const [hidden] = useHiddenFolders();
    // Only folders still there count: a hidden one that is gone (card out) is not "hidden" now.
    const shown = albums.filter(a => !hidden.has(a.id)).length;
    return (
        <ListRow
            icon="folder"
            title="Folders on Home"
            value={albums.length === 0 ? undefined : shown === albums.length ? 'All' : `${shown} of ${albums.length}`}
            chevron
            onPress={onPress}
        />
    );
}

/**
 * Every local folder, ticked when Home shows it: the grouped, ticked list of the player's track
 * pickers. Hidden ones still turn up in Search and Recents.
 */
function HomeFolders({ maxHeight }: { maxHeight: number }) {
    const { colors } = useTheme();
    const { albums, loading } = useAlbums();
    const [hidden, setHidden] = useHiddenFolders();
    const sorted = React.useMemo(() => [...albums].sort((a, b) => a.title.localeCompare(b.title)), [albums]);
    if (sorted.length === 0) {
        return (
            <Text style={[type.body, styles.foldersEmpty, { color: colors.textSecondary }]}>
                {loading ? 'Loading folders…' : 'No local folders found'}
            </Text>
        );
    }
    // To keep only a few: Hide all, then tick those.
    const allShown = sorted.every(a => !hidden.has(a.id));
    // ponytail: not virtualised; phones have tens of video folders. FlatList if hundreds show up.
    return (
        <ScrollView style={{ maxHeight }} contentContainerStyle={styles.sheetList} showsVerticalScrollIndicator={false}>
            <Text style={[type.caption, styles.sheetHint, { color: colors.textSecondary }]}>
                Ticked folders show on Home. Search and Recents still find every video.
            </Text>
            <ListGroup inset>
                <ListRow
                    icon={allShown ? 'eye-off' : 'eye'}
                    title={allShown ? 'Hide all' : 'Show all'}
                    preferFocus
                    onPress={() => setHidden(sorted.map(a => a.id), allShown)}
                />
            </ListGroup>
            <ListGroup inset style={styles.sheetGroup}>
                {sorted.map(item => {
                    const shown = !hidden.has(item.id);
                    return (
                        <ListRow
                            key={item.id}
                            title={item.title}
                            caption={`${item.count} video${item.count !== 1 ? 's' : ''}`}
                            selected={shown}
                            // Ticks are not a single choice: focus starts on Show/Hide all.
                            preferFocus={false}
                            onPress={() => setHidden([item.id], shown)}
                        />
                    );
                })}
            </ListGroup>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    content: { paddingHorizontal: metrics.gutter, paddingBottom: metrics.space.xxl + metrics.overscanY },
    // TV overscan: keep rows clear of the screen edges.
    contentTv: { paddingHorizontal: 48 },
    gap: { marginTop: metrics.space.sm },
    regular: { fontWeight: '400' },
    tnum: { fontVariant: ['tabular-nums'] },
    layoutPill: { width: 180 },
    block: {
        paddingHorizontal: metrics.space.lg,
        paddingVertical: metrics.space.md,
        gap: metrics.space.sm,
    },
    blockHeader: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.md },
    slider: { width: '100%', height: metrics.touch },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: metrics.space.sm },
    // Chips stretch to fill each line, so a row of them spans the card like the theme switch.
    chipFill: { flexGrow: 1 },
    contentPhone: { paddingTop: metrics.space.lg },
    // Under the title: edge to edge (cancels the content's gutter), so chips scroll off the screen edge.
    // Board settings-phone-top: 12 under the title, 8 round the chips, a hairline under the bar; the
    // first heading then starts 12 under it, so the chips have 20 above and 20 below.
    chipBar: {
        marginHorizontal: -metrics.gutter, marginTop: metrics.space.md, paddingVertical: metrics.space.sm,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    // Icon column (board settings-phone-rail): 56 wide, 44 round buttons, 6 round them; the list then starts 8 right of it.
    rail: { position: 'absolute', left: 0, bottom: 0, width: RAIL_W, padding: 6, gap: 6, justifyContent: 'center', borderRightWidth: StyleSheet.hairlineWidth },
    railBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    railed: { paddingLeft: RAIL_W + 8 - metrics.gutter },
    firstLabel: { paddingTop: metrics.space.md },
    chipBarRow: { paddingHorizontal: metrics.gutter, gap: metrics.space.sm },
    tvRow: { flex: 1, flexDirection: 'row', paddingLeft: 48 },
    tvList: { width: 260, gap: metrics.space.xs },
    tvTitle: { marginBottom: metrics.space.md },
    tvBody: { paddingLeft: 32, paddingTop: 0 },
    tvSection: { height: 48, paddingHorizontal: 18, borderRadius: metrics.radius.md, justifyContent: 'center' },
    bold: { fontWeight: '700' },
    swatchRow: { gap: metrics.space.xs },
    swatchRing: {
        width: metrics.touch,
        height: metrics.touch,
        borderRadius: metrics.touch / 2,
        borderWidth: 2,
        borderColor: 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
    },
    swatch: {
        width: 32,
        height: 32,
        borderRadius: 16,
        borderWidth: StyleSheet.hairlineWidth,
    },
    previewFrame: { borderRadius: metrics.radius.md, overflow: 'hidden', alignItems: 'center' },
    previewLayer: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
    previewText: { textAlign: 'center', includeFontPadding: false },
    search: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: metrics.space.sm,
        height: 44,
        borderRadius: 22,
        paddingLeft: 14,
        paddingRight: 4,
        marginBottom: metrics.space.sm,
    },
    searchInput: { flex: 1, paddingVertical: 0, fontWeight: '400' },
    // TV: the focus ring the shared buttons draw.
    languageGap: { height: 2 },
    foldersEmpty: { textAlign: 'center', paddingVertical: metrics.space.xxl },
    sheetList: { paddingTop: metrics.space.xs, paddingBottom: metrics.space.sm },
    sheetHint: { paddingHorizontal: metrics.space.lg, paddingBottom: metrics.space.md },
    sheetGroup: { marginTop: metrics.space.md },
});

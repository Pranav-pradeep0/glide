import React, { useEffect, useRef, useCallback } from 'react';
import { LOW_MEMORY } from '@/native/GlideNative';
import { BaseNavigationContainer, DefaultTheme, NavigationContainerRef, useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator, BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useAppStore } from '../store/appStore';
import { useTheme } from '../hooks/useTheme';
import { Feather } from '@react-native-vector-icons/feather';
import { DeepLinkService } from '../services/DeepLinkService';
import { StyleSheet, Text, View, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, { Easing, interpolate, interpolateColor, ReducedMotionConfig, ReduceMotion, SharedValue, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { Button, DialogHost, Touchable, SnackbarHost, useSnackbarClearance } from '@/components/ui';
import { ErrorBoundary } from '../../ErrorBoundary';
import { SystemBars } from 'react-native-edge-to-edge';
import { metrics, type } from '@/theme/theme';
import { darkColors } from '@/theme/colors';
import { IS_TV } from '@/utils/tv';
import { tvEnterPage, useTvFocusGroup } from '@/hooks/video-player/useTvRemote';
import { useAskedLessMotion, useLessMotion } from '@/hooks/useLessMotion';
import { useActivityBackButton } from './useActivityBackButton';
import { screenChanged } from '@/utils/trace';

// The four tabs are what the first frame needs, so they are imported.
//
// Everything else is reached by a navigation, and `getComponent` is how a native-stack
// screen stays unevaluated until then. Imported, the player, Now Playing and their whole
// dependency trees -- the player hooks, the subtitle parser, the haptic engine -- are all
// parsed and run before the library list can paint.
import RecentsScreen from '@/screens/RecentsScreen';
import SettingsScreen from '@/screens/SettingsScreen';
import FoldersScreen from '@/screens/FoldersScreen';
import MusicScreen from '@/screens/MusicScreen';
import AlbumVideosScreen from '@/screens/AlbumVideosScreen';
import { MiniPlayer, playerExpansion } from '@/components/MiniPlayer';
import { AudioTrack, MainTabParamList, RootStackParamList } from '@/types';
import { useAudioStore } from '@/store/audioStore';
import { AudioMediaService } from '@/services/AudioMediaService';
import { PermissionService } from '@/services/PermissionService';
import { TELEGRAM_AVAILABLE } from '@/services/TelegramService';
import { ADDONS_ENABLED } from '@/utils/constants';
import { onSharedAddonLink } from '@/native/GlideNative';
import { linkHandoff } from '@/services/addons/handoff';
import { onSyncLink } from '@/services/sync/SyncService';
import { discoverShown } from '@/services/addons/discover';
import { useAddonStore } from '@/store/addonStore';

// Low memory: screens switch without sliding (docs/tv-low-memory.md §5).
const SLIDE = LOW_MEMORY ? 'none' : 'slide_from_right';

/**
 * The player gets its own error boundary.
 *
 * There is one boundary at the root of the app, and a render crash inside the player used
 * to hit that one: the fallback replaced the whole navigator, and its Try Again remounted
 * straight back into the same crash. Here the navigator survives, and the way out is back
 * to the library.
 */
function PlayerCrashFallback({ error }: { error: Error }) {
    const { colors } = useTheme();
    const navigation = useNavigation();
    return (
        <View style={[styles.playerCrash, { backgroundColor: colors.background }]}>
            <Text style={[type.heading, { color: colors.text }]}>This video could not be played</Text>
            <Text style={[type.caption, styles.playerCrashDetail, { color: colors.textSecondary }]}>
                {error.message}
            </Text>
            <Button label="Back to library" variant="primary" onPress={() => navigation.goBack()} />
        </View>
    );
}

const playerLayout = ({ children }: { children: React.ReactNode }) => (
    <ErrorBoundary fallback={PlayerCrashFallback}>{children}</ErrorBoundary>
);

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

// 12 dp above the indicator and below the label (owner, 2026-12-09: 6 and 6 read cramped), then the system inset.
const TAB_HEIGHT = 76;

// React Navigation calls `tabBar` as a plain function, so TabBar must be rendered as an element to use hooks.
const renderTabBar = (props: BottomTabBarProps) => (IS_TV ? <SideRail {...props} /> : <TabBar {...props} />);

const RAIL = { collapsed: 80, expanded: 260, item: 50, pad: 15 };
/** The mark: a line under the current page's icon while the rail is closed, the white highlight while it is open. */
const MARK = { w: RAIL.expanded - 2 * RAIL.pad, line: 16, lineH: 3, lineTop: 43 };
const RAIL_MOVE = { duration: 240, easing: Easing.bezier(0.2, 0, 0, 1) };
/** The rail's strip: the Settings cards' grey (owner's pick after #1C1C1F and #161618 felt too strong). */
const RAIL_GREY = darkColors.surface;

/**
 * TV: the side rail (§12.8, board pages 1 and 3). Slim icons on a dark fade over the page, a
 * short line under the current page's. When D-pad focus enters it (Left from the page), it
 * opens over the page to 260 dp with labels and the page dims; the line grows into the white
 * highlight, which slides from item to item, and shrinks back under the current page's icon as
 * the rail closes (board "Glide TV polish", section 5). Transforms and opacity only. Search first, then the tabs, Settings at the bottom. Selecting a tab
 * opens it and focus goes into the page; Right goes back to the page; Back from the page opens the rail. No mini player: TV is videos only.
 */
function SideRail({ state, descriptors, navigation }: BottomTabBarProps) {
    const { width } = useWindowDimensions();
    // Search finds addon titles and this TV's videos once addons offer rows; else this TV's videos.
    const addonSearch = useAddonStore(s => ADDONS_ENABLED && discoverShown(s));
    // Moving between items blurs one before focusing the next; counting keeps the drawer open across it.
    const focusCount = useRef(0);
    const expanded = useSharedValue(0);
    // Focus in and out of the rail is decided natively (a focus group), before it moves: Left from
    // the page lands on the current tab's item, Up / Down stay on the rail, Right goes back.
    const activeRef = useRef<HostInstance>(null);
    const railRef = useRef<HostInstance>(null);
    useTvFocusGroup(railRef, activeRef, { enterFrom: ['left'], trap: ['up', 'down', 'left'], rail: true }, state.index);
    const less = useAskedLessMotion();
    // Where each item is, and where the mark is.
    const tops = useRef<Record<string, number>>({});
    const markTop = useSharedValue(0);
    const itemTops = useSharedValue<Record<string, number>>({});
    const currentKey = state.routes[state.index].key;
    const place = (key: string, y: number) => {
        tops.current = { ...tops.current, [key]: y };
        itemTops.value = tops.current;
        if (key === currentKey && focusCount.current === 0) { markTop.value = y; }
    };
    const moveMark = (key: string) => {
        const y = tops.current[key];
        if (y !== undefined) { markTop.value = less ? y : withTiming(y, RAIL_MOVE); }
    };
    const setOpen = (open: 0 | 1) => { expanded.value = less ? open : withTiming(open, RAIL_MOVE); };
    // A tab chosen: the rail closes at once, while its item keeps the remote until the page has drawn (up to
    // a few seconds). Should the page never take it, the rail opens again, so the focus is never out of sight.
    const reopen = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => clearTimeout(reopen.current), []);
    const closeOnto = (key: string) => {
        setOpen(0);
        moveMark(key);
        clearTimeout(reopen.current);
        reopen.current = setTimeout(() => { if (focusCount.current > 0) { setOpen(1); } }, 4500);
    };
    const focusItem = (key: string) => {
        clearTimeout(reopen.current);
        focusCount.current += 1;
        setOpen(1);
        moveMark(key);
    };
    const blurItem = () => {
        focusCount.current = Math.max(0, focusCount.current - 1);
        if (focusCount.current > 0) { return; }
        setOpen(0);
        moveMark(currentKey);
    };
    // The page can change with the rail closed (a link, Back).
    useEffect(() => {
        if (focusCount.current === 0 && tops.current[currentKey] !== undefined) { markTop.value = tops.current[currentKey]; }
    }, [currentKey, markTop]);
    // One step, not a slide: a changing width would lay the rail out on every frame. The grey behind it fades.
    const panelStyle = useAnimatedStyle(() => ({ width: expanded.value > 0 ? RAIL.expanded : RAIL.collapsed }));
    const lineStyle = useAnimatedStyle(() => ({
        opacity: expanded.value < 0.05 ? 1 : 0,
        transform: [{ translateY: markTop.value + MARK.lineTop }],
    }));
    const markStyle = useAnimatedStyle(() => ({
        opacity: expanded.value < 0.05 ? 0 : 1,
        transform: [
            { translateX: (1 - expanded.value) * (RAIL.collapsed / 2 - RAIL.pad - MARK.w / 2) },
            { translateY: markTop.value + (1 - expanded.value) * (MARK.lineTop + MARK.lineH / 2 - RAIL.item / 2) },
            { scaleX: interpolate(expanded.value, [0, 1], [MARK.line / MARK.w, 1]) },
            { scaleY: interpolate(expanded.value, [0, 1], [MARK.lineH / RAIL.item, 1]) },
        ],
    }));
    const openStyle = useAnimatedStyle(() => ({ opacity: expanded.value }));
    const settings = state.routes.findIndex(r => r.name === 'Settings');
    const tab = (route: (typeof state.routes)[number], index: number) => {
        const { options } = descriptors[route.key];
        const current = state.index === index;
        const onPress = () => {
            closeOnto(route.key);
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!current && !event.defaultPrevented) { navigation.navigate(route.name, route.params); }
            tvEnterPage(railRef, current);
        };
        return (
            <View
                key={route.key} ref={current ? activeRef : undefined} collapsable={false}
                onLayout={index === settings ? undefined : e => place(route.key, e.nativeEvent.layout.y)}
            >
                <RailItem
                    label={options.title ?? route.name}
                    icon={options.tabBarIcon}
                    current={current}
                    expanded={expanded}
                    markTop={markTop}
                    tops={itemTops}
                    id={route.key}
                    onPress={onPress}
                    onFocus={() => focusItem(route.key)}
                    onBlur={blurItem}
                />
            </View>
        );
    };
    return (
        <View ref={railRef} collapsable={false} style={styles.rail}>
            {/* Its own grey strip, so it stands apart on plain black pages too; open, a 260 dp grey panel over the dimmed page. */}
            <Animated.View pointerEvents="none" style={[styles.railScrim, { width }, openStyle]} />
            <View pointerEvents="none" style={[styles.railStrip, { width: RAIL.collapsed }]} />
            <Animated.View pointerEvents="none" style={[styles.railStrip, styles.railStripOpen, openStyle]} />
            <Animated.View style={[styles.railPanel, panelStyle]}>
                <Animated.View pointerEvents="none" style={[styles.railLine, lineStyle]} />
                <Animated.View pointerEvents="none" style={[styles.railMark, markStyle]} />
                <View collapsable={false} onLayout={e => place(RAIL_SEARCH, e.nativeEvent.layout.y)}>
                    <RailItem
                    label="Search"
                    icon={railSearchIcon}
                    current={false}
                    expanded={expanded}
                    markTop={markTop}
                    tops={itemTops}
                    id={RAIL_SEARCH}
                    onPress={() => navigation.getParent()?.navigate(addonSearch ? 'DiscoverSearch' : 'Search')}
                    onFocus={() => focusItem(RAIL_SEARCH)}
                    onBlur={blurItem}
                />
                </View>
                <View style={styles.railRule} />
                {state.routes.map((route, index) => index !== settings && tab(route, index))}
                {settings >= 0 && <View
                    style={styles.railEnd}
                    onLayout={e => place(state.routes[settings].key, e.nativeEvent.layout.y + e.nativeEvent.layout.height - RAIL.item)}
                >{tab(state.routes[settings], settings)}</View>}
            </Animated.View>
        </View>
    );
}

const RAIL_SEARCH = 'rail-search';
const railSearchIcon = ({ color }: { color: string }) => <Feather name="search" size={22} color={color} />;

/** Two layers, grey and black: the black one shows where the white mark is, so the words never turn before it arrives. */
function RailItem({ label, icon, current, expanded, markTop, tops, id, onPress, onFocus, onBlur }: {
    label: string;
    icon: BottomTabBarProps['descriptors'][string]['options']['tabBarIcon'];
    current: boolean;
    expanded: SharedValue<number>;
    markTop: SharedValue<number>;
    tops: SharedValue<Record<string, number>>;
    id: string;
    onPress: () => void;
    onFocus: () => void;
    onBlur: () => void;
}) {
    // Dark whatever the theme: the rail always sits on a black fade.
    const colors = darkColors;
    const color = current ? colors.text : colors.textSecondary;
    const covered = useDerivedValue(() => expanded.value * Math.max(0, 1 - Math.abs(markTop.value - (tops.value[id] ?? -RAIL.item)) / RAIL.item));
    const openStyle = useAnimatedStyle(() => ({ opacity: expanded.value }));
    const offStyle = useAnimatedStyle(() => ({ opacity: 1 - covered.value }));
    const onStyle = useAnimatedStyle(() => ({ opacity: covered.value }));
    return (
        <Touchable
            onPress={onPress}
            onFocus={onFocus}
            onBlur={onBlur}
            scaleTo={1}
            // The rail draws its own focused look: the white mark slides under the item.
            tvFocus="none"
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: current }}
            style={styles.railItem}
        >
            <Animated.View style={[styles.railFace, offStyle]}>
                {icon?.({ focused: current, color, size: 22 })}
                <Animated.Text numberOfLines={1} style={[styles.railLabel, { color }, openStyle]}>{label}</Animated.Text>
            </Animated.View>
            <Animated.View style={[styles.railFace, onStyle]}>
                {icon?.({ focused: current, color: colors.onPrimary, size: 22 })}
                <Text numberOfLines={1} style={[styles.railLabel, { color: colors.onPrimary }]}>{label}</Text>
            </Animated.View>
        </Touchable>
    );
}

function TabBar({ state, descriptors, navigation, insets }: BottomTabBarProps) {
    const { colors } = useTheme();
    const tabBarHeight = TAB_HEIGHT + insets.bottom;
    const onBarLayout = useSnackbarClearance();
    // Set on the tap itself, so the indicator moves on the UI thread while JS is still busy
    // rendering the tab it opens; navigation then confirms it.
    const selected = useSharedValue(state.index);
    useEffect(() => { selected.value = state.index; }, [state.index, selected]);
    // Slides down out of the way as Now Playing opens and back up as it collapses, its top edge
    // tracking the player's bottom edge, so the player never covers the tabs.
    const slideStyle = useAnimatedStyle(() => ({
        transform: [{ translateY: playerExpansion.value * tabBarHeight }],
    }));
    return (
        // The page colour, not the tab bar's: the mini player is a card floating over the page.
        <View style={{ backgroundColor: colors.background }} onLayout={onBarLayout}>
            <MiniPlayer />
            <Animated.View
                style={[
                    styles.tabBar,
                    {
                        backgroundColor: colors.surface,
                        borderTopColor: colors.border,
                        paddingBottom: insets.bottom,
                        height: tabBarHeight,
                    },
                    slideStyle,
                ]}
            >
                {state.routes.map((route, index) => {
                    const { options } = descriptors[route.key];
                    const focused = state.index === index;
                    const onPress = () => {
                        const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                        if (!focused && !event.defaultPrevented) {
                            selected.value = index;
                            navigation.navigate(route.name, route.params);
                        }
                    };
                    return (
                        <TabItem
                            key={route.key}
                            label={options.title ?? route.name}
                            icon={options.tabBarIcon}
                            focused={focused}
                            index={index}
                            selected={selected}
                            onPress={onPress}
                        />
                    );
                })}
            </Animated.View>
        </View>
    );
}

const PILL = { width: 56, height: 32 };

interface TabItemProps {
    label: string;
    icon: BottomTabBarProps['descriptors'][string]['options']['tabBarIcon'];
    focused: boolean;
    index: number;
    selected: SharedValue<number>;
    onPress: () => void;
}

// M3: the indicator grows with emphasized-decelerate easing; the old one just fades.
const GROW = { duration: 200, easing: Easing.bezier(0.05, 0.7, 0.1, 1) };
const SHRINK = { duration: 100 };

/**
 * M3 navigation bar item: the active indicator grows out from the icon's centre and the
 * label colour follows it; the icon swaps to its selected colouring at once.
 */
function TabItem({ label, icon, focused, index, selected, onPress }: TabItemProps) {
    const { colors } = useTheme();
    const active = useIndicator(selected, index, focused);
    const labelStyle = useAnimatedStyle(() => ({
        color: interpolateColor(active.value, [0, 1], [colors.textSecondary, colors.text]),
    }));

    return (
        <Touchable
            onPress={onPress}
            scaleTo={1}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: focused }}
            style={styles.tab}
        >
            <NavPill icon={icon} index={index} selected={selected} active={active} />
            <Animated.Text style={[type.caption, styles.label, focused && { fontWeight: '600' }, labelStyle]}>{label}</Animated.Text>
        </Touchable>
    );
}

/** 0..1, how far this item's active indicator has grown. */
function useIndicator(selected: SharedValue<number>, index: number, focused: boolean) {
    const active = useSharedValue(focused ? 1 : 0);
    useAnimatedReaction(
        () => selected.value === index,
        (on, was) => {
            if (on !== was) { active.value = withTiming(on ? 1 : 0, on ? GROW : SHRINK); }
        },
    );
    return active;
}

function NavPill({ icon, index, selected, active }: Pick<TabItemProps, 'icon' | 'index' | 'selected'> & { active: SharedValue<number> }) {
    const { colors } = useTheme();
    // Width, not scaleX, so the ends stay round as it grows.
    const pillStyle = useAnimatedStyle(() => {
        const width = PILL.width * active.value;
        return { width, left: (PILL.width - width) / 2, opacity: Math.min(1, active.value * 3) };
    });
    return (
        <View style={styles.pill}>
            {/* Always mounted with its colour: Fabric drops borderRadius when a background is added to an existing view. */}
            <Animated.View style={[styles.pillFill, { backgroundColor: colors.primaryContainer }, pillStyle]} />
            {/* The glyph takes a plain colour, so both colourings are mounted and one shows. */}
            <TabIcon selected={selected} index={index} showWhenSelected={false}>
                {icon?.({ focused: false, color: colors.textSecondary, size: 24 })}
            </TabIcon>
            <TabIcon selected={selected} index={index} showWhenSelected>
                {icon?.({ focused: true, color: colors.primary, size: 24 })}
            </TabIcon>
        </View>
    );
}

function TabIcon({ selected, index, showWhenSelected, children }: {
    selected: SharedValue<number>; index: number; showWhenSelected: boolean; children: React.ReactNode;
}) {
    const style = useAnimatedStyle(() => ({ opacity: (selected.value === index) === showWhenSelected ? 1 : 0 }));
    return <Animated.View style={[styles.tabIcon, style]}>{children}</Animated.View>;
}

const discoverIcon = ({ color }: { color: string }) => <Feather name="compass" size={22} color={color} />;

function MainTabs() {
    const lessMotion = useLessMotion();
    // From the first run (with no addons it shows how to add one), unless switched off in Settings › Addons.
    const discover = useAddonStore(s => ADDONS_ENABLED && s.showDiscover);
    return (
        <Tab.Navigator
            tabBar={renderTabBar}
            // Fade, M3's fade-through for top-level destinations; the bar and mini player sit outside the scenes.
            // TV: the rail sits left of the page; Back from another tab returns to Home (the
            // default 'firstRoute'), and from Home leaves the app.
            screenOptions={{ headerShown: false, lazy: true, freezeOnBlur: true, animation: lessMotion ? 'none' : 'fade', tabBarPosition: IS_TV ? 'left' : 'bottom' }}
        >
            <Tab.Screen
                name="Folders"
                component={FoldersScreen}
                options={{
                    // The route stays "Folders"; only what the user sees changed (music, then every source on Home).
                    title: 'Home',
                    tabBarIcon: ({ color }) => <Feather name="home" size={22} color={color} />,
                }}
            />
            <Tab.Screen
                name="Recents"
                component={RecentsScreen}
                options={{
                    title: 'Recents',
                    tabBarIcon: ({ color }) => <Feather name="clock" size={22} color={color} />,
                }}
            />
            {discover && (
                <Tab.Screen
                    name="Discover"
                    getComponent={() => require('@/screens/addons/DiscoverScreen').default}
                    options={{
                        title: 'Discover',
                        tabBarIcon: discoverIcon,
                    }}
                />
            )}
            {/* Phones open Network from the Sources on Home (NetworkShares below): five tabs crowd the bar. */}
            {IS_TV && (
                <Tab.Screen
                    name="Network"
                    getComponent={() => require('@/screens/NetworkScreen').default}
                    options={{
                        title: 'Network',
                        tabBarIcon: ({ color }) => <Feather name="server" size={22} color={color} />,
                    }}
                />
            )}
            {IS_TV && TELEGRAM_AVAILABLE && (
                <Tab.Screen
                    name="Telegram"
                    getComponent={() => require('@/screens/TelegramScreen').default}
                    options={{
                        title: 'Telegram',
                        tabBarIcon: ({ color }) => <Feather name="send" size={22} color={color} />,
                    }}
                />
            )}
            {/* TV is videos only for now. */}
            {!IS_TV && (
                <Tab.Screen
                    name="Music"
                    component={MusicScreen}
                    options={{
                        title: 'Music',
                        tabBarIcon: ({ color }) => <Feather name="music" size={22} color={color} />,
                    }}
                />
            )}
            <Tab.Screen
                name="Settings"
                component={SettingsScreen}
                options={{
                    title: 'Settings',
                    tabBarIcon: ({ color }) => <Feather name="settings" size={22} color={color} />,
                }}
            />
        </Tab.Navigator>
    );
}

interface RootNavigatorProps {
    onReady?: () => void;
}

export default function RootNavigator({ onReady }: RootNavigatorProps) {
    const hasCompletedOnboarding = useAppStore((state) => state.settings.hasCompletedOnboarding);
    const theme = useTheme();
    const lighterAnimations = useAppStore((state) => state.settings.lighterAnimations);
    // Screen changes follow "Lighter animations" too (Reanimated's config below only covers its own animations).
    const lessMotion = useLessMotion();
    const slide = lessMotion ? 'none' : SLIDE;
    const fade = lessMotion ? 'none' : 'fade';
    const navigationRef = useRef<NavigationContainerRef<RootStackParamList>>(null);
    useActivityBackButton(navigationRef, 'MainActivity');

    // Set when an opened file arrives before navigation is ready (a cold start); the player
    // opens as soon as it is.
    const pendingNowPlaying = useRef(false);

    const openNowPlaying = useCallback(() => {
        const nav = navigationRef.current;
        if (!nav?.isReady()) {
            pendingNowPlaying.current = true;
            return;
        }
        pendingNowPlaying.current = false;
        // Absent while onboarding is showing; the song still plays.
        if (nav.getRootState()?.routeNames.includes('NowPlaying')) {
            nav.navigate('NowPlaying');
        }
    }, []);

    // Only audio reaches MainActivity: its sole VIEW filter is audio/*. Video goes to
    // VideoPlayerActivity instead.
    useEffect(() => {
        // TV has no music UI, so an opened song would play with no way to see or stop it.
        if (IS_TV) { return; }
        const playOpenedFile = async (url: string | null) => {
            if (!url || !DeepLinkService.isOpenableAudioUri(url)) { return; }
            // The url event is process-wide, so a video opened into VideoPlayerActivity is
            // announced here too. Only what the system calls audio gets played as audio.
            if (!(await DeepLinkService.isAudioContent(url))) { return; }
            // Files by Google and others hand over the MediaStore URI, which is exactly how the
            // library stores each song, so a library song keeps its title, artist and cover.
            const inLibrary = (await PermissionService.checkAudioPermission())
                ? (await AudioMediaService.getSongs()).find((s) => s.uri === url)
                : undefined;
            const fileName = DeepLinkService.getVideoNameFromUri(url);
            // ponytail: outside the library the title is the file name and the artist unknown;
            // reading the file's tags (MediaMetadataRetriever) is the upgrade if that matters.
            const track: AudioTrack = inLibrary ?? {
                id: url,
                title: fileName === 'External Video' ? 'Audio file' : fileName.replace(/\.[^.]+$/, ''),
                artist: 'Unknown Artist',
                album: '',
                albumId: '',
                duration: 0,
                path: '',
                uri: url,
                size: 0,
                trackNumber: 0,
            };
            useAudioStore.getState().playTrack(track, [track], 'Files');
            openNowPlaying();
        };
        DeepLinkService.getInitialUrl().then(playOpenedFile);
        return DeepLinkService.addUrlListener(playOpenedFile);
    }, [openNowPlaying]);

    // An addon link shared to Glide opens the Add sheet with it filled in (docs/addons.md 9.2a).
    // Held until there is an Addons screen to open: navigation ready, onboarding done.
    const addonLinks = useRef<ReturnType<typeof linkHandoff> | null>(null);
    useEffect(() => {
        if (!ADDONS_ENABLED) { return; }
        const handoff = linkHandoff((link) => {
            const nav = navigationRef.current;
            if (!nav?.isReady() || !nav.getRootState()?.routeNames.includes('Addons')) { return false; }
            nav.navigate('Addons', { link });
            return true;
        });
        addonLinks.current = handoff;
        return onSharedAddonLink(handoff.offer);
    }, []);

    // The TV's "Sync from device" code, scanned with the camera, opens Send to TV. Held the same way.
    const syncLinks = useRef<ReturnType<typeof linkHandoff> | null>(null);
    useEffect(() => {
        if (IS_TV) { return; }
        const handoff = linkHandoff((link) => {
            const nav = navigationRef.current;
            if (!nav?.isReady() || !nav.getRootState()?.routeNames.includes('SendToTv')) { return false; }
            nav.navigate('SendToTv', { link });
            return true;
        });
        syncLinks.current = handoff;
        return onSyncLink(handoff.offer);
    }, []);
    const flushLinks = useCallback(() => { addonLinks.current?.flush(); syncLinks.current?.flush(); }, []);

    const mountedAt = useRef(performance.now());
    const onNavigationReady = useCallback(() => {
        screenChanged(navigationRef.current?.getCurrentRoute()?.name ?? '-', mountedAt.current);
        if (__DEV__) { console.log('[RootNavigator] Navigation ready'); }
        if (pendingNowPlaying.current) { openNowPlaying(); }
        flushLinks();
        // Wait for one frame to ensure paint has started
        requestAnimationFrame(() => {
            onReady?.();
        });
    }, [onReady, openNowPlaying, flushLinks]);

    return (
        <BaseNavigationContainer
            ref={navigationRef}
            onReady={onNavigationReady}
            // Onboarding finishing (Addons appears) is a state change too.
            onStateChange={() => { flushLinks(); screenChanged(navigationRef.current?.getCurrentRoute()?.name ?? '-'); }}
            theme={{
                ...DefaultTheme,
                dark: theme.dark,
                colors: {
                    primary: theme.colors.primary,
                    background: theme.colors.background,
                    card: theme.colors.surface,
                    text: theme.colors.text,
                    border: theme.colors.border,
                    notification: theme.colors.primary,
                },
            }}
        >
            {/* The base of the bars stack: the player pushes its own entry and this returns when it leaves. */}
            {lighterAnimations && <ReducedMotionConfig mode={ReduceMotion.Always} />}
            <SystemBars style={theme.dark ? 'light' : 'dark'} hidden={false} />
            <Stack.Navigator
                screenOptions={{
                    headerShown: false,
                    animation: slide,
                    animationDuration: 220,
                    animationMatchesGesture: true,
                    gestureEnabled: true,
                    contentStyle: { backgroundColor: theme.colors.background },
                }}
            >
                {!hasCompletedOnboarding ? (
                    <Stack.Screen
                        name="Onboarding"
                        getComponent={() => require('@/screens/OnboardingScreen').default}
                    />
                ) : (
                    <>
                        {/* Deliberately not frozen on blur: Now Playing is a transparent
                            modal and the mini player keeps animating underneath it. */}
                        <Stack.Screen
                            name="MainTabs"
                            component={MainTabs}
                        />
                        <Stack.Screen
                            name="PlayerDetail"
                            getComponent={() => require('@/screens/PlayerDetailScreen').default}
                            options={{
                                animation: slide,
                                freezeOnBlur: true,
                            }}
                        />
                        <Stack.Screen
                            name="AlbumVideos"
                            component={AlbumVideosScreen}
                            options={{
                                headerShown: false,
                                animation: slide,
                                // The screen the player is usually opened from. It
                                // subscribes to the history store, which the player writes
                                // to as it plays, so unfrozen it re-renders all the way
                                // through the film.
                                freezeOnBlur: true,
                            }}
                        />
                        <Stack.Screen
                            name="VideoPlayer"
                            layout={playerLayout}
                            getComponent={() => require('@/screens/addons/ResumeFinder').default}
                            options={({ route }) => ({
                                headerShown: false,
                                // An addon play opens from the film page's Resuming / loading picture,
                                // which the player draws the same: a fade, so it reads as one screen.
                                animation: route.params?.addon || route.params?.find ? fade : slide,
                                // Previous replaces the screen too; 'pop' plays the slide backwards.
                                animationTypeForReplace: route.params?.previous ? 'pop' : 'push',
                                animationDuration: 200,
                                gestureEnabled: false,
                            })}
                        />
                        <Stack.Screen
                            name="Search"
                            getComponent={() => require('@/screens/SearchScreen').default}
                            options={{
                                headerShown: false,
                                // Phone: Home's search box has already moved into the field; the screen fades in over it.
                                animation: IS_TV ? slide : fade,
                                animationDuration: 150,
                                freezeOnBlur: true,
                            }}
                        />
                        <Stack.Screen
                            name="NetworkShares"
                            getComponent={() => require('@/screens/NetworkScreen').default}
                            options={{
                                headerShown: false,
                                animation: slide,
                                freezeOnBlur: true,
                            }}
                        />
                        <Stack.Screen
                            name="NetworkFolder"
                            getComponent={() => require('@/screens/NetworkScreen').NetworkFolderScreen}
                            options={{
                                headerShown: false,
                                animation: slide,
                                freezeOnBlur: true,
                            }}
                        />
                        <Stack.Screen
                            name="TelegramHome"
                            getComponent={() => require('@/screens/TelegramScreen').default}
                            options={{
                                headerShown: false,
                                animation: slide,
                                freezeOnBlur: true,
                            }}
                        />
                        <Stack.Screen
                            name="TelegramChat"
                            getComponent={() => require('@/screens/TelegramScreen').TelegramChatScreen}
                            options={{
                                headerShown: false,
                                animation: slide,
                                freezeOnBlur: true,
                            }}
                        />
                        {/* Sending to a TV, and music; TV is videos only for now. */}
                        {!IS_TV && (
                            <>
                                <Stack.Screen
                                    name="SendToTv"
                                    getComponent={() => require('@/screens/SendToTvScreen').default}
                                    options={{ headerShown: false, animation: slide }}
                                />
                                <Stack.Screen
                                    name="NowPlaying"
                                    getComponent={() => require('@/screens/NowPlayingScreen').default}
                                    options={{
                                        headerShown: false,
                                        // Transparent and unanimated: the screen animates itself out of
                                        // the mini player, which stays visible underneath.
                                        animation: 'none',
                                        presentation: 'transparentModal',
                                        contentStyle: { backgroundColor: 'transparent' },
                                    }}
                                />
                                <Stack.Screen
                                    name="AlbumDetail"
                                    getComponent={() => require('@/screens/AlbumDetailScreen').default}
                                    options={{
                                        headerShown: false,
                                        animation: slide,
                                        freezeOnBlur: true,
                                    }}
                                />
                                <Stack.Screen
                                    name="ArtistDetail"
                                    getComponent={() => require('@/screens/ArtistDetailScreen').default}
                                    options={{
                                        headerShown: false,
                                        animation: slide,
                                        freezeOnBlur: true,
                                    }}
                                />
                            </>
                        )}
                        {ADDONS_ENABLED && (
                            <>
                                <Stack.Screen
                                    name="Addons"
                                    getComponent={() => require('@/screens/addons/AddonsScreen').default}
                                    options={{ freezeOnBlur: true }}
                                />
                                <Stack.Screen
                                    name="AddonDetail"
                                    getComponent={() => require('@/screens/addons/AddonDetailScreen').default}
                                    options={{ freezeOnBlur: true }}
                                />
                                <Stack.Screen
                                    name="Catalog"
                                    getComponent={() => require('@/screens/addons/CatalogScreen').default}
                                    options={{ freezeOnBlur: true }}
                                />
                                <Stack.Screen
                                    name="DiscoverSearch"
                                    getComponent={() => require('@/screens/addons/DiscoverSearchScreen').default}
                                    // Phone: Discover's search circle has already grown into the field; the screen fades in over it.
                                    options={{ freezeOnBlur: true, animation: IS_TV ? (lessMotion ? 'none' : undefined) : fade, animationDuration: 150 }}
                                />
                                <Stack.Screen
                                    name="Title"
                                    getComponent={() => require('@/screens/addons/TitleScreen').default}
                                    options={{ freezeOnBlur: true }}
                                />
                            </>
                        )}
                        {!IS_TV && (
                            <Stack.Screen
                                name="SubtitleEditor"
                                getComponent={() => require('@/screens/SubtitleEditorScreen').default}
                                options={{ animation: fade, animationDuration: 150 }}
                            />
                        )}
                        {/* Dev screen; release builds have no HapticsLab native module. */}
                        {__DEV__ && (
                            <Stack.Screen
                                name="HapticsLab"
                                getComponent={() => require('@/screens/HapticsLabScreen').default}
                            />
                        )}
                    </>
                )}
            </Stack.Navigator>
            <SnackbarHost aboveBottomBar />
            <DialogHost />
        </BaseNavigationContainer>
    );
}

const styles = StyleSheet.create({
    // 8 dp at each side, so Home and Settings don't sit on the screen edges (owner, 2026-12-09).
    tabBar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: metrics.space.sm },
    // Drawn over the page (zIndex) so the panel, its fade and the dimming can reach past its slot.
    rail: { width: RAIL.collapsed, zIndex: 1 },
    railScrim: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0, 0, 0, 0.5)' },
    railStrip: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: RAIL_GREY },
    // No elevation: on Android it lifts the strip above the rail's items, hiding them.
    railStripOpen: { width: RAIL.expanded },
    // Icons stay put as it opens: 15 dp in, then each item's 14 dp centre the glyph in a 50 dp circle.
    railPanel: { position: 'absolute', top: 0, bottom: 0, left: 0, overflow: 'hidden', paddingTop: 30, paddingBottom: 26, paddingHorizontal: RAIL.pad, gap: 4 },
    railItem: { height: RAIL.item },
    // No right padding: closed, the item is 50 dp and the glyph needs 14 + 22 of it.
    railFace: { position: 'absolute', left: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 16, paddingLeft: 14 },
    // Fixed size, not TV-scaled: the board's 18 dp. One weight for all, so the two layers line up.
    railLabel: { fontSize: 18, lineHeight: 24, fontWeight: '600', flexShrink: 0 },
    railMark: { position: 'absolute', left: RAIL.pad, top: 0, width: MARK.w, height: RAIL.item, borderRadius: RAIL.item / 2, backgroundColor: darkColors.primary },
    railLine: { position: 'absolute', left: (RAIL.collapsed - MARK.line) / 2, top: 0, width: MARK.line, height: MARK.lineH, borderRadius: 2, backgroundColor: darkColors.text },
    railRule: { height: 1, backgroundColor: 'rgba(255, 255, 255, 0.12)', marginVertical: 6, marginHorizontal: 14 },
    railEnd: { flex: 1, justifyContent: 'flex-end' },
    tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: metrics.space.xs },
    pill: { ...PILL, alignItems: 'center', justifyContent: 'center' },
    pillFill: { position: 'absolute', top: 0, bottom: 0, borderRadius: PILL.height / 2 },
    tabIcon: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
    label: { fontWeight: '500' },
    playerCrash: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: metrics.space.xl, gap: metrics.space.md },
    playerCrashDetail: { textAlign: 'center' },
});

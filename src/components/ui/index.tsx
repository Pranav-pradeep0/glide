/**
 * Glide's building blocks. Every screen and the player use these, so press feedback,
 * motion and shape are the same everywhere.
 *
 *  - Touchable: the one pressable. Springs to 0.97 on press; rows ripple instead.
 *  - IconButton, Button, Chip: actions. The accent (`primary`) marks one main action per surface.
 *  - ListGroup + ListRow + Switch: Android 16 style grouped rows (settings, panels).
 *  - Sheet: bottom sheet with drag-to-dismiss. SortButton opens one.
 *  - Snackbar: `showSnackbar()` + one <SnackbarHost /> per root.
 *
 * `onPlayer` switches to the always-dark player palette for overlays on video.
 */
import React, { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLessMotion } from '@/hooks/useLessMotion';
import {
    ActivityIndicator,
    DeviceEventEmitter,
    GestureResponderEvent,
    Image,
    Modal,
    NativeModules,
    Pressable,
    findNodeHandle,
    PressableProps,
    StyleProp,
    StyleSheet,
    LayoutChangeEvent,
    NativeSyntheticEvent,
    Text,
    View,
    ViewProps,
    ViewStyle,
    requireNativeComponent,
    useWindowDimensions,
} from 'react-native';
import Animated, {
    AnimatedStyle,
    FadeIn,
    SharedValue,
    interpolateColor,
    makeMutable,
    runOnJS,
    useAnimatedStyle,
    useDerivedValue,
    useSharedValue,
    withSpring,
    withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import Feather from '@react-native-vector-icons/feather';
import Svg, { Circle, Polygon } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';
import { haptic } from '@/native/HapticModule';
import { metrics, motion, playerTheme, type, Theme } from '@/theme/theme';
import { IS_TV, KEEP_HUE } from '@/utils/tv';
import { tvPrefer } from '@/hooks/video-player/useTvRemote';
import { focusColors, tvGrow, type TvFocusStyle } from './focus';

export { focusColors, type TvFocusStyle } from './focus';

export type IconName = React.ComponentProps<typeof Feather>['name'];

export function useUiTheme(onPlayer?: boolean): Theme {
    const appTheme = useTheme();
    return onPlayer ? playerTheme : appTheme;
}

// ---------------------------------------------------------------------------
// Touchable

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface TouchableProps extends Omit<PressableProps, 'style' | 'children'> {
    style?: StyleProp<AnimatedStyle<ViewStyle>>;
    /** A function gets whether it holds the TV focus (always false on phones), to switch its text to `focusColors`. */
    children?: React.ReactNode | ((tvFocused: boolean) => React.ReactNode);
    /** Scale while pressed; 1 turns it off (full-width rows use the ripple only). */
    scaleTo?: number;
    /** Android ripple over the content, clipped to the touchable's shape. For rows. */
    stateLayer?: boolean;
    /** Focus ring inside the edge instead of 2 dp outside it; rows by default (they sit edge to edge, in groups that clip). */
    focusRingInside?: boolean;
    /** TV: take the D-pad focus when it mounts, e.g. a screen's first item. Only once, see below. */
    preferFocus?: boolean;
    /** TV: how focus shows (focus.ts); the player too (board 2c: white focus). */
    tvFocus?: TvFocusStyle;
    onPlayer?: boolean;
    ref?: React.Ref<React.ComponentRef<typeof View>>;
}

/**
 * TV: the native view that has focus, set only by native's settled `onTvFocus` (every window, TvRemoteModule.watchFocus).
 * A move wakes just the old and the new tag's listeners: 2 re-renders, not one per touchable.
 */
let focusedTag = -1;
const tagListeners = new Map<number, Set<() => void>>();
function wake(tag: number) { tagListeners.get(tag)?.forEach(l => l()); }
if (IS_TV) {
    DeviceEventEmitter.addListener('onTvFocus', (id: number) => {
        // Native drops held-key repeats until told the move is drawn: the wake renders in a microtask, ours runs after it.
        const drawn = () => queueMicrotask(() => NativeModules.TvRemoteModule?.focusDrawn?.());
        if (id === focusedTag) { drawn(); return; }
        const old = focusedTag;
        focusedTag = id;
        wake(old);
        wake(id);
        drawn();
    });
}

/**
 * Whether the view in `ref` has the TV focus (false on phones), and its native tag. The tag is read at mount
 * (before the store subscribes), so a view focused at mount still shows it.
 */
export function useTvFocused(ref: React.RefObject<React.ComponentRef<typeof View> | null>) {
    const tagRef = useRef<number | null>(null);
    useLayoutEffect(() => {
        if (IS_TV) { tagRef.current = findNodeHandle(ref.current) ?? null; }
    }, [ref]);
    const subscribe = useCallback((listener: () => void) => {
        const tag = tagRef.current;
        if (tag === null) { return () => {}; }
        let set = tagListeners.get(tag);
        if (!set) { set = new Set(); tagListeners.set(tag, set); }
        set.add(listener);
        return () => { set.delete(listener); if (!set.size) { tagListeners.delete(tag); } };
    }, []);
    const focused = useSyncExternalStore(subscribe, () => tagRef.current !== null && focusedTag === tagRef.current);
    return { focused, tagRef };
}

/** Pictures in PictureRows darken while another picture has the TV focus (native, TvRemoteModule.dim). */
const PictureRowContext = React.createContext(false);
export function PictureRow({ children }: { children: React.ReactNode }) {
    return <PictureRowContext.Provider value>{children}</PictureRowContext.Provider>;
}

/** TV: true inside a Sheet or dialog, which is an Android window of its own. */
const TvWindowContext = React.createContext(false);
/**
 * TV: the sheet's or dialog's box as a focus guide (what TVFocusGuideView sets, without another view in
 * the layout): focus never leaves it, and comes back to the control it was last on.
 */
const TV_WINDOW = IS_TV ? { autoFocus: true, trapFocusUp: true, trapFocusDown: true, trapFocusLeft: true, trapFocusRight: true } : undefined;

/**
 * TV: a picture in a row, with only what one needs: native draws its focus look (TvRemoteModule.look), so a
 * move along the row redraws nothing here. Touchable re-rendered both posters of a move (~30 ms each).
 */
export function TvPicture({ style, ...rest }: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
    const inRow = useContext(PictureRowContext);
    return <Pressable accessibilityRole="button" {...rest} nativeID={inRow ? 'tv-pic-dim' : 'tv-pic'} style={style} />;
}

/**
 * The one pressable. Long-press gets the system long-press haptic. A button to TalkBack unless told otherwise.
 *
 * D-pad and keyboard: Android focuses it and OK / Enter clicks it (onPress). On a TV, off the
 * player, focus has no outline (§12.8): the control turns solid white with black text, grows a
 * little and lifts; a picture grows and the other pictures darken. The player and phones (keyboard) keep the
 * 3 dp accent ring. Touch never focuses it, so phones look the same as before.
 */
export function Touchable({
    style, children, scaleTo = motion.pressScale, stateLayer = false, focusRingInside = stateLayer, preferFocus, tvFocus = 'fill', onPlayer,
    onPressIn, onPressOut, onLongPress, onFocus, onBlur, disabled, accessibilityRole = 'button', ref, ...rest
}: TouchableProps) {
    const { colors, dark } = useUiTheme(onPlayer);
    // The ring as before on phones (keyboard focus). TV, the player included: the white fill.
    const ring = !IS_TV;
    const mode = ring ? undefined : tvFocus;
    const pressed = useSharedValue(0);
    const focus = useSharedValue(0);
    // Phones: React state from onFocus/onBlur (keyboard focus); the ring is a style that only exists
    // while focused, so unfocused touchables carry no outline at all.
    const [padFocused, setPadFocused] = useState(false);
    // Spent on the first blur. FlashList reuses a cell's view for other rows, and the first row
    // scrolling back into a reused cell must not pull focus to itself again.
    const [wantsFocus, setWantsFocus] = useState(true);
    const lessMotion = useLessMotion();
    const lessMotionRef = useRef(lessMotion);
    lessMotionRef.current = lessMotion;
    // TV: a marked item is its page's start. Native decides whether it takes focus (a loading page's
    // late item must not pull focus from where the viewer moved); not hasTVPreferredFocus.
    const startRef = useRef<React.ComponentRef<typeof View> | null>(null);
    // In a sheet or dialog (its own window, out of tvPrefer's reach) it is hasTVPreferredFocus after all.
    const inWindow = useContext(TvWindowContext);
    const startsWindow = inWindow && !!preferFocus;
    const startsPage = IS_TV && !!preferFocus && !inWindow;
    const setRef = useCallback((node: React.ComponentRef<typeof View> | null) => {
        startRef.current = node;
        if (typeof ref === 'function') { ref(node); } else if (ref) { (ref as React.RefObject<unknown>).current = node; }
    }, [ref]);
    // TV: the one focus store says who has focus (native's settled answer); onFocus/onBlur arrive
    // grouped by type and, inside a Modal's window, out of order, so they set no ring there.
    const { focused: storeFocused, tagRef } = useTvFocused(startRef);
    const focused = IS_TV ? storeFocused : padFocused;
    useEffect(() => {
        const to = focused ? 1 : 0;
        // Less motion: a picture still grows, at once.
        if (focus.value !== to) { focus.value = lessMotionRef.current ? to : withTiming(to, { duration: motion.fadeIn }); }
        // Phones have no pictures shade (mode is TV-only); on TV the focus listener sets it.
    }, [focused, focus]);
    useEffect(() => {
        if (startsPage && wantsFocus) { tvPrefer(startRef); }
    }, [startsPage, wantsFocus]);
    // TV: React Native has no D-pad long press. While focused, this view names itself to the
    // native remote, which sends OK held on it here (and drops the click its release would make).
    const holdRef = useRef(onLongPress);
    holdRef.current = onLongPress;
    const holds = IS_TV && !!onLongPress;
    useEffect(() => {
        if (!holds) { return; }
        const sub = DeviceEventEmitter.addListener('onTvHold', (id: number) => {
            if (id === tagRef.current) { holdRef.current?.({} as GestureResponderEvent); }
        });
        return () => {
            sub.remove();
            if (tagRef.current !== null) { NativeModules.TvRemoteModule?.setHoldTarget(-1, tagRef.current); }
        };
    }, [holds]);
    // Less motion: no grow (it costs frames on weak TVs) but a picture's; the ring or the fill alone marks focus.
    const grow = mode
        ? tvGrow(mode, { stateLayer, scaleTo, lessMotion })
        : IS_TV && scaleTo !== 1 && !stateLayer && !lessMotion ? metrics.focus.tvScale : 1;
    // The player on a TV keeps the ripple's focus tint under its ring; elsewhere it is press feedback for rows.
    const ripple = stateLayer || (IS_TV && ring);
    // TV: pictures and list rows get their focus look from native (TvRemoteModule.look, same frame as focus).
    const tvPic = mode === 'picture';
    const inRow = useContext(PictureRowContext);
    const tvRow = mode === 'fill' && stateLayer;

    const animatedStyle = useAnimatedStyle(() => ({
        transform: [{ scale: (1 - (1 - scaleTo) * pressed.value) * (1 + (grow - 1) * focus.value) }],
    }));
    const tvFocused = focused && !!mode && !tvRow;

    return (
        <AnimatedPressable
            {...rest}
            {...(startsWindow && { hasTVPreferredFocus: wantsFocus })}
            ref={setRef}
            nativeID={rest.nativeID ?? (tvPic ? (inRow ? 'tv-pic-dim' : 'tv-pic') : tvRow ? (dark ? 'tv-row' : 'tv-row-day') : undefined)}
            // Foreground, so it draws over the row's own fill and art. Its mask is a rectangle;
            // overflow hidden clips it (and the content) to the borderRadius.
            android_ripple={ripple ? { color: colors.pressed, foreground: true } : undefined}
            accessibilityRole={accessibilityRole}
            disabled={disabled}
            onFocus={e => {
                if (holds && tagRef.current !== null) { NativeModules.TvRemoteModule?.setHoldTarget(tagRef.current, -1); }
                if (!IS_TV) { setPadFocused(true); }
                onFocus?.(e);
            }}
            onBlur={e => {
                if (holds && tagRef.current !== null) { NativeModules.TvRemoteModule?.setHoldTarget(-1, tagRef.current); }
                if (!IS_TV) { setPadFocused(false); }
                setWantsFocus(false);
                onBlur?.(e);
            }}
            onPressIn={e => {
                pressed.value = withSpring(1, motion.press);
                onPressIn?.(e);
            }}
            onPressOut={e => {
                pressed.value = withSpring(0, motion.press);
                onPressOut?.(e);
            }}
            onLongPress={onLongPress && (e => {
                haptic('longPress');
                onLongPress(e);
            })}
            style={[
                style,
                ripple && styles.clip,
                // The outline is drawn with the view's background, so its own overflow clip doesn't cut it.
                focused && ring && [focusRingInside ? styles.ringInside : styles.ringOutside, { outlineColor: colors.primary }],
                // TV: the focused control turns solid accent (white on dark) and lifts.
                tvFocused && mode === 'fill' && [styles.lift, { backgroundColor: colors.primary }],
                // TV pictures: native scales them (TvRemoteModule.look); a JS transform would overwrite it.
                !tvPic && animatedStyle,
                disabled && styles.disabled,
            ]}
        >
            {typeof children === 'function' ? children(tvFocused) : children}
        </AnimatedPressable>
    );
}

// ---------------------------------------------------------------------------
// IconButton

interface IconButtonProps {
    icon: IconName;
    onPress: () => void;
    accessibilityLabel: string;
    /** `plain` is the glyph alone; `filled` sits on a translucent circle. */
    variant?: 'plain' | 'filled';
    iconSize?: number;
    color?: string;
    /** Circle colour; overrides `variant`. Put backgrounds here, not in `style` (that's the 48 dp box). */
    fill?: string;
    /** Circle size beside a taller button (Recents' Start over matches Resume); 40 by default. */
    size?: number;
    disabled?: boolean;
    /** A toggle: on is the glyph in `activeColor` with a dot under it, off is a dimmed glyph. */
    active?: boolean;
    /** Glyph and dot colour while on; the theme accent by default. */
    activeColor?: string;
    onPlayer?: boolean;
    style?: StyleProp<ViewStyle>;
    onFocus?: () => void;
    /** TV: where Down goes (a native view tag), when the nearest view is the wrong one. */
    nextFocusDown?: number;
    /** TV: where Up goes (a native view tag). */
    nextFocusUp?: number;
    ref?: React.Ref<React.ComponentRef<typeof View>>;
    /** TV: take the D-pad focus on mount (Touchable's `preferFocus`). */
    preferFocus?: boolean;
}

/**
 * 40 dp visual inside a real 48 dp box. hitSlop doesn't count for Android's touch-target checks,
 * so the pressable itself is 48 dp and the circle is drawn by an inner view.
 */
export function IconButton({
    icon, onPress, accessibilityLabel, variant = 'plain', iconSize = 22, color,
    fill, size, disabled, active, activeColor, onPlayer, style, onFocus, nextFocusDown, nextFocusUp, ref, preferFocus,
}: IconButtonProps) {
    const { colors } = useUiTheme(onPlayer);
    const on = activeColor ?? colors.primary;
    return (
        <Touchable
            onPress={onPress}
            onFocus={onFocus}
            nextFocusDown={nextFocusDown}
            nextFocusUp={nextFocusUp}
            ref={ref}
            preferFocus={preferFocus}
            disabled={disabled}
            scaleTo={0.9}
            focusRingInside
            onPlayer={onPlayer}
            accessibilityLabel={accessibilityLabel}
            accessibilityState={{ disabled: !!disabled, selected: active }}
            style={[styles.iconButtonTarget, size !== undefined && size > metrics.touch && { width: size, height: size }, style]}
        >
            {tvFocused => (
                <>
                    <View style={[
                        styles.iconButton,
                        size !== undefined && { width: size, height: size },
                        { backgroundColor: fill ?? (variant === 'filled' ? colors.fill : undefined) },
                    ]}>
                        <Feather
                            name={icon}
                            size={iconSize}
                            color={tvFocused ? colors.onPrimary : active ? on : color ?? (active === false ? colors.textSecondary : colors.text)}
                        />
                    </View>
                    {active && <View style={[styles.iconButtonDot, { backgroundColor: tvFocused ? colors.onPrimary : on }]} />}
                </>
            )}
        </Touchable>
    );
}

// ---------------------------------------------------------------------------
// Button

interface ButtonProps {
    label: string;
    onPress: () => void;
    /** One `primary` per surface. `destructive` is red text on a fill, not a red slab. */
    variant?: 'primary' | 'secondary' | 'destructive' | 'ghost';
    icon?: IconName;
    loading?: boolean;
    disabled?: boolean;
    /** md 40 dp, lg 48 dp. */
    size?: 'md' | 'lg';
    /** Stretch to the parent's width. */
    block?: boolean;
    /** Small pill after the label, e.g. "Experimental". */
    badge?: string;
    /** TV: take the D-pad focus on mount (Touchable's `preferFocus`). */
    preferFocus?: boolean;
    /** TV: the remote reached it. */
    onFocus?: () => void;
    /** TV: where Up goes (a native view tag). */
    nextFocusUp?: number;
    onPlayer?: boolean;
    accessibilityLabel?: string;
    style?: StyleProp<ViewStyle>;
    ref?: React.Ref<React.ComponentRef<typeof View>>;
}

export function Button({
    label, onPress, variant = 'secondary', icon, loading, disabled, size = 'md', block, badge,
    preferFocus, onFocus, nextFocusUp, onPlayer, accessibilityLabel, style, ref,
}: ButtonProps) {
    const { colors } = useUiTheme(onPlayer);
    // TV: only the focused control is white, so the main action is grey until focused (§12.8).
    const tvGrey = IS_TV;
    const bg = variant === 'primary' ? (tvGrey ? colors.fillStrong : colors.primary) : variant === 'ghost' ? 'transparent' : colors.fill;
    const restFg = variant === 'primary' ? (tvGrey ? colors.text : colors.onPrimary)
        : variant === 'destructive' ? colors.error
        : variant === 'ghost' ? (tvGrey ? colors.text : colors.primary)
        : colors.text;
    const height = size === 'lg' ? 48 : 40;
    const off = !!(disabled || loading);
    return (
        <Touchable
            ref={ref}
            onPress={off ? undefined : onPress}
            // TV: a disabled view can't hold the D-pad focus, so it would drop it (or miss
            // `preferFocus` while loading). It stays focusable there and ignores OK instead.
            disabled={off && !IS_TV}
            preferFocus={preferFocus}
            onFocus={onFocus}
            nextFocusUp={nextFocusUp}
            onPlayer={onPlayer}
            hitSlop={size === 'md' ? 4 : 0}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? withBadge(label, badge)}
            accessibilityState={{ disabled: off, busy: !!loading }}
            style={[
                styles.button,
                { height, borderRadius: height / 2, backgroundColor: bg },
                icon && styles.buttonWithIcon,
                block && styles.block,
                style,
                IS_TV && disabled && styles.disabled,
            ]}
        >
            {tvFocused => {
                const fg = tvFocused && variant !== 'destructive' ? colors.onPrimary : restFg;
                return (
                    <>
                        {loading
                            ? <ActivityIndicator size="small" color={fg} />
                            : icon && <Feather name={icon} size={17} color={fg} />}
                        <Text maxFontSizeMultiplier={onPlayer ? metrics.playerFontScale : undefined} style={[type.label, { color: fg }]} numberOfLines={1}>{label}</Text>
                        {!!badge && <Badge label={badge} onPlayer={onPlayer} />}
                    </>
                );
            }}
        </Touchable>
    );
}

// ---------------------------------------------------------------------------
// ResumeButton

/**
 * The main button of a title or video page (board §12.8, "The Resume button"): one white pill; while
 * a video can continue, a progress ring round the play icon and where you are under the label
 * ("S1 E2 · 6 min left"). Not started: the play icon alone ("Play", "Play S1 E1"). TV: grey until
 * focused (only the focused control is white).
 */
export function ResumeButton({ label, sub, progress, onPress, loading, disabled, preferFocus, block, accessibilityLabel, style, ref, onFocus, nextFocusDown, onPlayer, compact }: {
    label: string; sub?: string; progress?: number; onPress: () => void; loading?: boolean; disabled?: boolean;
    preferFocus?: boolean; block?: boolean; accessibilityLabel?: string; style?: StyleProp<ViewStyle>;
    ref?: React.Ref<React.ComponentRef<typeof View>>; onFocus?: () => void; nextFocusDown?: number;
    /** On the player (its colours). */
    onPlayer?: boolean;
    /** The player's smaller size (board: Recap, 56 TV / 50 phone). */
    compact?: boolean;
}) {
    const { colors } = useUiTheme(onPlayer);
    const off = !!(disabled || loading);
    const height = (IS_TV ? 60 : 58) - (compact ? 4 + (IS_TV ? 0 : 4) : 0);
    const tvGrey = IS_TV;
    return (
        <Touchable
            ref={ref}
            onFocus={onFocus}
            nextFocusDown={nextFocusDown}
            onPlayer={onPlayer}
            onPress={off ? undefined : onPress}
            disabled={off && !IS_TV}
            preferFocus={preferFocus}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? (sub ? `${label}, ${sub}` : label)}
            accessibilityState={{ disabled: off, busy: !!loading }}
            style={[
                styles.resume,
                { height, borderRadius: height / 2, backgroundColor: tvGrey ? colors.fillStrong : colors.primary },
                block && styles.block,
                style,
                IS_TV && disabled && styles.disabled,
            ]}
        >
            {tvFocused => {
                const dark = !tvGrey || tvFocused;
                const fg = dark ? colors.onPrimary : colors.text;
                return (
                    <>
                        {loading ? <ActivityIndicator size="small" color={fg} style={styles.resumeIcon} /> : <PlayRing progress={progress} color={fg} />}
                        <View>
                            <Text style={[styles.resumeLabel, { color: fg }]} numberOfLines={1}>{label}</Text>
                            {!!sub && <Text style={[styles.resumeSub, { color: dark ? colors.onPrimaryMuted : colors.textSecondary }]} numberOfLines={1}>{sub}</Text>}
                        </View>
                    </>
                );
            }}
        </Touchable>
    );
}

/** The play icon, with a ring showing how far in when `progress` is given. */
function PlayRing({ progress, color }: { progress?: number; color: string }) {
    const r = 15;
    const c = 2 * Math.PI * r;
    return (
        <Svg width={34} height={34} viewBox="0 0 34 34" style={styles.resumeIcon}>
            {progress !== undefined && (<>
                <Circle cx={17} cy={17} r={r} fill="none" stroke={color} strokeOpacity={0.15} strokeWidth={3} />
                <Circle cx={17} cy={17} r={r} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round"
                    strokeDasharray={`${c * Math.min(1, Math.max(0, progress))} ${c}`} transform="rotate(-90 17 17)" />
            </>)}
            <Polygon points="14.3,11.2 23.8,17 14.3,22.8" fill={color} />
        </Svg>
    );
}

// ---------------------------------------------------------------------------
// Badge

/** A small muted pill beside a label, e.g. "Experimental". Not announced by itself: pass it to `withBadge`. */
function Badge({ label, onPlayer }: { label: string; onPlayer?: boolean }) {
    const { colors } = useUiTheme(onPlayer);
    return (
        <View style={[styles.badge, { backgroundColor: colors.primaryContainer }]} importantForAccessibility="no-hide-descendants">
            <Text maxFontSizeMultiplier={metrics.playerFontScale} style={[styles.badgeText, { color: colors.textSecondary }]}>{label.toUpperCase()}</Text>
        </View>
    );
}

const withBadge = (label: string, badge?: string) => (badge ? `${label}, ${badge}` : label);

// ---------------------------------------------------------------------------
// Choose as the remote moves

/** How long a TV filter waits after the remote stops on it before choosing, where each choice loads. */
export const CHOOSE_WAIT_MS = 400;

/**
 * TV (lists rule, board page 7): a filter bar chooses as the remote moves along it. `true`: at once
 * (nothing loads: sources, seasons, tabs); a number: that many ms after the remote stops, where each
 * choice loads (Discover types, genres, Telegram folders). Phones: OK / tap only.
 */
function useChooseOnFocus(choose: boolean | number | undefined) {
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); } }, []);
    if (!IS_TV || !choose) { return { focus: undefined, blur: undefined }; }
    const cancel = () => {
        if (timer.current) { clearTimeout(timer.current); }
        timer.current = null;
    };
    return {
        focus: (fn: () => void) => {
            cancel();
            if (choose === true) { fn(); } else { timer.current = setTimeout(fn, choose); }
        },
        blur: cancel,
    };
}

// ---------------------------------------------------------------------------
// Chip

interface ChipProps {
    label: string;
    selected?: boolean;
    onPress: () => void;
    icon?: IconName;
    /** A count after the label, quieter ("1080p 7"). */
    count?: number;
    onPlayer?: boolean;
    /** TV: choose as the remote reaches it (see useChooseOnFocus). */
    chooseOnFocus?: boolean | number;
    /** TV: the remote reached it. */
    onFocus?: () => void;
    /** TV: the page's start (Touchable's preferFocus). */
    preferFocus?: boolean;
    accessibilityLabel?: string;
    style?: StyleProp<ViewStyle>;
}

/**
 * One option in a set (the lists rule, board page 7): the solid grey strip, selected is the accent
 * pill. The fill crossfades between them. TV: selected is a lighter grey with bold words.
 */
export function Chip({ label, selected, onPress, icon, count, onPlayer, chooseOnFocus, onFocus, preferFocus, accessibilityLabel, style }: ChipProps) {
    const { colors } = useUiTheme(onPlayer);
    const moving = useChooseOnFocus(chooseOnFocus);
    const on = useSharedValue(selected ? 1 : 0);
    useEffect(() => {
        on.value = withTiming(selected ? 1 : 0, { duration: motion.fadeIn });
    }, [selected, on]);
    const fillStyle = useAnimatedStyle(() => ({
        backgroundColor: interpolateColor(on.value, [0, 1], [colors.strip, colors.primary]),
    }));
    const textStyle = useAnimatedStyle(() => ({
        color: interpolateColor(on.value, [0, 1], [colors.text, colors.onPrimary]),
    }));
    // TV: plain colours, so the focus fill isn't overdrawn by the animated one;
    // selected is grey with bold text, as only the focused control is white (§12.8).
    const tv = IS_TV;
    return (
        <Touchable
            onPress={onPress}
            onFocus={(moving.focus || onFocus) && (() => { onFocus?.(); if (moving.focus && !selected) { moving.focus(onPress); } })}
            onBlur={moving.blur}
            preferFocus={preferFocus}
            hitSlop={6}
            scaleTo={0.94}
            onPlayer={onPlayer}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? (count === undefined ? label : `${label}, ${count}`)}
            accessibilityState={{ selected: !!selected }}
            style={[styles.chip, tv ? { backgroundColor: selected ? colors.stripChosen : colors.strip } : fillStyle, style]}
        >
            {tvFocused => {
                if (!tv) {
                    return (
                        <>
                            {icon && <Feather name={icon} size={14} color={selected ? colors.onPrimary : colors.text} />}
                            <Animated.Text style={[type.label, styles.chipText, textStyle]} numberOfLines={1}>{label}</Animated.Text>
                            {count !== undefined && <Text style={[type.label, styles.chipText, styles.count, { color: selected ? colors.onPrimaryMuted : colors.textSecondary }]}>{count}</Text>}
                        </>
                    );
                }
                const fg = tvFocused ? colors.onPrimary : colors.text;
                return (
                    <>
                        {icon && <Feather name={icon} size={14} color={fg} />}
                        <Text style={[type.label, styles.chipText, { color: fg }, selected && styles.bold]} numberOfLines={1}>{label}</Text>
                        {count !== undefined && <Text style={[type.label, styles.chipText, styles.count, { color: tvFocused ? colors.onPrimaryMuted : colors.textSecondary }]}>{count}</Text>}
                    </>
                );
            }}
        </Touchable>
    );
}

/**
 * A chip that opens a list ("All addons ▾", "Season 1 ▾"): the same size and strip as a Chip, so it
 * sits in a row of them. `selected`: a choice other than the default is in force (white; TV grey, bold).
 * `plain`: words only, beside LineTabs.
 */
export function MenuChip({ label, selected, plain, onPress, accessibilityLabel, style }: {
    label: string; selected?: boolean; plain?: boolean; onPress: () => void; accessibilityLabel?: string; style?: StyleProp<ViewStyle>;
}) {
    const { colors } = useUiTheme();
    const bg = plain ? 'transparent' : selected ? (IS_TV ? colors.stripChosen : colors.primary) : colors.strip;
    return (
        <Touchable
            onPress={onPress}
            hitSlop={6}
            scaleTo={0.94}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? label}
            style={[styles.chip, styles.menuChip, { backgroundColor: bg }, plain && styles.menuPlain, style]}
        >
            {tvFocused => {
                const fg = plain ? (tvFocused ? colors.onPrimary : selected ? colors.text : colors.textSecondary)
                    : tvFocused || (selected && !IS_TV) ? colors.onPrimary : colors.text;
                return (
                    <>
                        <Text style={[type.label, styles.chipText, { color: fg }, plain ? styles.menuPlainText : selected && styles.bold]} numberOfLines={1}>{label}</Text>
                        <Feather name="chevron-down" size={16} color={fg} />
                    </>
                );
            }}
        </Touchable>
    );
}

// ---------------------------------------------------------------------------
// Segmented

interface SegmentedProps<K extends string> {
    /** `n`: a count after the label, quieter ("1080p 7"). */
    options: { key: K; label: string; n?: number }[];
    value: K;
    onChange: (key: K) => void;
    /** Fractional selected index driven from outside, e.g. a Pager's swipe; the indicator follows it. */
    position?: SharedValue<number>;
    onPlayer?: boolean;
    /** TV: moving the remote along the bar chooses (see useChooseOnFocus). */
    chooseOnFocus?: boolean | number;
    style?: StyleProp<ViewStyle>;
}

const SEGMENTED = { inset: 3, gap: 2 };

/**
 * The pill bar (the lists rule, board page 7): a solid grey strip, the chosen segment a white pill
 * with black words that slides between them; 40 high, 15 words, phone and TV alike. TV: the chosen
 * one is grey with bold words while the remote is elsewhere; only the focused one is white.
 */
export function Segmented<K extends string>({ options, value, onChange, position, onPlayer, chooseOnFocus, style }: SegmentedProps<K>) {
    const { colors } = useUiTheme(onPlayer);
    const index = options.findIndex(o => o.key === value);
    const sprung = useSharedValue(index);
    useEffect(() => {
        sprung.value = withSpring(index, motion.spatial);
    }, [index, sprung]);
    const at = position ?? sprung;
    const tv = IS_TV;
    const moving = useChooseOnFocus(chooseOnFocus);

    const [width, setWidth] = useState(0);
    const segment = (width - SEGMENTED.inset * 2 - SEGMENTED.gap * (options.length - 1)) / options.length;
    const indicatorStyle = useAnimatedStyle(() => ({
        width: segment,
        transform: [{ translateX: at.value * (segment + SEGMENTED.gap) }],
    }));

    return (
        <View
            style={[styles.segmented, { backgroundColor: colors.strip }, style]}
            onLayout={e => setWidth(e.nativeEvent.layout.width)}
            accessibilityRole="tablist"
        >
            {/* Mounted once the width is known, with its colour: Fabric drops borderRadius when a background is added to an existing view. */}
            {/* TV: the chosen segment is grey with bold text; only the focused one is white (§12.8). */}
            {width > 0 && <Animated.View style={[styles.segmentIndicator, { backgroundColor: tv ? colors.stripChosen : colors.primary }, indicatorStyle]} />}
            {options.map((o, i) => (
                <Touchable
                    key={o.key}
                    onPress={() => onChange(o.key)}
                    onFocus={moving.focus && (() => { if (o.key !== value) { moving.focus!(() => onChange(o.key)); } })}
                    onBlur={moving.blur}
                    scaleTo={1}
                    onPlayer={onPlayer}
                    accessibilityRole="tab"
                    accessibilityLabel={o.n === undefined ? o.label : `${o.label}, ${o.n}`}
                    accessibilityState={{ selected: i === index }}
                    style={styles.segment}
                >
                    {tvFocused => (tv
                        ? (
                            <Text style={[styles.segmentText, { color: tvFocused ? colors.onPrimary : i === index ? colors.text : colors.textSecondary }, i === index && styles.bold]} numberOfLines={1}>
                                {o.label}
                                {o.n !== undefined && <Text style={[styles.count, { color: tvFocused ? colors.onPrimaryMuted : colors.textSecondary }]}>{`  ${o.n}`}</Text>}
                            </Text>
                        )
                        : <SegmentLabel label={o.label} n={o.n} index={i} at={at} on={colors.onPrimary} off={colors.textSecondary} onMuted={colors.onPrimaryMuted} />)}
                </Touchable>
            ))}
        </View>
    );
}

/** Takes the accent's text colour as the indicator passes under it. */
function SegmentLabel({ label, n, index, at, on, off, onMuted }: { label: string; n?: number; index: number; at: SharedValue<number>; on: string; off: string; onMuted: string }) {
    const style = useAnimatedStyle(() => ({
        color: interpolateColor(Math.max(0, 1 - Math.abs(at.value - index)), [0, 1], [off, on]),
    }));
    const countStyle = useAnimatedStyle(() => ({
        color: interpolateColor(Math.max(0, 1 - Math.abs(at.value - index)), [0, 1], [off, onMuted]),
    }));
    return (
        <View style={styles.segmentLine}>
            <Animated.Text style={[styles.segmentText, style]} numberOfLines={1}>{label}</Animated.Text>
            {n !== undefined && <Animated.Text style={[styles.segmentText, styles.count, countStyle]}>{n}</Animated.Text>}
        </View>
    );
}

// ---------------------------------------------------------------------------
// Switch

interface SwitchProps {
    value: boolean;
    onValueChange: (value: boolean) => void;
    onPlayer?: boolean;
    disabled?: boolean;
    accessibilityLabel?: string;
    /** False inside a row that toggles as a whole, so the D-pad doesn't stop twice. */
    focusable?: boolean;
}

/** Accent track, sprung thumb, toggle haptic. Use inside a ListRow (`toggle`) where possible. */
export function Switch({ value, onValueChange, onPlayer, disabled, accessibilityLabel, focusable }: SwitchProps) {
    const { colors } = useUiTheme(onPlayer);
    const progress = useSharedValue(value ? 1 : 0);

    useEffect(() => {
        progress.value = withSpring(value ? 1 : 0, motion.spatial);
    }, [value, progress]);

    const thumbStyle = useAnimatedStyle(() => ({
        transform: [{ translateX: progress.value * (SWITCH.w - SWITCH.thumb - SWITCH.inset * 2) }],
    }));
    const onStyle = useAnimatedStyle(() => ({ opacity: progress.value }));

    return (
        <Touchable
            onPress={() => {
                haptic(value ? 'toggleOff' : 'toggleOn');
                onValueChange(!value);
            }}
            disabled={disabled}
            focusable={focusable}
            hitSlop={10}
            scaleTo={1}
            onPlayer={onPlayer}
            accessibilityRole="switch"
            accessibilityLabel={accessibilityLabel}
            accessibilityState={{ checked: value, disabled: !!disabled }}
            style={[styles.switchTrack, { backgroundColor: colors.fillStrong }]}
        >
            <Animated.View style={[StyleSheet.absoluteFill, styles.switchOn, { backgroundColor: colors.primary }, onStyle]} />
            <Animated.View style={[styles.switchThumb, { backgroundColor: value ? colors.onPrimary : colors.textSecondary }, thumbStyle]} />
        </Touchable>
    );
}

const SWITCH = { w: 44, h: 26, thumb: 18, inset: 4 };

// ---------------------------------------------------------------------------
// Grouped list

/** Accent label above a ListGroup. */
export function SectionLabel({ title, onPlayer, style }: { title: string; onPlayer?: boolean; style?: StyleProp<ViewStyle> }) {
    const { colors } = useUiTheme(onPlayer);
    return (
        <View style={[styles.sectionLabel, style]}>
            <Text style={[type.label, { color: colors.primary }]} accessibilityRole="header">{title}</Text>
        </View>
    );
}

interface ListGroupProps {
    children: React.ReactNode;
    onPlayer?: boolean;
    /** Rows drawn on a fill instead of a solid surface (inside a sheet or panel). */
    inset?: boolean;
    /** Rows draw no background: they sit on the colour of whatever holds the group. */
    bare?: boolean;
    style?: StyleProp<ViewStyle>;
}

/** Rows split by 2 dp gaps; 20 dp outer corners, 4 dp inner. Falsy children are skipped. */
export function ListGroup({ children, onPlayer, inset, bare, style }: ListGroupProps) {
    const { colors } = useUiTheme(onPlayer);
    const rows = React.Children.toArray(children).filter(Boolean);
    const bg = bare ? 'transparent' : inset ? colors.fill : colors.surface;
    return (
        <View style={[styles.group, style]}>
            {rows.map((row, i) => (
                <View key={i} style={[groupItemStyle(i, rows.length), { backgroundColor: bg }]}>
                    {row}
                </View>
            ))}
        </View>
    );
}

/**
 * ListGroup's row shape, for a list too long for one: wrap each FlatList row in a View with this,
 * a `fill` background, and 2 dp separators.
 */
export function groupItemStyle(index: number, count: number): StyleProp<ViewStyle> {
    return [styles.groupItem, index === 0 && styles.groupFirst, index === count - 1 && styles.groupLast];
}

interface ListRowProps {
    title: string;
    caption?: string;
    icon?: IconName;
    /** In place of `icon`, for one Feather doesn't have: 20 dp, in `textSecondary`. */
    leading?: React.ReactNode;
    /** Trailing value text, e.g. "English". */
    value?: string;
    /** Trailing chevron: the row opens another page. */
    chevron?: boolean;
    /** Turns the whole row into a switch. */
    toggle?: { value: boolean; onChange: (value: boolean) => void };
    /** Trailing check in the accent: the selected option in a set. */
    selected?: boolean;
    destructive?: boolean;
    onPress?: () => void;
    onPlayer?: boolean;
    /** Anything else on the right. */
    trailing?: React.ReactNode;
    disabled?: boolean;
    /** Small pill after the title, e.g. "Experimental". */
    badge?: string;
    /** TV: take the D-pad focus on mount (Touchable's `preferFocus`). A selected row does by itself. */
    preferFocus?: boolean;
    /** The title by default: say what is on the right too when it matters, such as a price. */
    accessibilityLabel?: string;
}

export function ListRow({
    title, caption, icon, leading, value, chevron, toggle, selected, destructive, onPress, onPlayer, trailing, disabled, badge, preferFocus, accessibilityLabel,
}: ListRowProps) {
    const { colors } = useUiTheme(onPlayer);
    const press = toggle
        ? () => {
            haptic(toggle.value ? 'toggleOff' : 'toggleOn');
            toggle.onChange(!toggle.value);
        }
        : onPress;
    const content = (tvFocused: boolean) => {
        const c = focusColors(colors, tvFocused);
        return (
        <>
            {leading}
            {icon && (
                <View nativeID={destructive ? KEEP_HUE : undefined}>
                    <Feather name={icon} size={20} color={destructive ? colors.error : c.textSecondary} />
                </View>
            )}
            <View style={styles.rowText}>
                <View style={styles.rowTitleLine}>
                    <Text nativeID={destructive ? KEEP_HUE : undefined} style={[type.row, styles.rowTitle, { color: destructive ? colors.error : c.text }, selected && styles.bold]} numberOfLines={2}>{title}</Text>
                    {!!badge && <Badge label={badge} onPlayer={onPlayer} />}
                </View>
                {!!caption && <Text style={[type.caption, { color: c.textSecondary }]}>{caption}</Text>}
            </View>
            {!!value && <Text style={[type.body, styles.rowValue, { color: c.textSecondary }]} numberOfLines={1}>{value}</Text>}
            {trailing}
            {toggle && (
                <Switch
                    value={toggle.value}
                    onValueChange={toggle.onChange}
                    onPlayer={onPlayer}
                    disabled={disabled}
                    accessibilityLabel={withBadge(title, badge)}
                    // TV: the row is the one focus stop. Phones keep it, as TalkBack's separate switch.
                    focusable={!IS_TV}
                />
            )}
            {selected && <Feather name="check" size={20} color={tvFocused ? colors.onPrimary : colors.primary} />}
            {chevron && <Feather name="chevron-right" size={18} color={tvFocused ? colors.onPrimaryMuted : colors.textTertiary} />}
        </>
        );
    };
    if (!press) {
        return <View style={styles.row}>{content(false)}</View>;
    }
    return (
        <Touchable
            onPress={press}
            disabled={disabled}
            scaleTo={1}
            stateLayer
            // The current choice in a picker sheet is where the D-pad starts.
            preferFocus={preferFocus ?? selected}
            onPlayer={onPlayer}
            accessibilityRole={toggle ? 'switch' : 'button'}
            accessibilityLabel={accessibilityLabel ?? withBadge(title, badge)}
            accessibilityHint={caption}
            accessibilityState={toggle ? { checked: toggle.value } : { selected: !!selected }}
            // The lists rule: the chosen row is ticked, bold and faintly filled.
            style={[styles.row, selected && { backgroundColor: colors.chosenFill }]}
        >
            {content}
        </Touchable>
    );
}

// ---------------------------------------------------------------------------
// Card

interface CardProps extends ViewProps {
    onPlayer?: boolean;
    /** Inner padding; 0 for cards holding full-bleed rows. */
    padding?: number;
}

/** A plain raised surface. No border, no shadow: the step in surface colour is the lift. */
export function Card({ onPlayer, padding = metrics.space.lg, style, ...rest }: CardProps) {
    const { colors } = useUiTheme(onPlayer);
    return <View style={[styles.card, { backgroundColor: colors.surface, padding }, style]} {...rest} />;
}

// ---------------------------------------------------------------------------
// Gradient

interface GradientProps {
    /** Top to bottom (left to right when `horizontal`). Any colour React Native takes, alpha included. */
    colors: string[];
    horizontal?: boolean;
    /** 0..1, one per colour; evenly spaced when left out. Past the last stop its colour holds. */
    locations?: number[];
    style?: StyleProp<ViewStyle>;
    pointerEvents?: ViewProps['pointerEvents'];
}

/**
 * A gradient drawn by Android itself (the view's backgroundImage), so it follows its box on every
 * layout: no svg to rebuild after rotating, which left the player's shading missing or
 * portrait-sized for a frame (and before that, stuck portrait-wide), and no edge a fraction of a
 * pixel short.
 */
export function Gradient({ colors, locations, horizontal, style, pointerEvents }: GradientProps) {
    const backgroundImage: ViewStyle['backgroundImage'] = [{
        type: 'linear-gradient',
        direction: horizontal ? 'to right' : 'to bottom',
        colorStops: colors.map((color, i) => ({
            color,
            positions: [`${(locations?.[i] ?? i / Math.max(1, colors.length - 1)) * 100}%`],
        })),
    }];
    return <View style={[style, { backgroundImage }]} pointerEvents={pointerEvents} />;
}

// ---------------------------------------------------------------------------
// SheetHeader

interface SheetHeaderProps {
    title: string;
    onClose?: () => void;
    /** A page inside a panel: chevron back before the title. */
    onBack?: () => void;
    /** Extra controls before the close button. */
    right?: React.ReactNode;
    onPlayer?: boolean;
}

export function SheetHeader({ title, onClose, onBack, right, onPlayer }: SheetHeaderProps) {
    const { colors } = useUiTheme(onPlayer);
    return (
        <View style={styles.header}>
            {onBack && (
                <IconButton icon="chevron-left" onPress={onBack} accessibilityLabel="Back" onPlayer={onPlayer} style={styles.headerBack} />
            )}
            <Text style={[type.heading, styles.headerTitle, { color: colors.text }]} numberOfLines={1} accessibilityRole="header">
                {title}
            </Text>
            <View style={styles.headerRight}>
                {right}
                {/* TV: Back closes it; an X would only be one more stop for the remote. */}
                {onClose && !IS_TV && (
                    <IconButton icon="x" iconSize={20} color={colors.textSecondary} onPress={onClose} accessibilityLabel="Close" onPlayer={onPlayer} />
                )}
            </View>
        </View>
    );
}

// ---------------------------------------------------------------------------
// Sheet

interface SheetProps {
    visible: boolean;
    onClose: () => void;
    title?: string;
    onBack?: () => void;
    children: React.ReactNode;
    onPlayer?: boolean;
    /** Fraction of the window the sheet may grow to. */
    maxHeight?: number;
    /** TV: a full-height panel at the right edge instead, like the player's (docs/addons.md S9). */
    side?: boolean;
}

/** The keyboard's height, from inside the Modal's own window (KeyboardInsetView.kt). */
const KeyboardInset = requireNativeComponent<{ style: StyleProp<ViewStyle>; onKeyboard: (e: NativeSyntheticEvent<{ height: number }>) => void }>('GlideKeyboardInset');

/** Sheets and player panels leave quicker than they arrive. */
export const SHEET_EXIT_MS = 200;

/**
 * Bottom sheet: scrim fade, spring up, drag the handle or header down to dismiss.
 * Stays mounted while animating out. 640 dp max width, centred on tablets and landscape.
 */
export function Sheet({ visible, onClose, title, onBack, children, onPlayer, maxHeight = 0.9, side }: SheetProps) {
    const { colors } = useUiTheme(onPlayer);
    const insets = useSafeAreaInsets();
    const { height: windowHeight, width: windowWidth } = useWindowDimensions();
    // The panel slides in from the right; `offset` and `sheetHeight` are then horizontal.
    const panel = IS_TV && !!side;
    const sheetWidth = panel ? Math.min(480, windowWidth * 0.5) + insets.right : Math.min(windowWidth, 640);
    const [mounted, setMounted] = useState(visible);
    const offset = useSharedValue(windowHeight);
    const sheetHeight = useSharedValue(windowHeight);
    // Each open waits for the sheet's own height, so the spring starts at its edge and the
    // scrim with it, not a window's height below.
    const measured = useRef(false);
    const windowHeightRef = useRef(windowHeight);
    windowHeightRef.current = windowHeight;

    const unmount = useCallback(() => {
        measured.current = false;
        offset.value = windowHeightRef.current;
        setMounted(false);
    }, [offset]);

    useEffect(() => {
        if (visible) {
            setMounted(true);
            // Reopened while closing: still laid out, so no onLayout will start it.
            if (measured.current) { offset.value = withSpring(0, motion.spatial); }
        } else {
            offset.value = withTiming(sheetHeight.value, { duration: SHEET_EXIT_MS }, done => {
                if (done) { runOnJS(unmount)(); }
            });
        }
    }, [visible, offset, sheetHeight, unmount]);

    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const drag = React.useMemo(() => {
        const close = () => onCloseRef.current();
        return Gesture.Pan()
            .activeOffsetY(8)
            .onUpdate(e => {
                offset.value = Math.max(0, e.translationY);
            })
            .onEnd(e => {
                if (e.translationY > sheetHeight.value * 0.3 || e.velocityY > 900) {
                    runOnJS(close)();
                } else {
                    offset.value = withSpring(0, motion.spatial);
                }
            });
    }, [offset, sheetHeight]);

    // The Modal draws edge to edge, so adjustResize never reaches it: the sheet rides the keyboard
    // itself (KeyboardInset), shrinking (content scrolls) rather than going under the status bar.
    const keyboard = useSharedValue(0);
    const bottomPad = Math.max(insets.bottom, metrics.space.lg);
    const sheetStyle = useAnimatedStyle(() => {
        const kb = keyboard.value;
        if (panel) { return { transform: [{ translateX: offset.value }] }; }
        return {
            transform: [{ translateY: offset.value }],
            bottom: kb,
            maxHeight: Math.min(windowHeight * maxHeight, windowHeight - kb - insets.top),
            // The keyboard's height already covers the navigation bar.
            paddingBottom: kb > 0 ? metrics.space.lg : bottomPad,
        };
    });
    const scrimStyle = useAnimatedStyle(() => ({
        opacity: 1 - Math.min(1, offset.value / Math.max(1, sheetHeight.value)),
    }));

    if (!mounted) { return null; }

    return (
        <TvWindowContext.Provider value={IS_TV}>
        <Modal transparent visible onRequestClose={onBack ?? onClose} statusBarTranslucent navigationBarTranslucent animationType="none">
            <GestureHandlerRootView style={styles.flex}>
                <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrimStyle]}>
                    {/* Touch only: on a TV it would be the first focus stop, and Back closes anyway. */}
                    {!IS_TV && <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />}
                </Animated.View>
                <Animated.View
                    onLayout={e => {
                        const height = panel ? e.nativeEvent.layout.width : e.nativeEvent.layout.height;
                        sheetHeight.value = height;
                        if (visible && !measured.current) {
                            measured.current = true;
                            offset.value = height;
                            offset.value = withSpring(0, motion.spatial);
                        }
                    }}
                    accessibilityViewIsModal
                    {...TV_WINDOW}
                    style={[
                        styles.sheet,
                        {
                            backgroundColor: colors.panel,
                            width: sheetWidth,
                            left: panel ? windowWidth - sheetWidth : (windowWidth - sheetWidth) / 2,
                        },
                        panel && [styles.sheetSide, { paddingTop: insets.top + metrics.space.md, paddingRight: insets.right + metrics.space.lg, paddingBottom: bottomPad }],
                        sheetStyle,
                    ]}
                >
                    <GestureDetector gesture={drag}>
                        <View style={styles.sheetGrip}>
                            {!IS_TV && <View style={[styles.handle, { backgroundColor: colors.fillStrong }]} />}
                            {/* No close button on a TV: Back closes, and focus starts on the content instead of on X. */}
                            {!!title && <SheetHeader title={title} onBack={onBack} onClose={IS_TV ? undefined : onClose} onPlayer={onPlayer} />}
                        </View>
                    </GestureDetector>
                    {children}
                </Animated.View>
                <SnackbarHost />
                <KeyboardInset style={styles.keyboardInset} onKeyboard={e => { keyboard.value = e.nativeEvent.height; }} />
            </GestureHandlerRootView>
        </Modal>
        </TvWindowContext.Provider>
    );
}

// ---------------------------------------------------------------------------
// TV full page (the QR code screens)

/** The page's layout in dp, the size every Android TV reports; centred on any other. */
const TV_PAGE = { width: 960, height: 540 };
/** How low a form on a TvPage reaches, its error line included: the page lifts until that clears the keyboard. */
const TV_PAGE_FORM_BOTTOM = 508;

/**
 * TV: what a Sheet gives (a window of its own, so Back and the focus trap, and fields clear of the
 * keyboard), as a whole page. Children are placed on a 960 x 540 stage.
 */
export function TvPage({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
    const { colors } = useUiTheme();
    const { height } = useWindowDimensions();
    const [keyboard, setKeyboard] = useState(0);
    if (!visible) { return null; }
    const lift = keyboard ? Math.max(0, TV_PAGE_FORM_BOTTOM + metrics.space.sm - (height - keyboard)) : 0;
    return (
        <TvWindowContext.Provider value>
        <Modal transparent visible onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent animationType="fade">
            <GestureHandlerRootView style={[styles.tvPage, { backgroundColor: colors.background }]}>
                <View {...TV_WINDOW} collapsable={false} accessibilityViewIsModal style={[TV_PAGE, { top: -lift }]}>
                    {children}
                </View>
                <SnackbarHost />
                <KeyboardInset style={styles.keyboardInset} onKeyboard={e => setKeyboard(e.nativeEvent.height)} />
            </GestureHandlerRootView>
        </Modal>
        </TvWindowContext.Provider>
    );
}

/** A QR code to scan: the picture carries its white quiet zone, and nothing goes over it. */
export function QrCode({ uri, size, label = 'QR code', style }: { uri: string; size: number; label?: string; style?: StyleProp<ViewStyle> }) {
    const { colors, dark } = useUiTheme();
    const box = { width: size, height: size };
    return (
        <View style={[box, styles.qrCode, !dark && [styles.qrCodeLight, { outlineColor: colors.border }], style]}>
            <Image source={{ uri }} style={box} accessibilityLabel={label} />
        </View>
    );
}

// ---------------------------------------------------------------------------
// SortButton

interface SortButtonProps<K extends string> {
    options: { key: K; label: string }[];
    value: K;
    onChange: (key: K) => void;
    title?: string;
    style?: StyleProp<ViewStyle>;
}

/** "Recent ▾": the current order as text; tap for a sheet of the options. */
export function SortButton<K extends string>({ options, value, onChange, title = 'Sort by', style }: SortButtonProps<K>) {
    const { colors } = useUiTheme();
    const [open, setOpen] = useState(false);
    const current = options.find(o => o.key === value)?.label ?? '';
    return (
        <>
            <Touchable
                onPress={() => setOpen(true)}
                hitSlop={10}
                scaleTo={0.94}
                accessibilityRole="button"
                accessibilityLabel={`${title}: ${current}`}
                style={[styles.sortButton, IS_TV && styles.sortButtonTv, style]}
            >
                {tvFocused => (
                    <>
                        <Text style={[type.label, { color: focusColors(colors, tvFocused).textSecondary }]}>{current}</Text>
                        <Feather name="chevron-down" size={16} color={focusColors(colors, tvFocused).textSecondary} />
                    </>
                )}
            </Touchable>
            <Sheet visible={open} onClose={() => setOpen(false)} title={title}>
                <ListGroup inset style={styles.sheetBody}>
                    {options.map(o => (
                        <ListRow
                            key={o.key}
                            title={o.label}
                            selected={o.key === value}
                            onPress={() => {
                                onChange(o.key);
                                setOpen(false);
                            }}
                        />
                    ))}
                </ListGroup>
            </Sheet>
        </>
    );
}

// ---------------------------------------------------------------------------
// Snackbar

interface SnackbarMessage {
    text: string;
    /** A second line under `text`, which then reads as a bold title. */
    detail?: string;
    /** At the left, e.g. the icon of the setting just switched. */
    icon?: React.ReactNode;
    action?: string;
    onAction?: () => void;
    /** Paired haptic: `confirm` for success, `reject` for failure. */
    tone?: 'confirm' | 'reject';
}

/**
 * Newest mounted host wins, so the player and open sheets (separate Modal windows, drawn
 * over everything else) host their own above the app root's.
 */
const snackbarListeners: ((m: SnackbarMessage) => void)[] = [];

/** One message at a time, bottom of the screen, 2–5 s by length (5 s with an action); swipe or tap dismisses. */
export function showSnackbar(message: SnackbarMessage) {
    if (message.tone) { haptic(message.tone); }
    snackbarListeners[snackbarListeners.length - 1]?.(message);
}

/** Bars flush with the bottom of focused screens (tab bar, mini player); the last one counts. */
const bottomBars: { height: number }[] = [];
const bottomBarHeight = makeMutable(0);
const syncBottomBar = () => { bottomBarHeight.value = bottomBars[bottomBars.length - 1]?.height ?? 0; };

/** `onLayout` for a bar at the bottom of a screen: the app's snackbars sit above it while the screen is focused. */
export function useSnackbarClearance() {
    const focused = useIsFocused();
    const [height, setHeight] = useState(0);
    useEffect(() => {
        if (!focused) { return; }
        const bar = { height };
        bottomBars.push(bar);
        syncBottomBar();
        return () => {
            bottomBars.splice(bottomBars.indexOf(bar), 1);
            syncBottomBar();
        };
    }, [focused, height]);
    return useCallback((e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height), []);
}

/**
 * Mount once per root. `bottomOffset` clears player controls; `aboveBottomBar` (the app root)
 * clears whatever bar `useSnackbarClearance` reports.
 */
export function SnackbarHost({ bottomOffset = 0, aboveBottomBar }: { bottomOffset?: number; aboveBottomBar?: boolean }) {
    const insets = useSafeAreaInsets();
    const [message, setMessage] = useState<SnackbarMessage | null>(null);
    // The message still on its way in or up; handed on if this host goes first.
    const liveRef = useRef<SnackbarMessage | null>(null);
    const shown = useSharedValue(0);
    const swipe = useSharedValue(0);
    const snackWidth = useSharedValue(1);
    // Moves with what it clears (the player's controls fading in and out), not in one jump.
    const lift = useDerivedValue(() => withTiming(bottomOffset, {
        duration: bottomOffset > 0 ? motion.fadeIn : motion.fadeOut,
    }), [bottomOffset]);

    // Unmount once faded: an invisible snackbar still catches taps.
    const hide = useCallback(() => {
        liveRef.current = null;
        shown.value = withTiming(0, { duration: motion.fadeOut }, (finished) => {
            if (finished) { runOnJS(setMessage)(null); }
        });
    }, [shown]);

    const swipedAway = useCallback(() => {
        liveRef.current = null;
        shown.value = 0;
        setMessage(null);
    }, [shown]);

    // Swiped sideways past 30% of its width (or flung), it leaves that way.
    const swipeGesture = Gesture.Pan()
        .activeOffsetX([-12, 12])
        .onUpdate(e => { swipe.value = e.translationX; })
        .onEnd(e => {
            if (Math.abs(e.translationX) > snackWidth.value * 0.3 || Math.abs(e.velocityX) > 800) {
                const to = Math.sign(e.translationX || e.velocityX) * snackWidth.value * 1.2;
                swipe.value = withTiming(to, { duration: motion.fadeOut }, done => {
                    if (done) { runOnJS(swipedAway)(); }
                });
            } else {
                swipe.value = withSpring(0, motion.spatial);
            }
        });

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const listener = (m: SnackbarMessage) => {
            clearTimeout(timer);
            liveRef.current = m;
            setMessage(m);
            swipe.value = 0;
            shown.value = withSpring(1, motion.spatial);
            // Long enough to read: "Sleep timer set" 2 s, a two-line explanation ~3.5 s.
            timer = setTimeout(hide, m.action ? 5000 : Math.min(5000, Math.max(2000, (m.text.length + (m.detail?.length ?? 0)) * 50)));
        };
        snackbarListeners.push(listener);
        return () => {
            clearTimeout(timer);
            snackbarListeners.splice(snackbarListeners.indexOf(listener), 1);
            // A sheet closing as it confirms something: the host underneath shows the message.
            if (liveRef.current) { snackbarListeners[snackbarListeners.length - 1]?.(liveRef.current); }
        };
    }, [shown, swipe, hide]);

    const style = useAnimatedStyle(() => ({
        opacity: shown.value * (1 - Math.min(1, Math.abs(swipe.value) / snackWidth.value)),
        bottom: Math.max(insets.bottom, aboveBottomBar ? bottomBarHeight.value : 0) + lift.value + metrics.space.lg,
        transform: [{ translateY: (1 - shown.value) * 24 }, { translateX: swipe.value }],
    }));

    if (!message) { return null; }
    const { colors } = playerTheme;
    return (
        <Animated.View pointerEvents="box-none" style={[styles.snackWrap, style]}>
            <GestureDetector gesture={swipeGesture}>
                {/* A tap anywhere but the action dismisses it too. */}
                <Pressable
                    onPress={hide}
                    onLayout={e => { snackWidth.value = Math.max(1, e.nativeEvent.layout.width); }}
                    style={[styles.snack, { backgroundColor: colors.surfaceVariant }]}
                    accessibilityLiveRegion="polite"
                    accessibilityHint="Dismisses the message"
                >
                    {message.icon}
                    {message.detail ? (
                        <View style={styles.snackText}>
                            <Text style={[type.row, styles.snackTitle, { color: colors.text }]}>{message.text}</Text>
                            <Text style={[type.caption, { color: colors.textSecondary }]}>{message.detail}</Text>
                        </View>
                    ) : (
                        <Text style={[type.body, styles.snackText, { color: colors.text }]} numberOfLines={2}>{message.text}</Text>
                    )}
                    {message.action && (
                        <Button
                            variant="ghost"
                            label={message.action}
                            onPlayer
                            onPress={() => {
                                message.onAction?.();
                                hide();
                            }}
                        />
                    )}
                </Pressable>
            </GestureDetector>
        </Animated.View>
    );
}

// ---------------------------------------------------------------------------
// Dialog

interface DialogAction {
    text: string;
    style?: 'default' | 'cancel' | 'destructive';
    onPress?: () => void;
}

interface DialogMessage {
    title: string;
    message?: string;
    actions: DialogAction[];
}

let showDialogListener: ((d: DialogMessage) => void) | undefined;

/** The app's Alert.alert: same arguments, drawn in the app's style by the root's DialogHost. */
export function showDialog(title: string, message?: string, actions: DialogAction[] = [{ text: 'OK' }]) {
    showDialogListener?.({ title, message, actions });
}

/**
 * Mount once, at the app root. Its own Modal window, so it shows above open sheets. Tapping
 * outside or back is the cancel action, or the only action; otherwise it waits for a choice.
 */
export function DialogHost() {
    const { colors } = useUiTheme();
    const [dialog, setDialog] = useState<DialogMessage | null>(null);
    useEffect(() => {
        showDialogListener = setDialog;
        return () => { showDialogListener = undefined; };
    }, []);
    if (!dialog) { return null; }

    const press = (a: DialogAction) => {
        setDialog(null);
        a.onPress?.();
    };
    const dismiss = dialog.actions.find(a => a.style === 'cancel') ?? (dialog.actions.length === 1 ? dialog.actions[0] : undefined);
    const close = () => dismiss && press(dismiss);
    return (
        <TvWindowContext.Provider value={IS_TV}>
        <Modal transparent visible onRequestClose={close} statusBarTranslucent navigationBarTranslucent animationType="none">
            <View style={[styles.dialogScrim, { backgroundColor: colors.scrim }]}>
                {/* TV: its presence gets this window's focus watched (KeyboardInsetView.kt). */}
                {IS_TV && <KeyboardInset style={styles.keyboardInset} onKeyboard={() => {}} />}
                {!IS_TV && <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel="Close" />}
                <Animated.View
                    entering={FadeIn.duration(motion.fadeIn)}
                    accessibilityViewIsModal
                    {...TV_WINDOW}
                    style={[styles.dialog, { backgroundColor: colors.cardElevated }]}
                >
                    <SheetHeader title={dialog.title} onClose={IS_TV ? undefined : dismiss && close} />
                    {!!dialog.message && <Text style={[type.body, { color: colors.textSecondary }]}>{dialog.message}</Text>}
                    <View style={styles.dialogActions}>
                        {dialog.actions.map(a => (
                            <Button
                                key={a.text}
                                label={a.text}
                                size="lg"
                                variant={a.style === 'cancel' ? 'secondary' : a.style === 'destructive' ? 'destructive' : 'primary'}
                                onPress={() => press(a)}
                                // TV: start on the safe choice (cancel), else the first.
                                preferFocus={a === (dismiss ?? dialog.actions[0])}
                                style={styles.flex}
                            />
                        ))}
                    </View>
                </Animated.View>
            </View>
        </Modal>
        </TvWindowContext.Provider>
    );
}

// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
    flex: { flex: 1 },
    tvPage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    qrCode: { borderRadius: metrics.radius.lg, overflow: 'hidden' },
    qrCodeLight: { outlineWidth: 1 },
    dialogScrim: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: metrics.gutter },
    dialog: {
        width: '100%',
        maxWidth: 420,
        borderRadius: metrics.radius.card,
        paddingHorizontal: metrics.space.lg,
        paddingTop: metrics.space.md,
        paddingBottom: metrics.space.lg,
        gap: metrics.space.lg,
    },
    dialogActions: { flexDirection: 'row', gap: metrics.space.sm },
    disabled: { opacity: 0.38 },
    clip: { overflow: 'hidden' },
    ringOutside: { outlineWidth: metrics.focus.ring, outlineOffset: 2 },
    ringInside: { outlineWidth: metrics.focus.ring, outlineOffset: -metrics.focus.ring },
    // The soft shadow under a focused TV control.
    lift: { elevation: 8, shadowColor: '#000' },
    block: { alignSelf: 'stretch' },

    iconButtonTarget: {
        width: metrics.touch,
        height: metrics.touch,
        // Rounds the focus ring, drawn just outside the 40 dp circle.
        borderRadius: metrics.radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconButtonDot: { position: 'absolute', bottom: 2, width: 4, height: 4, borderRadius: 2 },
    iconButton: {
        width: 40,
        height: 40,
        borderRadius: metrics.radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
    },
    button: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: metrics.space.sm,
        paddingHorizontal: 20,
        overflow: 'hidden',
    },
    buttonWithIcon: { paddingLeft: 16 },
    // Board: 60 high on TV (58 phone), 13 dp before the ring, 28 after the words.
    resume: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingLeft: 13, paddingRight: 28, overflow: 'hidden' },
    resumeIcon: { width: 34, height: 34 },
    resumeLabel: { fontSize: IS_TV ? 17 : 16, lineHeight: IS_TV ? 20 : 19, fontWeight: '600' },
    resumeSub: { fontSize: IS_TV ? 13.5 : 12.5, lineHeight: IS_TV ? 16 : 15, fontWeight: '500' },
    menuPlain: IS_TV ? {} : { height: 48, paddingHorizontal: 0 },
    menuPlainText: { fontSize: IS_TV ? 18 : 16, fontWeight: '600' },
    chip: {
        height: 34,
        paddingHorizontal: 14,
        borderRadius: metrics.radius.pill,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
    },
    chipText: { fontVariant: ['tabular-nums'] },
    menuChip: { paddingRight: 10, gap: 4, maxWidth: 220 },
    count: { fontWeight: '500' },
    // The rule's 15 on phone and TV alike (not scaled for TV).
    segmentText: { fontSize: 15, lineHeight: 20, fontWeight: '500', fontVariant: ['tabular-nums'] },
    segmentLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    bold: { fontWeight: '700' },
    segmented: { flexDirection: 'row', padding: SEGMENTED.inset, borderRadius: metrics.radius.pill, gap: SEGMENTED.gap },
    segmentIndicator: {
        position: 'absolute',
        top: SEGMENTED.inset,
        bottom: SEGMENTED.inset,
        left: SEGMENTED.inset,
        borderRadius: metrics.radius.pill,
    },
    segment: {
        flex: 1,
        // 34 + the 3 dp inset each side: the rule's 40.
        minHeight: 34,
        paddingHorizontal: metrics.space.sm,
        borderRadius: metrics.radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
    },

    switchTrack: { width: SWITCH.w, height: SWITCH.h, borderRadius: SWITCH.h / 2, padding: SWITCH.inset, overflow: 'hidden' },
    switchOn: { borderRadius: SWITCH.h / 2 },
    switchThumb: { width: SWITCH.thumb, height: SWITCH.thumb, borderRadius: SWITCH.thumb / 2 },

    // Well clear of the group above and 12 dp over its own: the title reads as the next group's.
    // Inset like the rows, so it lines up with their icons.
    sectionLabel: { paddingHorizontal: metrics.space.lg, paddingTop: metrics.space.xxl, paddingBottom: metrics.space.md },
    group: { gap: 2 },
    groupItem: { borderRadius: 4, overflow: 'hidden' },
    groupFirst: { borderTopLeftRadius: metrics.radius.card, borderTopRightRadius: metrics.radius.card },
    groupLast: { borderBottomLeftRadius: metrics.radius.card, borderBottomRightRadius: metrics.radius.card },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 56,
        paddingHorizontal: metrics.space.lg,
        paddingVertical: metrics.space.md,
        gap: metrics.space.lg,
    },
    // TV: a long value (an audio track's name) squeezed the title to "Au / dio"; the value gives way.
    rowText: { flex: 1, gap: 2, minWidth: IS_TV ? '40%' : undefined },
    rowTitle: { fontWeight: '400', flexShrink: 1 },
    rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.sm },
    badge: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: metrics.radius.pill },
    badgeText: { ...type.micro, letterSpacing: 0.5 },
    /** Long values ("English - EAC3 6ch") truncate instead of squeezing the title. */
    rowValue: { maxWidth: '50%', flexShrink: IS_TV ? 1 : undefined, textAlign: 'right' },

    card: { borderRadius: metrics.radius.card },

    header: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: metrics.space.xs },
    headerBack: { marginLeft: -12 },
    headerTitle: { flex: 1 },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.xs, marginRight: -12 },

    sheet: {
        position: 'absolute',
        bottom: 0,
        borderTopLeftRadius: metrics.radius.sheet,
        borderTopRightRadius: metrics.radius.sheet,
        paddingHorizontal: metrics.space.lg,
    },
    sheetSide: { top: 0, borderTopRightRadius: 0, borderBottomLeftRadius: metrics.radius.sheet },
    keyboardInset: { position: 'absolute', width: 0, height: 0 },
    sheetGrip: { paddingTop: metrics.space.sm, paddingBottom: metrics.space.xs },
    handle: { width: 32, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: metrics.space.sm },
    sheetBody: { marginTop: metrics.space.xs },

    sortButton: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
    // TV: focus fills it white, so it takes a chip's shape (34 dp pill, 14 dp sides); the negative
    // margin keeps the label where it was at rest. The background keeps Fabric's rounded corners.
    sortButtonTv: { minHeight: 34, paddingHorizontal: 14, marginRight: -14, borderRadius: metrics.radius.pill, backgroundColor: 'transparent' },

    snackWrap: { position: 'absolute', left: metrics.gutter, right: metrics.gutter, alignItems: 'center', zIndex: 1000 },
    snack: {
        flexDirection: 'row',
        alignItems: 'center',
        maxWidth: 560,
        // Full width up to the cap; the wrapper centres it on wide screens.
        width: '100%',
        minHeight: 48,
        borderRadius: metrics.radius.md,
        paddingLeft: metrics.space.lg,
        paddingRight: metrics.space.xs,
        gap: metrics.space.sm,
    },
    snackText: { flex: 1, paddingVertical: metrics.space.md },
    snackTitle: { fontWeight: '600' },
});

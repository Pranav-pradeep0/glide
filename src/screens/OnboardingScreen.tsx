import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, NativeModules, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
    cancelAnimation, dispatchCommand, Easing, SharedValue, useAnimatedReaction, useAnimatedRef,
    useAnimatedStyle, useSharedValue, withDelay, withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Polygon } from 'react-native-svg';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { FilmDots, FilmDotsView } from '@/components/FilmDots';
import { Button } from '@/components/ui';
import { useAskedLessMotion } from '@/hooks/useLessMotion';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/store/appStore';
import { usePermissionStore } from '@/store/permissionStore';
import { type } from '@/theme/theme';
import { clamp, dotShare, moveOf, smooth, staying, swipeTarget, wordsOpacity } from '@/utils/onboardingStory';
import { IS_TV } from '@/utils/tv';

interface Page { title: string; body?: string; acts?: string[] }

// Privacy lines must stay true. They don't claim "no analytics": anonymous crash reporting (opt-out in
// Settings) and the online features (subtitle search, Recap) both talk to a server.
const PAGES: Page[] = [
    { title: 'Welcome to Glide', body: 'One player for everything you watch.' },
    { title: 'Play from anywhere', body: `This ${IS_TV ? 'TV' : 'phone'}, your network, Telegram and addons.` },
    {
        title: 'Watch better',
        // Colour enhancement and haptics are hidden on TV, so never claimed there.
        acts: IS_TV ? ['Automatic subtitle sync', 'Volume leveler'] : ['Colour enhancement', 'Haptic movie playback', 'Automatic subtitle sync'],
    },
    {
        title: 'Safe and private',
        body: IS_TV ? 'No accounts, no ads, free forever. Your videos never leave your TV.'
            : 'No accounts, no ads, free forever. Your videos and music never leave your phone.',
    },
];
const PERMISSION_LINE = 'Glide needs permission to find and play the videos on this device.';

/** The film fading into the app, after the exit. */
const FADE_MS = 500;
/** Words and buttons show by then even if the picture never says it has opened. */
const OPEN_LIMIT_MS = 6000;

function Words({ index, page, leave, shown, children }: {
    index: number; page: SharedValue<number>; leave: SharedValue<number>; shown: boolean; children: React.ReactNode;
}) {
    const { width, height } = useWindowDimensions();
    const slides = !IS_TV && width <= height;
    const style = useAnimatedStyle(() => ({
        opacity: wordsOpacity(index, page.value, leave.value),
        transform: [{ translateX: slides ? (index - page.value) * 70 : 0 }],
    }));
    return (
        <Animated.View
            style={[styles.page, style]}
            accessibilityElementsHidden={!shown}
            importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
        >
            {children}
        </Animated.View>
    );
}

/**
 * The splash's logo where the picture's dots will make it, so no black shows between the two. Only from
 * Android 12 on: before that the splash itself waits for the picture (App.tsx).
 */
function SolidLogo({ gone, color, unit }: { gone: boolean; color: string; unit: number }) {
    const opacity = useSharedValue(1);
    useEffect(() => {
        if (gone) { opacity.set(withTiming(0, { duration: 350 })); }
    }, [gone, opacity]);
    const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
    // As FilmPoints makes it: its middle is (95, 100), and 65 of it are 0.52 of the picture's unit.
    const size = 200 * unit * 0.52 / 65;
    return (
        <Animated.View style={[StyleSheet.absoluteFill, styles.logo, style]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Svg width={size} height={size} viewBox="-5 0 200 200">
                <Polygon points="30,40 160,100 50,100" fill={color} />
                <Polygon points="60,108 160,104 50,160" fill={color} opacity={0.55} />
            </Svg>
        </Animated.View>
    );
}

function Dot({ index, page, color }: { index: number; page: SharedValue<number>; color: string }) {
    const style = useAnimatedStyle(() => {
        const k = dotShare(index, page.value);
        return { width: 8 + 16 * k, opacity: 0.28 + 0.72 * k };
    });
    return <Animated.View style={[styles.dot, { backgroundColor: color }, style]} />;
}

export default function OnboardingScreen() {
    const { colors, dark } = useTheme();
    const { width, height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const calm = useAskedLessMotion();
    const completeOnboarding = useAppStore(s => s.completeOnboarding);
    const access = usePermissionStore(s => s.video.access);
    const side = IS_TV || width > height;

    const art = useAnimatedRef<FilmDotsView>();
    const page = useSharedValue(0);
    const leave = useSharedValue(0);
    const intro = useSharedValue(0);
    const artOpacity = useSharedValue(1);
    const locked = useSharedValue(false);
    const dragStart = useSharedValue(0);

    const [artHeight, setArtHeight] = useState(0);
    /** The picture has drawn, or said it can't. */
    const [ready, setReady] = useState(false);
    const [introDone, setIntroDone] = useState(false);
    const opened = calm || introDone;
    /** The page being shown or headed to: what a screen reader hears. */
    const [shown, setShown] = useState(0);
    const [late, setLate] = useState(false);
    const [act, setAct] = useState(0);
    // Held from the press on, so the answer to the dialog doesn't change the words on the way out.
    const [grantedAtPress, setGrantedAtPress] = useState<boolean | null>(null);
    const granted = grantedAtPress ?? access === 'granted';

    const goal = useRef(0);
    // Set once the way out begins (the permission dialog included). A ref, not `locked`: a shared value
    // just written from JS can still read as its old value there.
    const busy = useRef(false);
    const exit = useRef<ReturnType<typeof setTimeout> | null>(null);

    useAnimatedReaction(
        () => ({ p: page.value, l: leave.value }),
        ({ p, l }) => dispatchCommand(art, 'story', [p, l]),
    );
    useAnimatedReaction(() => page.value > 2.5, (now, before) => {
        if (now !== before) { scheduleOnRN(setLate, now); }
    });

    const skipOpening = useCallback(() => {
        setIntroDone(true);
        scheduleOnUI(() => {
            'worklet';
            dispatchCommand(art, 'skipOpening', []);
        });
    }, [art, setIntroDone]);

    useEffect(() => {
        if (opened) {
            intro.set(calm ? 1 : withTiming(1, { duration: 450, easing: Easing.linear }));
            return;
        }
        const limit = setTimeout(skipOpening, OPEN_LIMIT_MS);
        return () => clearTimeout(limit);
        // Counted again from the first picture, which takes a slow TV seconds.
    }, [opened, ready, calm, intro, skipOpening]);

    useEffect(() => {
        const ifOn = (on: boolean) => { if (on) { skipOpening(); } };
        AccessibilityInfo.isScreenReaderEnabled().then(ifOn);
        const sub = AccessibilityInfo.addEventListener('screenReaderChanged', ifOn);
        return () => sub.remove();
    }, [skipOpening]);

    const announced = useRef(0);
    useEffect(() => {
        if (announced.current === shown) { return; }
        announced.current = shown;
        AccessibilityInfo.announceForAccessibility(PAGES[shown].title);
    }, [shown]);

    useEffect(() => () => { if (exit.current) { clearTimeout(exit.current); } }, []);

    /** Moves the story to `to` and returns how long that takes. */
    const move = useCallback((to: number) => {
        goal.current = to;
        const from = page.value;
        if (calm || from === to) {
            cancelAnimation(page);
            page.set(to);
            return 0;
        }
        const { ms, easeOut } = moveOf(from, to);
        page.set(withTiming(to, { duration: ms, easing: easeOut ? Easing.out(Easing.cubic) : Easing.linear }));
        return ms;
    }, [calm, page]);

    const goTo = useCallback((to: number) => {
        move(to);
        setShown(to);
    }, [move]);

    // A timer, not an animation callback: callbacks can report "not finished" or never come while the
    // app is in the background, and the app must still open. Every way out comes through here once.
    const leaveAfter = (ms: number) => {
        if (calm) { completeOnboarding(); return; }
        artOpacity.set(withDelay(ms, withTiming(0, { duration: FADE_MS })));
        exit.current = setTimeout(completeOnboarding, ms + FADE_MS);
    };
    const lock = () => {
        busy.current = true;
        locked.set(true);
    };

    const finish = () => {
        lock();
        leaveAfter(move(4));
    };

    const onNext = async () => {
        if (!opened) { skipOpening(); return; }
        if (busy.current) { return; }
        if (goal.current < 3) { goTo(goal.current + 1); return; }
        const { video, request } = usePermissionStore.getState();
        if (!granted && !video.blocked) {
            lock();
            setGrantedAtPress(false);
            // Refused or failed, we still go on: Home has its own gate for missing access.
            try { await request('video'); } catch {}
        }
        finish();
    };

    const onSkip = () => {
        if (!opened) { skipOpening(); return; }
        if (busy.current) { return; }
        // On the last page (or as good as) the ordinary exit; before it the film opens from where it is.
        if (calm || page.value > 2.5) { finish(); return; }
        lock();
        const back = move(0);
        leave.set(withTiming(1, { duration: 1200, easing: Easing.linear }));
        leaveAfter(Math.max(1200, back));
    };

    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (busy.current) { return true; }
            if (goal.current === 0) { return false; }
            goTo(goal.current - 1);
            return true;
        });
        return () => sub.remove();
    }, [goTo]);

    const swipe = Gesture.Pan()
        .enabled(!IS_TV && !calm && opened)
        .activeOffsetX([-10, 10])
        .failOffsetY([-10, 10])
        .onStart(() => {
            if (locked.value) { return; }
            cancelAnimation(page);
            dragStart.set(page.value);
        })
        .onUpdate(e => {
            if (locked.value) { return; }
            const at = Math.round(dragStart.value);
            page.set(clamp(dragStart.value - e.translationX / (width * 0.8), Math.max(0, at - 1), Math.min(3, at + 1)));
        })
        .onEnd(e => {
            if (!locked.value) { scheduleOnRN(goTo, swipeTarget(dragStart.value, -e.translationX)); }
        });

    const artStyle = useAnimatedStyle(() => ({ opacity: artOpacity.value }));
    const barStyle = useAnimatedStyle(() => ({ opacity: smooth(intro.value) * staying(page.value, leave.value) }));
    const introStyle = useAnimatedStyle(() => ({ opacity: smooth(intro.value) }));

    // Side by side: the mock-up's 960 x 540 TV layout, stretched to the window.
    const sx = width / 960;
    const sy = height / 540;
    const left = Math.max(48 * sx, insets.left + 16);
    // The picture's unit, as filmLayout has it (FilmStory.kt).
    const unit = side ? 206 * Math.min(sx, sy) : 150 * clamp(Math.min((width - 90) / 300, (artHeight - 40) / 330), 0.1, 1.6);

    const next = (
        <Button
            label={late ? (granted ? 'Get Started' : 'Allow access') : 'Next'}
            onPress={onNext} variant="primary" size="lg" preferFocus
            style={IS_TV ? styles.tvNext : styles.half}
        />
    );
    const skip = <Button label="Skip" onPress={onSkip} size="lg" style={IS_TV ? styles.tvSkip : styles.half} />;
    const indicator = (
        <View style={styles.indicator} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {PAGES.map((p, i) => <Dot key={p.title} index={i} page={page} color={colors.text} />)}
        </View>
    );

    return (
        <GestureDetector gesture={swipe}>
            <View style={[styles.root, { backgroundColor: colors.background }]}>
                {!calm && Number(Platform.Version) >= 31 && <SolidLogo gone={ready} color={colors.text} unit={unit} />}
                <FilmDots
                    ref={art} fade={artStyle}
                    light={!dark} calm={calm} tv={IS_TV} side={side} artHeight={artHeight} topInset={insets.top}
                    onReady={e => {
                        setReady(true);
                        NativeModules.SplashModule?.hide();
                        if (!e.nativeEvent.drawn) { skipOpening(); }
                    }}
                    onOpened={() => setIntroDone(true)}
                    onAct={e => setAct(e.nativeEvent.act)}
                />
                <View style={side
                    ? [styles.column, { left, width: 380 * sx - left }]
                    : [styles.stack, { paddingBottom: Math.max(36, insets.bottom + 16) }]}>
                    {/* Upright: what's left above the words is the picture's. It gives way before the words scroll. */}
                    {!side && (
                        <View
                            style={[styles.artSpace, { minHeight: Math.min(160, height * 0.2) }]}
                            onLayout={e => setArtHeight(e.nativeEvent.layout.height)}
                        />
                    )}
                    <View style={side ? [styles.sideWords, { height: 330 * sy, paddingTop: insets.top, marginBottom: 32 * sy }] : styles.words}>
                        {/* For very large fonts on a small phone. Never a stop for the remote. */}
                        <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} focusable={false}>
                            <Animated.View style={[styles.pages, !side && styles.pagesTall, introStyle]}>
                                {PAGES.map((p, i) => (
                                    <Words key={p.title} index={i} page={page} leave={leave} shown={shown === i}>
                                        <Text accessibilityRole="header" style={[type.title, { color: colors.text }]}>{p.title}</Text>
                                        {!!p.body && <Text style={[type.body, { color: colors.textSecondary }]}>{p.body}</Text>}
                                        {p.acts?.map((line, j) => (
                                            <Text
                                                key={line}
                                                style={[type.row, { color: colors.text }, !calm && j !== act && styles.dim]}
                                            >
                                                {line}
                                            </Text>
                                        ))}
                                        {i === 3 && !granted && <Text style={[type.caption, styles.permission, { color: colors.textSecondary }]}>{PERMISSION_LINE}</Text>}
                                    </Words>
                                ))}
                            </Animated.View>
                        </ScrollView>
                    </View>
                    <Animated.View style={[side ? { gap: 32 * Math.min(sx, sy) } : styles.bar, barStyle]}>
                        {!IS_TV && indicator}
                        <View style={[styles.buttons, IS_TV && styles.tvButtons]}>
                            {IS_TV ? <>{next}{skip}</> : <>{skip}{next}</>}
                        </View>
                        {IS_TV && indicator}
                    </Animated.View>
                </View>
                {/* A tap during the opening only reveals. On TV the focused button does that itself. */}
                {!IS_TV && !opened && <Pressable style={StyleSheet.absoluteFill} onPress={skipOpening} accessible={false} />}
            </View>
        </GestureDetector>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, overflow: 'hidden' },
    logo: { alignItems: 'center', justifyContent: 'center' },
    stack: { flex: 1 },
    column: { position: 'absolute', top: 0, bottom: 0 },
    artSpace: { flex: 1 },
    words: { flexShrink: 1, paddingTop: 10, marginBottom: 20 },
    sideWords: { justifyContent: 'flex-end' },
    scroll: { flexGrow: 0 },
    // Every page sits in the same place (each takes the full width, then gives it back), so the block is
    // as tall as the tallest page at any font size, and the words end just above the buttons on each.
    pages: { flexDirection: 'row' },
    // The side margin is inside the scroll view, which would cut the sliding words at its edge.
    pagesTall: { minHeight: 130, marginHorizontal: 24 },
    page: { width: '100%', marginRight: '-100%', gap: 8, justifyContent: 'flex-end' },
    dim: { opacity: 0.5 },
    permission: { marginTop: 4 },
    bar: { gap: 20, paddingHorizontal: 24 },
    indicator: { flexDirection: 'row', gap: 6, height: 8 },
    dot: { height: 8, borderRadius: 4 },
    buttons: { flexDirection: 'row', gap: 10 },
    tvButtons: { gap: 16 },
    half: { flex: 1 },
    tvNext: { width: 176 },
    tvSkip: { width: 120 },
});

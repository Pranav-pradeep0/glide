import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import PagerView, {
    PageScrollStateChangedNativeEvent,
    PagerViewOnPageScrollEvent,
    PagerViewOnPageScrollEventData,
    PagerViewOnPageSelectedEvent,
} from 'react-native-pager-view';
import Animated, { SharedValue, useEvent } from 'react-native-reanimated';
import { IS_TV } from '@/utils/tv';

const AnimatedPagerView = Animated.createAnimatedComponent(PagerView);

interface PagerProps {
    /** The page shown. Changing it moves the pager there (a chip or segment tap). */
    index: number;
    /** A swipe settled on another page. */
    onIndexChange: (index: number) => void;
    /** One render function per page. A page and its neighbours are built while the pager is at rest. */
    pages: (() => React.ReactNode)[];
    /** Fractional page under the finger (1.5 is halfway from the second to the third), for an indicator to follow. */
    position?: SharedValue<number>;
    scrollEnabled?: boolean;
}

/** Swipeable sub-tabs. Pages stay mounted once built, so each keeps its scroll position. */
export function Pager({ index, onIndexChange, pages, position, scrollEnabled = true }: PagerProps) {
    const ref = useRef<PagerView>(null);
    // The page the native pager is on, or on its way to.
    const current = useRef(index);
    const [built, setBuilt] = useState(() => new Set([index]));
    const build = useCallback((...pageIndexes: number[]) => {
        setBuilt(prev => (pageIndexes.every(i => prev.has(i)) ? prev : new Set([...prev, ...pageIndexes])));
    }, []);

    // A page settled on, waiting to be reported until the pager is at rest.
    const settled = useRef<number | null>(null);
    // React work mid-swipe (a page mounting, the screen re-rendering for a new tab) lays the
    // pages out again under the native pager, which can leave it stuck between two pages.
    // So neighbours are built and the new page reported only once it is at rest.
    const neighbours = useCallback((page: number) => [page - 1, page, page + 1].filter(i => i >= 0 && i < pages.length), [pages.length]);
    useEffect(() => {
        const id = requestIdleCallback(() => build(...neighbours(current.current)));
        return () => cancelIdleCallback(id);
    }, [build, neighbours]);

    useEffect(() => {
        if (index === current.current) { return; }
        build(index);
        // A neighbour slides in; a page further off is jumped to, so the ones between aren't built just to fly past.
        if (Math.abs(index - current.current) === 1) {
            ref.current?.setPage(index);
        } else {
            ref.current?.setPageWithoutAnimation(index);
        }
        current.current = index;
        if (IS_TV && position) { position.value = index; }
    }, [index, build, position]);

    const onPageScroll = useEvent<PagerViewOnPageScrollEventData>(e => {
        'worklet';
        if (position) { position.value = e.position + e.offset; }
    }, ['onPageScroll']);

    // TV: nothing to swipe, and the native pager's inner list takes the D-pad's focus while
    // drawing none (Down from the tabs went nowhere). Plain views, the other pages hidden.
    if (IS_TV) {
        return (
            <View style={styles.pager}>
                {pages.map((render, i) => built.has(i) && (
                    <View key={i} style={[styles.pager, i !== index && styles.hidden]}>{render()}</View>
                ))}
            </View>
        );
    }

    return (
        <AnimatedPagerView
            ref={ref}
            style={styles.pager}
            initialPage={index}
            scrollEnabled={scrollEnabled}
            onPageScroll={onPageScroll as unknown as (e: PagerViewOnPageScrollEvent) => void}
            onPageScrollStateChanged={(e: PageScrollStateChangedNativeEvent) => {
                if (e.nativeEvent.pageScrollState !== 'idle') { return; }
                build(...neighbours(current.current));
                const page = settled.current;
                settled.current = null;
                if (page !== null) { onIndexChange(page); }
            }}
            onPageSelected={(e: PagerViewOnPageSelectedEvent) => {
                current.current = e.nativeEvent.position;
                settled.current = e.nativeEvent.position;
            }}
        >
            {pages.map((render, i) => (
                <View key={i} style={styles.pager} collapsable={false}>
                    {built.has(i) && render()}
                </View>
            ))}
        </AnimatedPagerView>
    );
}

const styles = StyleSheet.create({
    pager: { flex: 1 },
    hidden: { display: 'none' },
});

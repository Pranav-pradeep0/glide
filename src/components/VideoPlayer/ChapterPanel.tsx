// components/VideoPlayer/ChapterPanel.tsx
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, Image, type ScrollViewInstance } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle, runOnJS } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { joinMeta } from '@/components/VideoRow';
import { useThumbnail } from '@/hooks/useThumbnails';
import { metrics, playerTheme, TV_SCALE } from '@/theme/theme';
import { chapterIndexAt, type Chapter } from '@/utils/chapters';
import { PANEL_PICTURE, PANEL_ROW_BLEED, PanelRow } from './PanelRow';
import { SidePanel } from './SidePanel';

const { colors } = playerTheme;

/** About a row's height (picture and padding), so opening can scroll to the playing chapter without measuring. */
const ROW_HEIGHT = 50 * TV_SCALE + 22;

interface ChapterPanelProps {
    visible: boolean;
    chapters: Chapter[];
    /** Highlighting reads this on the UI thread, so progress never renders the screen. */
    currentTime: SharedValue<number>;
    /** Seconds; the last chapter runs to here. */
    duration: number;
    /** A local file gets a frame per row; streams pass nothing (a frame would fetch the film). */
    thumbnailPath?: string;
    onClose: () => void;
    onBack?: () => void;
    onSeek: (seconds: number) => void;
    formatTime: (seconds: number) => string;
}

/** "1 min 40 s", "40 s". */
export function spanLabel(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    const m = Math.floor(s / 60);
    return m > 0 ? (s % 60 ? `${m} min ${s % 60} s` : `${m} min`) : `${s} s`;
}

/** How far into the playing chapter, as a bar along the picture's foot. */
function ChapterBar({ from, to, currentTime }: { from: number; to: number; currentTime: SharedValue<number> }) {
    const fill = useAnimatedStyle(() => ({ width: `${Math.min(1, Math.max(0, (currentTime.value - from) / Math.max(1, to - from))) * 100}%` }));
    return <View style={styles.bar}><Animated.View style={[styles.barFill, fill]} /></View>;
}

const ChapterRow = memo<{
    chapter: Chapter;
    end: number;
    index: number;
    isActive: boolean;
    thumbnailPath?: string;
    currentTime: SharedValue<number>;
    onSelect: (seconds: number) => void;
    formatTime: (seconds: number) => string;
}>(({ chapter, end, index, isActive, thumbnailPath, currentTime, onSelect, formatTime }) => {
    // A second in: chapters often open on a black frame.
    const { thumbnail } = useThumbnail(thumbnailPath, Math.round(chapter.start * 1000) + 1000);
    const time = formatTime(chapter.start);
    const length = end > chapter.start ? spanLabel(end - chapter.start) : undefined;
    // Board 2c: the picture at the left (a local file); a stream has none, so its time takes the column.
    const picture = thumbnailPath !== undefined ? (
        <View style={PANEL_PICTURE}>
            {!!thumbnail && <Image source={{ uri: thumbnail }} style={StyleSheet.absoluteFill} />}
            {isActive && <ChapterBar from={chapter.start} to={end} currentTime={currentTime} />}
        </View>
    ) : undefined;
    return (
        <PanelRow
            picture={picture}
            lead={picture ? undefined : time}
            leadKind="time"
            title={chapter.title}
            sub={picture ? joinMeta(time, length) : length}
            right={isActive ? 'Playing' : undefined}
            rightOn
            divider={index > 0}
            preferFocus={isActive}
            onPress={() => onSelect(chapter.start)}
            accessibilityLabel={`Chapter ${index + 1}, ${chapter.title}, ${time}`}
        />
    );
});

ChapterRow.displayName = 'ChapterRow';

export const ChapterPanel: React.FC<ChapterPanelProps> = memo(({
    visible, chapters, currentTime, duration, thumbnailPath, onClose, onBack, onSeek, formatTime,
}) => {
    // Only crossing into another chapter renders, and only while the panel is open.
    const [activeIndex, setActiveIndex] = useState(-1);
    useAnimatedReaction(
        () => (visible ? chapterIndexAt(chapters, currentTime.value) : -1),
        (index, previous) => {
            if (index !== previous) {runOnJS(setActiveIndex)(index);}
        }, [visible, chapters]);

    // Rows (and their frame requests) wait for the first open, then stay.
    const [opened, setOpened] = useState(visible);
    if (visible && !opened) { setOpened(true); }

    // Open on the playing chapter, one row of context above it.
    const scrollRef = useRef<ScrollViewInstance>(null);
    useEffect(() => {
        if (!visible) {return;}
        const index = chapterIndexAt(chapters, currentTime.value);
        scrollRef.current?.scrollTo({ y: Math.max(0, (index - 1) * ROW_HEIGHT), animated: false });
    }, [visible, chapters, currentTime]);

    const handleSelect = useCallback((seconds: number) => {
        onSeek(seconds);
        onClose();
    }, [onSeek, onClose]);

    return (
        <SidePanel visible={visible} title={`Chapters · ${chapters.length}`} onClose={onClose} onBack={onBack}>
            <ScrollView
                ref={scrollRef}
                style={styles.scrollView}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                {opened && chapters.map((chapter, i) => (
                    <ChapterRow
                        key={`${chapter.start}`}
                        chapter={chapter}
                        end={chapters[i + 1]?.start ?? duration}
                        index={i}
                        currentTime={currentTime}
                        isActive={i === activeIndex}
                        thumbnailPath={thumbnailPath}
                        onSelect={handleSelect}
                        formatTime={formatTime}
                    />
                ))}
            </ScrollView>
        </SidePanel>
    );
});

ChapterPanel.displayName = 'ChapterPanel';

const styles = StyleSheet.create({
    // Reaches 12 into the panel's padding: rows line up with the title, their rounded edges unclipped.
    scrollView: { flex: 1, marginHorizontal: -PANEL_ROW_BLEED },
    scrollContent: { paddingBottom: metrics.space.xl, paddingHorizontal: PANEL_ROW_BLEED },
    bar: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.3)' },
    barFill: { height: 3, backgroundColor: colors.text },
});

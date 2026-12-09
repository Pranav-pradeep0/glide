// components/VideoPlayer/BookmarkPanel.tsx
import React, { useMemo, memo, useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useAnimatedReaction, runOnJS } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { VideoBookmark } from '@/types';
import { findActiveBookmarkId } from '@/hooks/video-player/types';
import { Button, IconButton } from '@/components/ui';
import { metrics, playerTheme, type } from '@/theme/theme';
import { PANEL_ROW_BLEED, PanelRow } from './PanelRow';
import { SidePanel } from './SidePanel';

/** "today", "yesterday", "2 days ago": calendar days, as the board says it. */
export function savedWhen(at: number, now = Date.now()): string {
    const day = (t: number) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000; };
    const days = Math.round(day(now) - day(at));
    return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

const { colors } = playerTheme;

interface BookmarkPanelProps {
    visible: boolean;
    bookmarks: VideoBookmark[];
    /** Highlighting reads this on the UI thread, so progress never renders the screen. */
    currentTime: SharedValue<number>;
    onClose: () => void;
    onBack?: () => void;
    onSelectBookmark: (timestamp: number) => void;
    onDeleteBookmark: (bookmarkId: string) => void;
    /** Saves the current moment; the panel stays open so the new bookmark shows up. */
    onAddBookmark: () => void;
    formatTime: (seconds: number) => string;
}

const BookmarkItem = memo<{
    bookmark: VideoBookmark;
    isActive: boolean;
    divider: boolean;
    onSelect: (timestamp: number) => void;
    onDelete: (bookmarkId: string) => void;
    formatTime: (seconds: number) => string;
}>(({ bookmark, isActive, divider, onSelect, onDelete, formatTime }) => {
    const handleSelect = useCallback(() => {
        onSelect(bookmark.timestamp);
    }, [bookmark.timestamp, onSelect]);

    const handleDelete = useCallback(() => {
        onDelete(bookmark.id);
    }, [bookmark.id, onDelete]);

    const time = formatTime(bookmark.timestamp);

    // Board 2c: the time in the left column, the name over when it was saved. Delete stays at the right.
    return (
        <View style={styles.row}>
            <View style={styles.flex}>
                <PanelRow
                    lead={time}
                    leadKind="time"
                    title={bookmark.label}
                    sub={`Saved ${savedWhen(bookmark.createdAt)}`}
                    divider={divider}
                    preferFocus={isActive}
                    onPress={handleSelect}
                    accessibilityLabel={bookmark.label ? `Jump to ${time}, ${bookmark.label}` : `Jump to ${time}`}
                />
            </View>
            <IconButton
                icon="trash-2"
                iconSize={16}
                color={colors.textSecondary}
                onPress={handleDelete}
                accessibilityLabel={`Delete bookmark at ${time}`}
                onPlayer
                style={styles.delete}
            />
        </View>
    );
}, (prevProps, nextProps) => {
    return (
        prevProps.bookmark.id === nextProps.bookmark.id &&
        prevProps.bookmark.timestamp === nextProps.bookmark.timestamp &&
        prevProps.bookmark.label === nextProps.bookmark.label &&
        prevProps.isActive === nextProps.isActive &&
        prevProps.divider === nextProps.divider &&
        prevProps.onSelect === nextProps.onSelect &&
        prevProps.onDelete === nextProps.onDelete
    );
});

BookmarkItem.displayName = 'BookmarkItem';

export const BookmarkPanel: React.FC<BookmarkPanelProps> = memo(({
    visible,
    bookmarks,
    currentTime,
    onClose,
    onBack,
    onSelectBookmark,
    onDeleteBookmark,
    onAddBookmark,
    formatTime,
}) => {
    const sortedBookmarks = useMemo(() => {
        return [...bookmarks].sort((a, b) => a.timestamp - b.timestamp);
    }, [bookmarks]);

    // Highlight the bookmark the playhead is sitting on. The comparison runs on the UI
    // thread against every frame's position, but only crossing into or out of a
    // bookmark's window renders anything, and only while the panel is open.
    const [activeBookmarkId, setActiveBookmarkId] = useState<string | null>(null);
    const timeline = useMemo(
        () => sortedBookmarks.map((bookmark) => ({ id: bookmark.id, timestamp: bookmark.timestamp })),
        [sortedBookmarks]
    );

    useAnimatedReaction(
        () => (visible ? findActiveBookmarkId(timeline, currentTime.value) : null),
        (id, previous) => {
            if (id !== previous) {
                runOnJS(setActiveBookmarkId)(id);
            }
        });

    const handleSelectAndClose = useCallback((timestamp: number) => {
        onSelectBookmark(timestamp);
        onClose();
    }, [onSelectBookmark, onClose]);

    const count = sortedBookmarks.length;

    return (
        <SidePanel visible={visible} title={count > 0 ? `Bookmarks · ${count}` : 'Bookmarks'} onClose={onClose} onBack={onBack}>
            <ScrollView
                style={styles.scrollView}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
                removeClippedSubviews={true}
            >
                {count === 0 ? (
                    <View style={styles.emptyState}>
                        <Text style={styles.emptyText}>No bookmarks yet</Text>
                        <Text style={styles.emptySubtext}>Save moments to jump back to them later.</Text>
                        <Button label="Add bookmark here" icon="bookmark" variant="primary" onPress={onAddBookmark} onPlayer style={styles.emptyButton} />
                    </View>
                ) : (
                    <>
                    {sortedBookmarks.map((bookmark, i) => (
                        <BookmarkItem
                            key={bookmark.id}
                            bookmark={bookmark}
                            isActive={bookmark.id === activeBookmarkId}
                            divider={i > 0}
                            onSelect={handleSelectAndClose}
                            onDelete={onDeleteBookmark}
                            formatTime={formatTime}
                        />
                    ))}
                    <Text style={styles.hint}>Add one from the bookmark button in the top bar.</Text>
                    </>
                )}
            </ScrollView>
        </SidePanel>
    );
}, (prevProps, nextProps) => {
    // Optimize re-renders - only update when necessary
    if (prevProps.visible !== nextProps.visible) {return false;}
    // Reference, not length: editing a bookmark's timestamp must re-render too.
    if (prevProps.bookmarks !== nextProps.bookmarks) {return false;}
    if (prevProps.onSelectBookmark !== nextProps.onSelectBookmark) {return false;}
    if (prevProps.onDeleteBookmark !== nextProps.onDeleteBookmark) {return false;}
    if (prevProps.onBack !== nextProps.onBack) {return false;}
    // currentTime is a SharedValue with a stable identity; highlighting is handled inside.
    return true;
});

BookmarkPanel.displayName = 'BookmarkPanel';

const styles = StyleSheet.create({
    // Reaches 12 into the panel's padding: rows line up with the title, their rounded edges unclipped.
    scrollView: { flex: 1, marginHorizontal: -PANEL_ROW_BLEED },
    scrollContent: { paddingBottom: metrics.space.xl, paddingHorizontal: PANEL_ROW_BLEED },
    flex: { flex: 1 },
    hint: { ...type.caption, color: colors.textTertiary, marginTop: metrics.space.sm },
    emptyState: { alignItems: 'center', paddingVertical: 64, paddingHorizontal: metrics.space.xl, gap: 6 },
    emptyText: { ...type.heading, color: colors.text },
    emptyButton: { marginTop: metrics.space.lg },
    emptySubtext: { ...type.body, color: colors.textSecondary, textAlign: 'center' },
    row: { flexDirection: 'row', alignItems: 'center' },
    delete: { marginLeft: metrics.space.xs },
});

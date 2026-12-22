// src/screens/SearchScreen.tsx
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
    View,
    TextInput,
    type TextInputInstance,
    StyleSheet,
    RefreshControl,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import Feather from '@react-native-vector-icons/feather';

import { useTheme } from '@/hooks/useTheme';
import { useVideoSearch } from '@/hooks/useVideoSearch';
import { usePermissionStore } from '@/store/permissionStore';
import { useVideoIndexStore } from '@/store/videoIndexStore';
import { PartialAccessBanner, PermissionGate } from '@/components/PermissionGate';
import { NavigationService } from '@/services/NavigationService';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';
import { VideoFile, RootStackParamList } from '@/types';
import { formatFileSize } from '@/utils/formatUtils';
import { Loader } from '@/components/Loader';
import { metrics, type } from '@/theme/theme';
import { VideoOptionsBottomSheet } from '@/components/VideoOptionsBottomSheet';
import { focusColors, IconButton } from '@/components/ui';
import { IS_TV } from '@/utils/tv';
import {
    EmptyState, VideoCard, VideoItemCell, VideoItemComponent, VideoRow,
    deleteVideo, joinMeta, listContentStyle, shareVideo,
} from '@/components/VideoRow';
import { NothingFound, RecentSearches } from '@/components/search/SearchParts';
import { tvFocus } from '@/hooks/video-player/useTvRemote';
import { discoverShown } from '@/services/addons/discover';
import { usePref } from '@/storage/prefs';
import { rememberSearch } from '@/storage/recentSearches';
import { useAddonStore } from '@/store/addonStore';
import { ADDONS_ENABLED } from '@/utils/constants';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;
type ViewMode = 'grid' | 'list';

export default function SearchScreen() {
    const theme = useTheme();
    const navigation = useNavigation<NavigationProp>();
    const insets = useSafeAreaInsets();
    const inputRef = useRef<TextInputInstance>(null);
    const clearHistoryForPath = useVideoHistoryStore(state => state.clearVideoHistory);

    const [viewMode, setViewMode] = usePref<ViewMode>('search.viewMode', 'list');
    const [refreshing, setRefreshing] = useState(false);
    const [selectedVideo, setSelectedVideo] = useState<VideoFile | null>(null);
    const [optionsVisible, setOptionsVisible] = useState(false);
    const [fieldFocused, setFieldFocused] = useState(false);

    // Opened from a folder: only its videos.
    const folder = useRoute<RouteProp<RootStackParamList, 'Search'>>().params;
    const within = useMemo(
        () => folder && ((v: VideoFile) => (folder.bucketId ? v.bucketId === folder.bucketId : v.album === folder.albumTitle)),
        [folder],
    );
    const {
        query,
        setQuery,
        results,
        isIndexReady,
        isPending,
        searchNow,
        clearSearch,
        forceRefresh,
    } = useVideoSearch(undefined, { within });
    const typed = query.trim();
    // The words as they are when a result opens, so the rows' callback stays the same while typing.
    const typedRef = useRef(typed);
    typedRef.current = typed;
    // As the TV rail's Search decides: is there a films and shows search to offer?
    const addonSearch = useAddonStore(s => ADDONS_ENABLED && discoverShown(s));
    const searchLabel = folder ? 'Search this folder' : 'Search all videos';
    const videoAccess = usePermissionStore((s) => s.video.access);
    const initializeIndex = useVideoIndexStore((s) => s.initialize);
    const indexError = useVideoIndexStore((s) => s.indexError);

    // The index is normally built at launch; opened before that (or with access granted
    // since), build it here rather than wait on "Preparing search" for ever.
    useEffect(() => {
        if (!isIndexReady && videoAccess !== 'denied' && videoAccess !== 'unknown') {
            initializeIndex();
        }
    }, [isIndexReady, videoAccess, initializeIndex]);

    // Focus the field once the index is ready, after the screen transition. Not on TV: the
    // on-screen keyboard would cover the results.
    useEffect(() => {
        if (!IS_TV && isIndexReady && inputRef.current) {
            const timer = setTimeout(() => inputRef.current?.focus(), 300);
            return () => clearTimeout(timer);
        }
    }, [isIndexReady]);

    const handleVideoPress = useCallback((video: VideoFile) => {
        rememberSearch(typedRef.current);
        NavigationService.handleVideoNavigation(navigation, video.path, {
            videoName: video.name,
            contentUri: video.uri,
            albumName: video.album,
            bucketId: video.bucketId,
            file: { size: video.size, width: video.width, height: video.height },
        });
    }, [navigation]);

    const handleOpenOptions = useCallback((video: VideoFile) => {
        setSelectedVideo(video);
        setOptionsVisible(true);
    }, []);

    const handleDelete = () => {
        const video = selectedVideo;
        if (!video) {return;}
        // The index reloads on MediaService's change signal, so the row goes by itself.
        deleteVideo(video.name, video.uri || video.path).then((deleted) => {
            if (deleted) {clearHistoryForPath(video.path);}
        });
    };

    const handleRefresh = useCallback(async () => {
        setRefreshing(true);
        await forceRefresh();
        setRefreshing(false);
    }, [forceRefresh]);

    const grid = viewMode === 'grid';

    const renderItem = useCallback(({ item }: { item: VideoFile }) => {
        const Item: VideoItemComponent = grid ? VideoCard : VideoRow;
        return (
            <VideoItemCell grid={grid}>
                <Item
                    item={item}
                    path={item.path}
                    name={item.name}
                    meta={joinMeta(item.album, item.size > 0 && formatFileSize(item.size))}
                    duration={item.duration}
                    highlight={query}
                    onPress={handleVideoPress}
                    onMore={handleOpenOptions}
                />
            </VideoItemCell>
        );
    }, [grid, query, handleVideoPress, handleOpenOptions]);

    if (videoAccess === 'denied') {
        return (
            <View style={[styles.container, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
                <View style={[styles.bar, IS_TV && styles.barTv]}>
                    {!IS_TV && <IconButton icon="arrow-left" onPress={() => navigation.goBack()} accessibilityLabel="Back" />}
                </View>
                <PermissionGate kind="video" />
            </View>
        );
    }

    if (!isIndexReady) {
        return (
            <View style={[styles.container, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
                <View style={[styles.bar, IS_TV && styles.barTv]}>
                    {!IS_TV && <IconButton icon="arrow-left" onPress={() => navigation.goBack()} accessibilityLabel="Back" />}
                </View>
                {indexError ? (
                    <EmptyState text="Couldn't load your videos" action="Retry" onAction={initializeIndex} icon="alert-circle" />
                ) : (
                    <Loader text="Preparing search" />
                )}
            </View>
        );
    }

    return (
        <View style={[styles.container, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
            <View style={[styles.bar, IS_TV && styles.barTv]}>
                {!IS_TV && <IconButton icon="arrow-left" onPress={() => navigation.goBack()} accessibilityLabel="Back" />}
                <View style={[styles.searchField, { backgroundColor: focusColors(theme.colors, fieldFocused).fill ?? theme.colors.cardElevated }]}>
                    <Feather name="search" size={18} color={focusColors(theme.colors, fieldFocused).textSecondary} />
                    <TextInput
                        ref={inputRef}
                        autoFocus={!IS_TV}
                        onFocus={IS_TV ? () => setFieldFocused(true) : undefined}
                        onBlur={IS_TV ? () => setFieldFocused(false) : undefined}
                        style={[type.body, styles.searchInput, { color: focusColors(theme.colors, fieldFocused).text }]}
                        placeholder={searchLabel}
                        placeholderTextColor={fieldFocused ? theme.colors.onPrimaryMuted : theme.colors.textTertiary}
                        selectionColor={theme.colors.primary}
                        value={query}
                        onChangeText={setQuery}
                        onSubmitEditing={() => rememberSearch(query)}
                        autoCorrect={false}
                        autoCapitalize="none"
                        returnKeyType="search"
                        accessibilityLabel={searchLabel}
                    />
                    {query.length > 0 && (
                        <IconButton
                            icon="x"
                            iconSize={18}
                            color={theme.colors.textSecondary}
                            onPress={clearSearch}
                            accessibilityLabel="Clear search"
                        />
                    )}
                </View>
                <IconButton
                    icon={grid ? 'list' : 'grid'}
                    onPress={() => setViewMode(grid ? 'list' : 'grid')}
                    accessibilityLabel={grid ? 'Switch to list view' : 'Switch to grid view'}
                />
            </View>

            <PartialAccessBanner />
            {!typed ? (
                <RecentSearches onPick={searchNow} onLeave={() => tvFocus(inputRef)} />
            ) : results.length === 0 ? (
                // While the typing pause runs there is no answer yet, so say nothing.
                isPending ? null : (
                    <NothingFound
                        query={typed}
                        action={addonSearch ? 'Search films and shows' : undefined}
                        onAction={() => { rememberSearch(typed); navigation.navigate('DiscoverSearch', { query: typed }); }}
                    />
                )
            ) : (
                <FlashList
                    data={results}
                    renderItem={renderItem}
                    keyExtractor={(item: VideoFile) => item.path}
                    numColumns={grid ? 2 : 1}
                    key={viewMode}
                    contentContainerStyle={listContentStyle(grid, insets.bottom)}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={handleRefresh}
                            tintColor={theme.colors.primary}
                            colors={[theme.colors.primary]}
                            progressBackgroundColor={theme.colors.cardElevated}
                        />
                    }
                    showsVerticalScrollIndicator={false}
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                />
            )}

            <VideoOptionsBottomSheet
                visible={optionsVisible}
                video={selectedVideo}
                onClose={() => setOptionsVisible(false)}
                onPlay={() => selectedVideo && handleVideoPress(selectedVideo)}
                onShare={() => selectedVideo && shareVideo(selectedVideo.path)}
                onDelete={handleDelete}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    bar: {
        flexDirection: 'row',
        alignItems: 'center',
        // Phone: Back sits where the shared header (ListHeader) has it.
        paddingLeft: metrics.gutter - 12,
        paddingRight: metrics.space.sm,
        paddingTop: metrics.space.xs,
        paddingBottom: metrics.space.sm,
        gap: metrics.space.xs,
    },
    // TV overscan: clear of the screen edges.
    barTv: { paddingHorizontal: 48, paddingTop: metrics.space.sm + metrics.overscanY },
    searchField: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        height: 48,
        paddingLeft: metrics.space.lg,
        paddingRight: metrics.space.xs,
        borderRadius: metrics.radius.pill,
        gap: metrics.space.sm,
    },
    searchInput: { flex: 1, padding: 0 },
    // TV: the focus ring the shared buttons draw.
});

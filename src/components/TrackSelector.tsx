import React, { useMemo, useCallback, useState, useEffect, useRef } from 'react';
import {
    StyleSheet,
    Text,
    View,
    ActivityIndicator,
    TextInput,
    ScrollView,
    TVFocusGuideView,
    useWindowDimensions,
} from 'react-native';
import { FilenameParser } from '../utils/FilenameParser';
import Feather from '@react-native-vector-icons/feather';
import { SubtitlePickerService } from '../services/SubtitlePickerService';
import { SubtitleResult, SubtitleCue } from '../types';
import { searchAllSubtitles, downloadSubtitle } from '../utils/subdlApi';
import { SubtitleSelectionService } from '../services/SubtitleSelectionService';
import { EQUALIZER_PRESETS, EQUALIZER_BANDS } from '../config/equalizerPresets';
import { isAbortError } from '../utils/network';
import { LANGUAGES } from '../utils/languages';
import { VerticalSlider } from './VerticalSlider';
import { Button, Chip, IconButton, ListGroup, ListRow, Segmented } from './ui';
import { LineTabs } from '@/components/LineTabs';
import { PanelRow } from './VideoPlayer/PanelRow';
import { audioFormat } from '@/utils/audioFormat';
import { SidePanel } from './VideoPlayer/SidePanel';
import { TvStepper } from './ui/TvStepper';
import { useAppStore } from '../store/appStore';
import { IS_TV } from '../utils/tv';
import { languageName as addonLanguageName, type AddonSubtitleEntry } from '../services/addons/subtitles';
import { metrics, playerTheme, TV_SCALE, type as typo } from '@/theme/theme';

const { colors } = playerTheme;

type SubtitleTab = 'embedded' | 'addons' | 'external' | 'online';
type AudioTab = 'tracks' | 'effects';

// Common subtitle languages for selection
const SUBTITLE_LANGUAGES = [
    { code: 'ar', label: 'Arabic' },
    { code: 'br_pt', label: 'Brazilian Portuguese' },
    { code: 'da', label: 'Danish' },
    { code: 'nl', label: 'Dutch' },
    { code: 'en', label: 'English' },
    { code: 'fa', label: 'Farsi/Persian' },
    { code: 'fi', label: 'Finnish' },
    { code: 'fr', label: 'French' },
    { code: 'id', label: 'Indonesian' },
    { code: 'it', label: 'Italian' },
    { code: 'no', label: 'Norwegian' },
    { code: 'ro', label: 'Romanian' },
    { code: 'es', label: 'Spanish' },
    { code: 'sv', label: 'Swedish' },
    { code: 'vi', label: 'Vietnamese' },
    { code: 'sq', label: 'Albanian' },
    { code: 'az', label: 'Azerbaijani' },
    { code: 'be', label: 'Belarusian' },
    { code: 'bn', label: 'Bengali' },
    { code: 'zh_bg', label: 'Big 5 code (Chinese)' },
    { code: 'bs', label: 'Bosnian' },
    { code: 'bg', label: 'Bulgarian' },
    { code: 'bg_en', label: 'Bulgarian_English' },
    { code: 'my', label: 'Burmese' },
    { code: 'ca', label: 'Catalan' },
    { code: 'zh', label: 'Chinese BG code' },
    { code: 'hr', label: 'Croatian' },
    { code: 'cs', label: 'Czech' },
    { code: 'nl_en', label: 'Dutch_English' },
    { code: 'en_de', label: 'English_German' },
    { code: 'eo', label: 'Esperanto' },
    { code: 'et', label: 'Estonian' },
    { code: 'ka', label: 'Georgian' },
    { code: 'de', label: 'German' },
    { code: 'el', label: 'Greek' },
    { code: 'kl', label: 'Greenlandic' },
    { code: 'he', label: 'Hebrew' },
    { code: 'hi', label: 'Hindi' },
    { code: 'hu', label: 'Hungarian' },
    { code: 'hu_en', label: 'Hungarian_English' },
    { code: 'is', label: 'Icelandic' },
    { code: 'ja', label: 'Japanese' },
    { code: 'ko', label: 'Korean' },
    { code: 'ku', label: 'Kurdish' },
    { code: 'lv', label: 'Latvian' },
    { code: 'lt', label: 'Lithuanian' },
    { code: 'mk', label: 'Macedonian' },
    { code: 'ms', label: 'Malay' },
    { code: 'ml', label: 'Malayalam' },
    { code: 'mni', label: 'Manipuri' },
    { code: 'pl', label: 'Polish' },
    { code: 'pt', label: 'Portuguese' },
    { code: 'ru', label: 'Russian' },
    { code: 'sr', label: 'Serbian' },
    { code: 'si', label: 'Sinhala' },
    { code: 'sk', label: 'Slovak' },
    { code: 'sl', label: 'Slovenian' },
    { code: 'tl', label: 'Tagalog' },
    { code: 'ta', label: 'Tamil' },
    { code: 'te', label: 'Telugu' },
    { code: 'th', label: 'Thai' },
    { code: 'tr', label: 'Turkish' },
    { code: 'uk', label: 'Ukrainian' },
    { code: 'ur', label: 'Urdu' },
];

/** 'eng' → 'English'. Unknown codes pass through; 'und' means nothing useful. */
function languageName(code?: string): string | undefined {
    const c = (code || '').trim().toLowerCase();
    if (!c || c === 'und') {return undefined;}
    return LANGUAGES.find((l) => l.aliases.includes(c))?.name ?? addonLanguageName(c);
}

interface ExternalSubtitle {
    name: string;
    path?: string;
    cues: SubtitleCue[];
    isSDH: boolean;
    source: 'file' | 'api' | 'beside' | 'opener' | 'addon';
}

interface TrackSelectorProps {
    visible: boolean;
    onClose: () => void;
    /** Back arrow in the header, for returning to the Playback panel. */
    onBack?: () => void;
    tracks: any[];
    selectedTrackIndex: number | undefined | null;
    onSelectTrack: (trackIndex: number | null) => void;
    type: 'audio' | 'subtitle';
    onLoadExternalCues?: (cues: SubtitleCue[], name: string, isSDH: boolean, source?: ExternalSubtitle['source']) => void;
    externalSubtitles?: ExternalSubtitle[];
    /** Subtitles the user's addons offer for this video: the Addons tab, shown only when there are some. */
    addonSubtitles?: AddonSubtitleEntry[];
    currentExternalName?: string;
    videoName?: string;
    imdbId?: string;
    // Equalizer Props
    equalizerEnabled?: boolean;
    equalizerPreset?: string | null;
    equalizerBands?: number[];
    onToggleEqualizer?: () => void;
    onSelectPreset?: (presetId: string) => void;
    onSetEqualizerBand?: (index: number, value: number) => void;
    onResetEqualizer?: () => void;
    volumeLeveler?: boolean;
    onToggleVolumeLeveler?: () => void;
    onOpenSyncPanel?: (type: 'audio' | 'subtitle') => void;
}

// ---------------------------------------------------------------------------

const BandSlider = React.memo<{
    label: string;
    index: number;
    value: number;
    onChange: (index: number, val: number) => void;
    height: number;
    enabled: boolean;
}>(({ label, index, value, onChange, height, enabled }) => {
    const handleChange = useCallback((val: number) => onChange(index, val), [index, onChange]);
    return (
        <View style={styles.band}>
            <VerticalSlider
                min={-12}
                max={12}
                step={1}
                value={value}
                onValueChange={handleChange}
                height={height}
                thumbColor={colors.primary}
                activeTrackColor={colors.primary}
                trackColor={colors.fillStrong}
                disabled={!enabled}
            />
            <Text style={styles.bandValue}>{value > 0 ? '+' : ''}{value}</Text>
            <Text style={styles.bandLabel}>{label}</Text>
        </View>
    );
});

const noop = () => {};
const NO_ADDON_SUBTITLES: AddonSubtitleEntry[] = [];
const SEARCH_FAILED = 'Couldn’t reach the subtitle search. Check your connection and try again.';

/** "English · Default"; undefined when there is nothing to say. */
const joinCaption = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ') || undefined;

// ---------------------------------------------------------------------------

export const TrackSelector: React.FC<TrackSelectorProps> = React.memo((props) => {
    const {
        visible,
        onClose,
        onBack,
        tracks,
        selectedTrackIndex,
        onSelectTrack,
        type,
        onLoadExternalCues,
        externalSubtitles = [],
        addonSubtitles = NO_ADDON_SUBTITLES,
        currentExternalName,
        videoName = '',
        imdbId,
        onOpenSyncPanel,
    } = props;

    const { width, height } = useWindowDimensions();
    const isLandscape = width > height;
    const subtitleFontSize = useAppStore((s) => s.settings.subtitleFontSize);
    const subtitlePosition = useAppStore((s) => s.settings.subtitlePositionLandscape);
    const updateSettings = useAppStore((s) => s.updateSettings);
    const setSubtitlePosition = useAppStore((s) => s.setSubtitlePosition);

    // ---- Memoized Values ----
    const filteredTracks = useMemo(
        () => tracks.filter((t) => t.type === type),
        [tracks, type],
    );

    // Calculate default tab once and memoize
    const defaultTab = useMemo((): SubtitleTab => {
        if (type !== 'subtitle') {return 'embedded';}

        const embeddedTracks = tracks.filter((t) => t.type === 'subtitle');

        if (currentExternalName) {return addonSubtitles.some(a => a.name === currentExternalName) ? 'addons' : 'external';}
        if (selectedTrackIndex !== null && embeddedTracks.length > 0) {return 'embedded';}
        if (embeddedTracks.length === 0 && externalSubtitles.length > 0) {return 'external';}
        if (embeddedTracks.length === 0 && addonSubtitles.length > 0) {return 'addons';}

        return 'embedded';
    }, [type, currentExternalName, selectedTrackIndex, tracks, externalSubtitles, addonSubtitles]);

    // ---- State ----
    const [activeTab, setActiveTab] = useState<SubtitleTab>(defaultTab);
    const [audioTab, setAudioTab] = useState<AudioTab>('tracks');
    // TV: the selected row takes focus when the panel opens; after the viewer switches tabs it must not (focus stays on the tab).
    const [tabbed, setTabbed] = useState(false);
    const rowPrefer = tabbed ? false : undefined;
    const [loading, setLoading] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<SubtitleResult[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [downloadingId, setDownloadingId] = useState<string | null>(null);

    const [selectedLanguage, setSelectedLanguage] = useState('en');

    // Search options: an in-sheet sub-view of the Online tab
    const [optionsOpen, setOptionsOpen] = useState(false);
    const [showSeasonEpisodeInputs, setShowSeasonEpisodeInputs] = useState(false);
    const [manualSeason, setManualSeason] = useState('');
    const [manualEpisode, setManualEpisode] = useState('');
    const [manualYear, setManualYear] = useState('');
    const [preferHI, setPreferHI] = useState(false);

    const searchTokenRef = useRef<number>(0);
    // Separate, so starting a download doesn't cancel a search and vice versa.
    const searchAbortRef = useRef<AbortController | null>(null);
    const downloadAbortRef = useRef<AbortController | null>(null);
    const hasAutoSearchedRef = useRef(false);
    /** Why the last pick, search or download failed; shown in the panel, which stays open. */
    const [notice, setNotice] = useState<string | null>(null);

    // ---- Effects ----
    useEffect(() => {
        // Cleanup any pending requests when the component unmounts
        return () => {
            searchAbortRef.current?.abort();
            downloadAbortRef.current?.abort();
        };
    }, []);

    // Reset while rendering the open (or close), not in an effect after it: an effect's
    // setStates would commit a second render as the panel starts sliding in.
    const [wasVisible, setWasVisible] = useState(visible);
    if (visible !== wasVisible) {
        setWasVisible(visible);
        setDownloadingId(null);
        if (visible) {
            setActiveTab(defaultTab);
            setAudioTab('tracks');
            setTabbed(false);
            setNotice(null);
        } else {
            setSearchQuery('');
            setIsSearching(false);
            setOptionsOpen(false);
        }
    }
    const [shownTab, setShownTab] = useState(activeTab);
    if (activeTab !== shownTab) {
        setShownTab(activeTab);
        setOptionsOpen(false);
        setNotice(null);
    }

    useEffect(() => {
        if (visible) {
            hasAutoSearchedRef.current = false;
        } else {
            // Abort anything still running when the panel closes
            searchAbortRef.current?.abort();
            searchAbortRef.current = null;
            downloadAbortRef.current?.abort();
            downloadAbortRef.current = null;
        }
    }, [visible]);

    // Auto-fetch subtitles when Online tab opens
    useEffect(() => {
        if (
            visible &&
            activeTab === 'online' &&
            (videoName || imdbId) &&
            !hasAutoSearchedRef.current &&
            !isSearching
        ) {
            hasAutoSearchedRef.current = true;

            const autoSearch = async () => {
                try {
                    setIsSearching(true);
                    setNotice(null);
                    // Cancel previous
                    searchAbortRef.current?.abort();
                    searchAbortRef.current = new AbortController();

                    if (__DEV__) {console.log('[TrackSelector] autoSearch - videoName:', videoName, 'imdbId:', imdbId, 'language:', selectedLanguage, 'prioritizeSDH: false');}
                    const result = await searchAllSubtitles(videoName, selectedLanguage, imdbId, false, searchAbortRef.current.signal);
                    const subs = result.subtitles || [];
                    if (__DEV__) {console.log('[TrackSelector] autoSearch - received', subs.length, 'subtitles');}
                    setSearchResults(subs);
                } catch (error) {
                    if (isAbortError(error)) {
                        return;
                    }
                    console.error('[TrackSelector] Auto-search error:', error);
                    setNotice(SEARCH_FAILED);
                } finally {
                    setIsSearching(false);
                }
            };

            autoSearch();
        }
    }, [visible, activeTab, videoName, imdbId, isSearching, selectedLanguage]);


    // Parse filename for defaults when videoName changes
    useEffect(() => {
        if (videoName) {
            const parsed = FilenameParser.parse(videoName);
            if (parsed.isTVShow) {
                setShowSeasonEpisodeInputs(true);
                if (parsed.season) {setManualSeason(parsed.season.toString().padStart(2, '0'));}
                if (parsed.episode) {setManualEpisode(parsed.episode.toString().padStart(2, '0'));}
            } else {
                setShowSeasonEpisodeInputs(false);
                setManualSeason('');
                setManualEpisode('');
            }
            if (!searchQuery && parsed.title) {
                setSearchQuery(parsed.title);
            }
            if (parsed.year) {
                setManualYear(parsed.year.toString());
            }
        }
    }, [videoName]);

    // ---- Handlers ----
    const handleTurnOffSubtitles = useCallback(() => {
        onSelectTrack(null);
        onClose();
    }, [onSelectTrack, onClose]);

    const handlePickFile = useCallback(async () => {
        if (!onLoadExternalCues) {return;}

        try {
            setLoading(true);
            setNotice(null);
            const result = await SubtitlePickerService.pickFromStorage();

            if (result) {
                const validation = SubtitleSelectionService.validateSDHContent(result.cues);
                onLoadExternalCues(result.cues, result.name, validation.isSDH);
                onClose();
            }
        } catch (error) {
            console.error('[TrackSelector] File pick error:', error);
            setNotice('Couldn’t read that file. Pick an .srt, .vtt or .ass subtitle.');
        } finally {
            setLoading(false);
        }
    }, [onLoadExternalCues, onClose]);

    const handleSearch = useCallback(async () => {
        const query = searchQuery.trim();
        if (!query) {return;}

        const token = Date.now();
        searchTokenRef.current = token;

        try {
            setIsSearching(true);
            setNotice(null);
            const s = manualSeason ? parseInt(manualSeason, 10) : undefined;
            const e = manualEpisode ? parseInt(manualEpisode, 10) : undefined;
            const y = manualYear ? parseInt(manualYear, 10) : undefined;

            if (__DEV__) {console.log('[TrackSelector] handleSearch - query:', query, 'language:', selectedLanguage, 'prioritizeSDH:', preferHI, 'S:', s, 'E:', e, 'Y:', y);}

            // Cancel previous
            searchAbortRef.current?.abort();
            searchAbortRef.current = new AbortController();

            const result = await searchAllSubtitles(
                query,
                selectedLanguage,
                undefined,
                preferHI,
                searchAbortRef.current.signal,
                s,
                e,
                y
            );

            if (searchTokenRef.current !== token) {return;}

            if (__DEV__) {console.log('[TrackSelector] handleSearch - received', result.subtitles?.length || 0, 'subtitles');}
            setSearchResults(result.subtitles || []);
        } catch (error) {
            if (isAbortError(error)) {
                return;
            }
            console.error('[TrackSelector] Search error:', error);
            if (searchTokenRef.current !== token) {return;}
            setSearchResults([]);
            setNotice(SEARCH_FAILED);
        } finally {
            if (searchTokenRef.current === token) {
                setIsSearching(false);
            }
        }
    }, [searchQuery, selectedLanguage, manualSeason, manualEpisode, manualYear, preferHI]);

    const handleDownloadSubtitle = useCallback(
        async (subtitle: SubtitleResult) => {
            if (!onLoadExternalCues) {return;}

            const currentId = subtitle.id;
            try {
                setDownloadingId(currentId);
                setNotice(null);
                downloadAbortRef.current?.abort();
                downloadAbortRef.current = new AbortController();
                const cues = await downloadSubtitle(
                    subtitle.downloadUrl, downloadAbortRef.current.signal,
                    parseInt(manualSeason, 10) || undefined, parseInt(manualEpisode, 10) || undefined,
                );
                if (!cues) {
                    setNotice('That subtitle came through empty or unreadable. Try another one.');
                    return;
                }

                const validation = SubtitleSelectionService.validateSDHContent(cues);
                const name = subtitle.release || subtitle.name || 'Downloaded Subtitle';

                onLoadExternalCues(cues, name, validation.isSDH);
                onClose();
            } catch (error) {
                if (isAbortError(error)) {
                    return;
                }
                console.error('[TrackSelector] Download error:', error);
                setNotice('Couldn’t download that subtitle. Check your connection and try again.');
            } finally {
                setDownloadingId((prev) => (prev === currentId ? null : prev));
            }
        },
        [onLoadExternalCues, onClose, manualSeason, manualEpisode],
    );

    // Same steps as a file from the phone: read (with the language's code page if the file isn't
    // UTF-8), parse, and the existing SDH check on the cues.
    const handleAddonSubtitle = useCallback(async (entry: AddonSubtitleEntry) => {
        if (!onLoadExternalCues) {return;}
        setDownloadingId(entry.name);
        setNotice(null);
        const picked = await SubtitlePickerService.loadFromUri(entry.url, entry.name, entry.codePage);
        setDownloadingId((prev) => (prev === entry.name ? null : prev));
        if (!picked) {
            setNotice('That subtitle came through empty or unreadable. Try another one.');
            return;
        }
        onLoadExternalCues(picked.cues, entry.name, SubtitleSelectionService.validateSDHContent(picked.cues).isSDH, 'addon');
        onClose();
    }, [onLoadExternalCues, onClose]);

    const handleLanguageChange = useCallback((langCode: string) => {
        setSelectedLanguage(langCode);
        hasAutoSearchedRef.current = false; // Reset to trigger new search
    }, []);

    const handleOptionsSearch = useCallback(() => {
        setOptionsOpen(false);
        handleSearch();
    }, [handleSearch]);

    // ---- Rows ----
    // Board 2c (the sources row layout): the language in the left column; the source or format over
    // the file name or the track's role; the chosen one ticked, bold and faintly filled; Off first.
    const trackRow = (item: any, index: number) => {
        const language = languageName(item.language);
        const lead = language ?? `Track ${index + 1}`;
        const selected = selectedTrackIndex === item.index;
        const name = item.title && item.title.toLowerCase() !== language?.toLowerCase() ? item.title : undefined;
        const title = type === 'audio' ? audioFormat(item.codec, item.channels) ?? name : name ?? language;
        const sub = joinCaption(type === 'audio' && title !== name && name, item.isDefault && 'Default');
        return (
            <PanelRow
                preferFocus={rowPrefer}
                key={item.index ?? `track-${index}`}
                lead={lead}
                title={title}
                sub={sub}
                selected={selected}
                divider={index > 0}
                onPress={() => {
                    onSelectTrack(item.index);
                    onClose();
                }}
                accessibilityLabel={joinCaption(lead, title, sub) ?? lead}
            />
        );
    };

    const externalRow = (item: ExternalSubtitle, index: number) => {
        const from = item.source === 'api' ? 'Downloaded' : item.source === 'beside' ? 'Next to the video' : item.source === 'opener' ? 'Sent with the video' : 'From your device';
        return (
            <PanelRow
                preferFocus={rowPrefer}
                key={`${item.name}-${index}`}
                title={joinCaption(item.isSDH && 'SDH', from)}
                sub={item.name}
                selected={currentExternalName === item.name}
                divider={index > 0}
                onPress={() => {
                    if (!onLoadExternalCues) {return;}
                    onLoadExternalCues(item.cues, item.name, item.isSDH);
                    onClose();
                }}
                accessibilityLabel={joinCaption(from, item.name) ?? item.name}
            />
        );
    };

    const addonRow = (item: AddonSubtitleEntry, index: number) => {
        const isLoading = downloadingId === item.name;
        const language = item.lang ? languageName(item.lang) : undefined;
        return (
            <PanelRow
                preferFocus={rowPrefer}
                key={item.name}
                lead={language}
                title={joinCaption(item.sdh && 'SDH', item.addonName)}
                sub={item.title.toLowerCase() !== language?.toLowerCase() ? item.title : undefined}
                selected={currentExternalName === item.name}
                divider={index > 0}
                // Not disabled: a disabled row can't hold focus, which fell to the Built-in tab and chose it.
                onPress={() => { if (!isLoading) { handleAddonSubtitle(item); } }}
                renderTrailing={isLoading ? (c => <ActivityIndicator size="small" color={c.text} />) : undefined}
                accessibilityLabel={item.name}
            />
        );
    };

    const onlineRow = (item: SubtitleResult, index: number) => {
        const isSDH = (item.sdhScore || 0) > 5 || item.hearingImpaired;
        const isDownloading = downloadingId === item.id;
        return (
            <PanelRow
                preferFocus={rowPrefer}
                key={item.id ?? `online-${index}`}
                lead={languageName(item.language)}
                title={item.release || item.name}
                sub={isSDH ? 'SDH' : undefined}
                divider={index > 0}
                onPress={() => { if (!isDownloading) { handleDownloadSubtitle(item); } }}
                renderTrailing={c => (isDownloading
                    ? <ActivityIndicator size="small" color={c.text} />
                    : <Feather name="download" size={18} color={c.textSecondary} />)}
                accessibilityLabel={item.release || item.name}
            />
        );
    };

    /** The rows, flat; "Best match first" over a ranked list; or a quiet line saying why there are none. */
    const group = (rows: React.ReactNode[], empty: string, ranked?: boolean) => (rows.length > 0
        ? (
            <View style={styles.rows}>
                {ranked && rows.length > 1 && <Text style={styles.section}>Best match first</Text>}
                {rows}
            </View>
        )
        : <Text style={styles.emptyText}>{empty}</Text>);

    // ---- Pieces ----
    const offGroup = type === 'subtitle' ? (
        <View style={styles.rows}>
            <PanelRow
                preferFocus={rowPrefer}
                lead="Off"
                selected={selectedTrackIndex === null && !currentExternalName}
                onPress={handleTurnOffSubtitles}
                accessibilityLabel="Off"
            />
        </View>
    ) : null;

    const canSync = (selectedTrackIndex !== null && selectedTrackIndex !== undefined) || !!currentExternalName;
    const syncGroup = canSync && onOpenSyncPanel ? (
        <ListGroup inset onPlayer style={styles.group}>
            <ListRow
                icon="clock"
                title={type === 'audio' ? 'Audio sync' : 'Subtitle timing'}
                caption={type === 'audio' ? 'Fix sound that is ahead of or behind the picture' : 'Fix subtitles that show early or late'}
                chevron
                onPress={() => {
                    onOpenSyncPanel(type);
                    onClose();
                }}
                onPlayer
            />
        </ListGroup>
    ) : null;

    // TV: size and position live here, over the video they change. Phones pinch and drag the
    // subtitle itself. Position is the subtitle's centre-offset ratio (0.38 by default, ±0.45 at
    // most) shown as height above the bottom edge, so + moves it up. TV is landscape only.
    const styleGroup = IS_TV && type === 'subtitle' ? (
        <ListGroup inset onPlayer style={styles.group}>
            <TvStepper
                title="Size"
                value={subtitleFontSize}
                min={12}
                max={40}
                step={2}
                format={(v) => `${Math.round(v)} px`}
                onChange={size => updateSettings({ subtitleFontSize: size })}
                accessibilityLabel="Subtitle size"
                onPlayer
            />
            <TvStepper
                title="Position"
                value={Math.round((0.5 - subtitlePosition) * 100)}
                min={5}
                max={95}
                step={2}
                format={(v) => `${v}% up`}
                onChange={(v) => setSubtitlePosition('landscape', (50 - v) / 100)}
                accessibilityLabel="Subtitle height"
                onPlayer
            />
        </ListGroup>
    ) : null;

    const browseGroup = (
        <ListGroup inset onPlayer style={styles.group}>
            <ListRow
                icon="folder"
                title="Browse files"
                caption="SRT, VTT, ASS or SSA"
                chevron={!loading}
                trailing={loading ? <ActivityIndicator size="small" color={colors.text} /> : undefined}
                disabled={loading}
                onPress={handlePickFile}
                onPlayer
            />
        </ListGroup>
    );

    const searchRow = (
        <View style={styles.searchRow}>
            <View style={[styles.input, styles.searchInput]}>
                <TextInput
                    style={styles.inputText}
                    placeholder="Movie or series name"
                    placeholderTextColor={colors.textTertiary}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    onSubmitEditing={handleSearch}
                    returnKeyType="search"
                    autoCapitalize="none"
                    autoCorrect={false}
                    selectionColor={colors.primary}
                />
                {searchQuery.length > 0 && (
                    <IconButton icon="x" iconSize={15} color={colors.textTertiary} onPress={() => setSearchQuery('')} accessibilityLabel="Clear search" onPlayer />
                )}
            </View>
            {isSearching ? (
                <View style={styles.searchSpinner}><ActivityIndicator size="small" color={colors.text} /></View>
            ) : (
                <IconButton icon="search" variant="filled" onPress={handleSearch} disabled={!searchQuery.trim()} accessibilityLabel="Search" onPlayer />
            )}
            <IconButton icon="sliders" variant="filled" onPress={() => setOptionsOpen(true)} accessibilityLabel="Search options" onPlayer />
        </View>
    );

    // Audio with its count (board 2c: "Tracks 4"). Subtitles' four tabs without: "Addons 20" in a
    // quarter of the bar touched the pill's edges (owner, 2026-12-10).
    const tabs = type === 'audio'
        ? [{ key: 'tracks', label: 'Tracks', n: tracks.length > 0 ? tracks.length : undefined }, { key: 'effects', label: 'Sound' }]
        : [
            { key: 'embedded', label: 'Built-in' },
            ...(addonSubtitles.length > 0 ? [{ key: 'addons', label: 'Addons' }] : []),
            { key: 'external', label: 'Files' },
            { key: 'online', label: 'Online' },
        ];
    const currentTab = type === 'audio' ? audioTab : activeTab;

    const pickTab = (key: string) => { setTabbed(true); (type === 'audio' ? setAudioTab(key as AudioTab) : setActiveTab(key as SubtitleTab)); };
    // TV: names over a short line (board "Glide TV polish", section 7). Phones keep the pill bar: easier to tap.
    const tabBar = IS_TV ? (
        // Up from the list lands on the tab last focused, not the nearest, which would switch tabs.
        <TVFocusGuideView autoFocus style={styles.tabBar}>
            {/* Audio: its Sound tab is heavy, so wait for the remote to rest on a tab (ms). */}
            <LineTabs options={tabs} value={currentTab} onChange={pickTab} rest={type === 'audio' ? 250 : 0} place="panel" inset={0} onPlayer />
        </TVFocusGuideView>
    ) : <Segmented options={tabs} value={currentTab} onChange={pickTab} onPlayer style={styles.tabBar} />;

    const renderEffects = () => {
        const enabled = !!props.equalizerEnabled;
        const preset = EQUALIZER_PRESETS.find((p) => p.id === props.equalizerPreset);
        const presetName = props.equalizerPreset === 'custom' ? 'Custom' : (preset ? preset.name : 'Flat');
        const bands = props.equalizerPreset === 'custom' || !preset ? (props.equalizerBands ?? []) : preset.values;
        return (
            <ScrollView contentContainerStyle={styles.pad} showsVerticalScrollIndicator={false}>
                <ListGroup inset onPlayer style={styles.group}>
                    <ListRow
                        title="Volume leveler"
                        caption="Action and dialogue at the same volume"
                        toggle={{ value: !!props.volumeLeveler, onChange: () => props.onToggleVolumeLeveler?.() }}
                        onPlayer
                    />
                </ListGroup>

                <ListGroup inset onPlayer style={styles.group}>
                    <ListRow
                        title="Equalizer"
                        caption={enabled ? presetName : 'Off'}
                        toggle={{ value: enabled, onChange: () => props.onToggleEqualizer?.() }}
                        onPlayer
                    />
                </ListGroup>

                <View style={styles.chipWrap}>
                    {EQUALIZER_PRESETS.map((p) => (
                        <Chip
                            key={p.id}
                            label={p.name}
                            selected={enabled && props.equalizerPreset === p.id}
                            onPress={() => props.onSelectPreset?.(p.id)}
                            onPlayer
                        />
                    ))}
                </View>

                {/* TV: the D-pad can't drag the band sliders; one − + row per band instead. */}
                {IS_TV ? (
                    <ListGroup inset onPlayer style={styles.group}>
                        {EQUALIZER_BANDS.map((band, i) => (
                            <TvStepper
                                key={band.freq}
                                title={band.label}
                                value={bands[i] || 0}
                                min={-12}
                                max={12}
                                step={1}
                                format={(v) => `${v > 0 ? '+' : ''}${v} dB`}
                                onChange={(v) => props.onSetEqualizerBand?.(i, v)}
                                disabled={!enabled}
                                accessibilityLabel={`${band.label} band`}
                                onPlayer
                            />
                        ))}
                    </ListGroup>
                ) : <View style={[styles.bandsBox, !enabled && styles.dimmed]}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bands} nestedScrollEnabled>
                        {EQUALIZER_BANDS.map((band, i) => (
                            <BandSlider
                                key={band.freq}
                                label={band.label}
                                index={i}
                                value={bands[i] || 0}
                                onChange={props.onSetEqualizerBand ?? noop}
                                height={isLandscape ? 120 : 170}
                                enabled={enabled}
                            />
                        ))}
                    </ScrollView>
                </View>}

                <Button
                    label="Reset"
                    onPress={props.onResetEqualizer ?? noop}
                    disabled={!enabled}
                    onPlayer
                    style={styles.resetButton}
                />
            </ScrollView>
        );
    };

    const renderSearchOptions = () => (
        <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={styles.label}>Name</Text>
            <View style={styles.input}>
                <TextInput
                    style={styles.inputText}
                    placeholder="Movie or series name"
                    placeholderTextColor={colors.textTertiary}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    returnKeyType="search"
                    onSubmitEditing={handleOptionsSearch}
                    autoCapitalize="none"
                    autoCorrect={false}
                    selectionColor={colors.primary}
                />
                {searchQuery.length > 0 && (
                    <IconButton icon="x" iconSize={15} color={colors.textTertiary} onPress={() => setSearchQuery('')} accessibilityLabel="Clear name" onPlayer />
                )}
            </View>

            <Text style={styles.label}>Year</Text>
            <TextInput
                style={[styles.input, styles.inputText]}
                placeholder="Any"
                placeholderTextColor={colors.textTertiary}
                value={manualYear}
                onChangeText={setManualYear}
                keyboardType="numeric"
                maxLength={4}
                selectionColor={colors.primary}
            />

            <ListGroup inset onPlayer style={styles.groupGap}>
                <ListRow
                    title="TV show"
                    toggle={{ value: showSeasonEpisodeInputs, onChange: setShowSeasonEpisodeInputs }}
                    onPlayer
                />
                <ListRow
                    title="Prefer SDH"
                    caption="Subtitles for the deaf and hard of hearing"
                    toggle={{ value: preferHI, onChange: setPreferHI }}
                    onPlayer
                />
            </ListGroup>

            {showSeasonEpisodeInputs && (
                <View style={styles.pairRow}>
                    <View style={styles.rowBody}>
                        <Text style={styles.label}>Season</Text>
                        <TextInput
                            style={[styles.input, styles.inputText]}
                            placeholder="01"
                            placeholderTextColor={colors.textTertiary}
                            value={manualSeason}
                            onChangeText={setManualSeason}
                            keyboardType="numeric"
                            maxLength={3}
                            selectionColor={colors.primary}
                        />
                    </View>
                    <View style={styles.rowBody}>
                        <Text style={styles.label}>Episode</Text>
                        <TextInput
                            style={[styles.input, styles.inputText]}
                            placeholder="01"
                            placeholderTextColor={colors.textTertiary}
                            value={manualEpisode}
                            onChangeText={setManualEpisode}
                            keyboardType="numeric"
                            maxLength={3}
                            selectionColor={colors.primary}
                        />
                    </View>
                </View>
            )}

            <Text style={styles.label}>Language</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} style={styles.chipScroll}>
                {SUBTITLE_LANGUAGES.map((lang) => (
                    <Chip
                        key={lang.code}
                        label={lang.label}
                        selected={selectedLanguage === lang.code}
                        onPress={() => handleLanguageChange(lang.code)}
                        onPlayer
                    />
                ))}
            </ScrollView>

            <Button
                label="Search"
                variant="primary"
                size="lg"
                onPress={handleOptionsSearch}
                disabled={!searchQuery.trim()}
                onPlayer
                style={styles.searchButton}
            />
        </ScrollView>
    );

    const scroll = (children: React.ReactNode) => (
        <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {children}
        </ScrollView>
    );

    const noticeText = notice ? <Text style={styles.notice} accessibilityLiveRegion="polite">{notice}</Text> : null;

    const renderContent = () => {
        if (type === 'audio') {
            if (audioTab === 'effects') {return renderEffects();}
            return scroll(<>{group(filteredTracks.map(trackRow), 'No audio tracks')}{syncGroup}</>);
        }

        switch (activeTab) {
            case 'embedded':
                return scroll(
                    <>
                        {offGroup}
                        {group(filteredTracks.map(trackRow), 'This video has no built-in subtitles')}
                        {syncGroup}
                        {styleGroup}
                    </>,
                );
            case 'addons':
                return scroll(
                    <>
                        {offGroup}
                        {noticeText}
                        {group(addonSubtitles.map(addonRow), 'Your addons have no subtitles for this video', true)}
                        {syncGroup}
                        {styleGroup}
                    </>,
                );
            case 'external':
                return scroll(
                    <>
                        {offGroup}
                        {browseGroup}
                        {noticeText}
                        {group(externalSubtitles.filter(s => s.source !== 'addon').map(externalRow), 'No subtitle files loaded yet')}
                        {syncGroup}
                        {styleGroup}
                    </>,
                );
            case 'online':
                if (optionsOpen) {return renderSearchOptions();}
                return scroll(
                    <>
                        {offGroup}
                        {searchRow}
                        {noticeText}
                        {(isSearching || notice) && searchResults.length === 0
                            ? null
                            : group(
                                searchResults.map(onlineRow),
                                searchQuery.trim() ? 'No results. Try a different name.' : 'Search by movie or series name',
                                true,
                            )}
                    </>,
                );
            default:
                return null;
        }
    };

    const inOptions = type === 'subtitle' && activeTab === 'online' && optionsOpen;

    // Build the content from the first open on, and keep it so reopening is instant and the close
    // animation still has its content.
    const [opened, setOpened] = useState(visible);
    if (visible && !opened) { setOpened(true); }

    // ---- Render ----
    return (
        <SidePanel
            visible={visible}
            title={inOptions ? 'Search options' : type === 'audio' ? 'Audio' : 'Subtitles'}
            onClose={onClose}
            onBack={inOptions ? () => setOptionsOpen(false) : onBack}
        >
            {opened && !inOptions && tabBar}

            <View style={styles.content}>{opened ? renderContent() : null}</View>
        </SidePanel>
    );
});

const styles = StyleSheet.create({
tabBar: { marginTop: metrics.space.xs, marginBottom: metrics.space.xs },    content: { flex: 1 },    pad: { paddingBottom: metrics.space.xl },    group: { marginTop: metrics.space.md },
    // The panel's body already has the gutter; the rows bleed 12 into it, so text lines up with the title.
    rows: { marginTop: metrics.space.md },
    section: { fontSize: 11 * TV_SCALE, lineHeight: 16 * TV_SCALE, fontWeight: '600', letterSpacing: 1, textTransform: 'uppercase', color: colors.textTertiary, marginBottom: 2 },    rowBody: { flex: 1, gap: 2 },

    notice: {
        ...typo.caption,
        color: colors.text,
        marginTop: metrics.space.md,
        paddingHorizontal: metrics.space.xs,
    },
    emptyText: {
        ...typo.body,
        color: colors.textSecondary,
        textAlign: 'center',
        paddingVertical: metrics.space.xxl,
        paddingHorizontal: metrics.space.xl,
    },

    searchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: metrics.space.sm,
        marginTop: metrics.space.sm,
        marginBottom: metrics.space.sm,
    },
    searchInput: { flex: 1 },
    searchSpinner: { width: metrics.touch, alignItems: 'center' },
    input: {
        flexDirection: 'row',
        alignItems: 'center',
        height: metrics.touch,
        paddingLeft: 14,
        paddingRight: 4,
        borderRadius: metrics.radius.pill,
        backgroundColor: colors.fill,
    },
    inputText: { flex: 1, ...typo.body, color: colors.text, paddingVertical: 0 },
    label: {
        ...typo.label,
        color: colors.primary,
        marginTop: metrics.space.lg,
        marginBottom: metrics.space.sm,
    },
    groupGap: { marginTop: metrics.space.lg },
    pairRow: { flexDirection: 'row', gap: metrics.space.md },
    chipScroll: { marginHorizontal: -metrics.gutter },
    chipRow: { gap: metrics.space.sm, paddingHorizontal: metrics.gutter, paddingVertical: 4 },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: metrics.space.sm, marginTop: metrics.space.md },
    searchButton: { marginTop: metrics.space.xl },

    bandsBox: {
        marginTop: metrics.space.lg,
        borderRadius: metrics.radius.lg,
        backgroundColor: colors.fill,
    },
    dimmed: { opacity: 0.4 },
    bands: { paddingHorizontal: metrics.space.sm, paddingVertical: metrics.space.md },
    band: { width: 48, alignItems: 'center', gap: 4 },
    bandValue: { ...typo.caption, color: colors.text, fontWeight: '600', fontVariant: ['tabular-nums'], marginTop: 6 },
    bandLabel: { ...typo.caption, color: colors.textTertiary },
    resetButton: { marginTop: metrics.space.md, alignSelf: 'flex-start' },
});

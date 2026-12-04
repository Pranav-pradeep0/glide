// Sources for a video (docs/addons.md S6, S6b): every addon asked at once, sources as each
// answers, filter chips, Last used, Retry per addon, "Open in another app". Shown inline under a
// film's Play (S5) and as a sheet for an episode; on TV the sheet is a panel at the right (S9).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import Feather from '@react-native-vector-icons/feather';
import { Button, Card, Chip, ListGroup, ListRow, SectionLabel, Sheet, showSnackbar } from '@/components/ui';
import { joinMeta } from '@/components/VideoRow';
import { useTheme } from '@/hooks/useTheme';
import { AddonService } from '@/services/addons/AddonService';
import { autoPick, episodeLabel, externalLink, isFilm, sheetView, type Answer } from '@/services/addons/play';
import type { LastUsed, Source } from '@/services/addons/streams';
import type { Meta, MetaPreview, Video } from '@/services/addons/types';
import { metrics, type } from '@/theme/theme';
import type { RootStackParamList } from '@/types';
import { isAbortError } from '@/utils/network';
import { IS_TV } from '@/utils/tv';

export type SheetRequest = NonNullable<RootStackParamList['Title']['sheet']>;

const videoOf = (meta: Meta | MetaPreview, videoId: string) =>
    'videos' in meta ? meta.videos.find(v => v.id === videoId) : undefined;

/**
 * Asks every addon for this video's sources while `enabled`; again when `round` changes (fresh
 * links: debrid links expire). `answers` is null until the engine names who it asks, [] when no
 * addon offers sources for it.
 */
export function useSources(meta: Meta | MetaPreview, videoId: string, metaAddonId: string | undefined, enabled: boolean, round?: number) {
    const [answers, setAnswers] = useState<Answer[] | null>(null);
    const abort = useRef<AbortController | null>(null);
    const video = videoOf(meta, videoId);

    // Answers land in the slot `onStart` made for their addon, so the order is the user's.
    const ask = useCallback((only?: string) => {
        const signal = abort.current?.signal;
        const answer = (a: Answer) => setAnswers(list => list?.map(x => (x.addonId === a.addonId ? a : x)) ?? null);
        AddonService.streams(meta.type, videoId, {
            meta,
            video,
            metaAddonId,
            only,
            onStart: asked => setAnswers(list => (only ? list : asked.map(a => ({ ...a, state: 'loading' })))),
        }, r => answer('error' in r ? { ...r, state: 'error' } : { ...r, state: 'done' }), signal).catch(e => {
            if (!isAbortError(e) && !signal?.aborted) { console.warn('[Addons] Sources failed:', e); }
        });
    }, [videoId, meta, video, metaAddonId]);

    useEffect(() => {
        if (!enabled) { return; }
        abort.current = new AbortController();
        ask();
        return () => abort.current?.abort();
    }, [ask, enabled, round]);

    const retry = useCallback((addonId: string) => {
        setAnswers(list => list?.map(x => (x.addonId === addonId ? { addonId, addonName: x.addonName, state: 'loading' } : x)) ?? null);
        ask(addonId);
    }, [ask]);
    const tryAgain = useCallback(() => {
        setAnswers(list => list?.map(x => ({ addonId: x.addonId, addonName: x.addonName, state: 'loading' })) ?? null);
        ask();
    }, [ask]);

    return { answers, video, retry, tryAgain };
}

interface ListProps {
    meta: Meta | MetaPreview;
    answers: Answer[] | null;
    last?: LastUsed;
    notice?: SheetRequest['notice'];
    onPlay: (source: Source) => void;
    onRetry: (addonId: string) => void;
    onTryAgain: () => void;
    onManage: () => void;
    /** TV: the D-pad starts on the Last used source (the sheet); inline, Play keeps it. */
    focusLast?: boolean;
}

/** The sources themselves, with every S6b state; the caller scrolls. */
export function SourceList({ meta, answers, last, notice, onPlay, onRetry, onTryAgain, onManage, focusLast }: ListProps) {
    const { colors } = useTheme();
    const [filter, setFilter] = useState<string | null>(null);
    const view = sheetView(answers ?? [], filter, last);
    const openOutside = (s: Source) => {
        const link = externalLink(s.stream, IS_TV);
        if (link) { Linking.openURL(link).catch(() => showSnackbar({ text: "Couldn't open it", tone: 'reject' })); }
    };

    return (
        <View style={styles.list}>
            {!!notice && (
                <Card style={styles.notice}>
                    <Text style={[type.row, { color: colors.text }]}>{notice === 'notReady' ? "This source isn't ready yet" : "Those sources didn't play"}</Text>
                    <Text style={[type.caption, { color: colors.textSecondary }]}>
                        {notice === 'notReady' ? 'The addon is still preparing it. Pick another or try later.' : 'Glide tried the best ones. Pick another.'}
                    </Text>
                </Card>
            )}
            {view.chips.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                    {view.chips.map(c => (
                        <Chip key={c.addonId ?? ''} label={c.label} selected={view.filter === c.addonId} onPress={() => setFilter(c.addonId)} />
                    ))}
                </ScrollView>
            )}
            {(!answers || view.status.length > 0) && (
                <ListGroup inset>
                    {!answers && <ListRow title="Asking your addons" trailing={<ActivityIndicator color={colors.primary} />} />}
                    {view.status.map(a => a.state === 'loading' ? (
                        <ListRow key={a.addonId} title={a.addonName} caption="Looking for sources" trailing={<ActivityIndicator color={colors.primary} />} />
                    ) : (
                        <ListRow
                            key={a.addonId}
                            title={`${a.addonName} didn't answer`}
                            caption="It may be down or busy."
                            trailing={<Button label="Retry" onPress={() => onRetry(a.addonId)} />}
                        />
                    ))}
                </ListGroup>
            )}
            {view.groups.map(g => (
                <View key={g.addonId}>
                    <SectionLabel title={g.addonName} />
                    <ListGroup inset>
                        {g.sources.map(s => (
                            <ListRow
                                key={s.stream.url}
                                title={s.lines[0] ?? s.quality}
                                caption={[joinMeta(s.quality, s.size, ...s.tags), s.lines[1]].filter(Boolean).join('\n')}
                                badge={s.stream.url === view.lastUrl ? 'Last used' : undefined}
                                preferFocus={focusLast && s.stream.url === view.lastUrl}
                                onPress={() => onPlay(s)}
                            />
                        ))}
                    </ListGroup>
                </View>
            ))}
            {view.external.length > 0 && (
                <View>
                    <SectionLabel title="Open in another app" />
                    <ListGroup inset>
                        {view.external.map(s => (
                            <ListRow
                                key={s.stream.externalUrl}
                                icon="external-link"
                                title={s.lines[0] ?? s.stream.name ?? 'Open'}
                                caption={s.addonName}
                                onPress={() => openOutside(s)}
                            />
                        ))}
                    </ListGroup>
                </View>
            )}
            {answers && answers.length > 0 && view.nothing && (
                <View style={styles.nothing}>
                    <Feather name="film" size={32} color={colors.textSecondary} />
                    <Text style={[type.heading, { color: colors.text }]}>No sources to play</Text>
                    <Text style={[type.body, styles.center, { color: colors.textSecondary }]}>Your addons didn't find a link Glide can play for this one.</Text>
                    <View style={styles.actions}>
                        <Button label="Manage addons" onPress={onManage} />
                        <Button label="Try again" variant="primary" preferFocus={focusLast} onPress={onTryAgain} />
                    </View>
                </View>
            )}
            {answers?.length === 0 && (
                <View style={styles.nothing}>
                    <Text style={[type.body, styles.center, { color: colors.textSecondary }]}>No addon offers sources for this.</Text>
                    <Button label="Manage addons" onPress={onManage} />
                </View>
            )}
            {view.loading && (
                <Text style={[type.caption, styles.foot, { color: colors.textTertiary }]}>Sources appear as each addon answers. Tap one any time.</Text>
            )}
            {!view.loading && !isFilm(meta) && view.groups.length > 0 && (
                <Text style={[type.caption, styles.foot, { color: colors.textTertiary }]}>Glide picks the same source for the next episode.</Text>
            )}
        </View>
    );
}

interface SheetProps {
    /** The sheet is open while this is set. */
    request?: SheetRequest;
    meta: Meta | MetaPreview;
    /** The addon whose details these are: owns a video's own sources. */
    metaAddonId?: string;
    last?: LastUsed;
    onClose: () => void;
    /** `answers`: every addon's, for the sources to fall back to. */
    onPlay: (source: Source, video?: Video, answers?: Answer[] | null) => void;
    onManage: () => void;
}

/** An episode's sources as a sheet (S6). */
export function SourceSheet({ request, ...rest }: SheetProps) {
    // The last request stays drawn while the sheet slides away.
    const [shown, setShown] = useState(request);
    if (request && request !== shown) { setShown(request); }
    return (
        <Sheet visible={!!request} onClose={rest.onClose} title="Choose a source" side>
            {shown && <SheetBody key={shown.at} request={shown} {...rest} />}
        </Sheet>
    );
}

function SheetBody({ request, meta, metaAddonId, last, onPlay, onManage }: Omit<SheetProps, 'request' | 'onClose'> & { request: SheetRequest }) {
    const { colors } = useTheme();
    const { answers, video, retry, tryAgain } = useSources(meta, request.videoId, metaAddonId, true);
    const played = useRef(false);

    // Plays without asking: the only source, or last time's on resume / next episode.
    useEffect(() => {
        if (played.current) { return; }
        const pick = autoPick(answers ?? [], last, !!request.auto && !request.notice);
        if (pick) {
            played.current = true;
            onPlay(pick, video, answers);
        }
    }, [answers, last, request, onPlay, video]);

    const what = joinMeta(meta.name, video && !isFilm(meta) && episodeLabel(video), video?.title !== meta.name && video?.title);
    return (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={2}>{what}</Text>
            <SourceList
                meta={meta}
                answers={answers}
                last={last}
                notice={request.notice}
                onPlay={s => onPlay(s, video, answers)}
                onRetry={retry}
                onTryAgain={tryAgain}
                onManage={onManage}
                focusLast
            />
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    // The sheet pads its own sides.
    body: { gap: metrics.space.md, paddingBottom: metrics.space.xl },
    list: { gap: metrics.space.md },
    notice: { gap: metrics.space.xs },
    chips: { gap: metrics.space.sm },
    nothing: { alignItems: 'center', gap: metrics.space.sm, paddingVertical: metrics.space.lg },
    center: { textAlign: 'center' },
    actions: { flexDirection: 'row', gap: metrics.space.sm, marginTop: metrics.space.sm },
    foot: { paddingHorizontal: metrics.space.xs },
});

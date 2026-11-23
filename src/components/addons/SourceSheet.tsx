// Choose a source (docs/addons.md S6, S6b): sources from every addon as each answers, filter
// chips, Last used, Retry per addon, "Open in another app". A side panel on TV is Session 7.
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

interface Props {
    /** The sheet is open while this is set. */
    request?: SheetRequest;
    meta: Meta | MetaPreview;
    /** The addon whose details these are: owns a video's own sources. */
    metaAddonId?: string;
    last?: LastUsed;
    onClose: () => void;
    onPlay: (source: Source, video?: Video) => void;
    onManage: () => void;
}

export function SourceSheet({ request, ...rest }: Props) {
    // The last request stays drawn while the sheet slides away.
    const [shown, setShown] = useState(request);
    if (request && request !== shown) { setShown(request); }
    return (
        <Sheet visible={!!request} onClose={rest.onClose} title="Choose a source">
            {shown && <SourceList key={shown.at} request={shown} {...rest} />}
        </Sheet>
    );
}

function SourceList({ request, meta, metaAddonId, last, onPlay, onManage }: Omit<Props, 'request' | 'onClose'> & { request: SheetRequest }) {
    const { colors } = useTheme();
    const video = 'videos' in meta ? meta.videos.find(v => v.id === request.videoId) : undefined;
    // null until the engine names who it asks; [] when no addon offers sources for this.
    const [answers, setAnswers] = useState<Answer[] | null>(null);
    const [filter, setFilter] = useState<string | null>(null);
    const abort = useRef<AbortController | null>(null);
    const played = useRef(false);

    // Answers land in the slot `onStart` made for their addon, so the order is the user's.
    const ask = useCallback((only?: string) => {
        const signal = abort.current?.signal;
        const answer = (a: Answer) => setAnswers(list => list?.map(x => (x.addonId === a.addonId ? a : x)) ?? null);
        AddonService.streams(meta.type, request.videoId, {
            meta,
            video,
            metaAddonId,
            only,
            onStart: asked => setAnswers(list => (only ? list : asked.map(a => ({ ...a, state: 'loading' })))),
        }, r => answer('error' in r ? { ...r, state: 'error' } : { ...r, state: 'done' }), signal).catch(e => {
            if (!isAbortError(e) && !signal?.aborted) { console.warn('[Addons] Sources failed:', e); }
        });
    }, [request.videoId, meta, video, metaAddonId]);

    useEffect(() => {
        abort.current = new AbortController();
        ask();
        return () => abort.current?.abort();
    }, [ask]);

    // Plays without asking: the only source, or last time's on resume / next episode.
    useEffect(() => {
        if (played.current) { return; }
        const pick = autoPick(answers ?? [], last, !!request.auto && !request.notice);
        if (pick) {
            played.current = true;
            onPlay(pick, video);
        }
    }, [answers, last, request, onPlay, video]);

    const retry = (addonId: string) => {
        setAnswers(list => list?.map(x => (x.addonId === addonId ? { addonId, addonName: x.addonName, state: 'loading' } : x)) ?? null);
        ask(addonId);
    };
    const tryAgain = () => {
        setAnswers(list => list?.map(x => ({ addonId: x.addonId, addonName: x.addonName, state: 'loading' })) ?? null);
        ask();
    };
    const openOutside = (s: Source) => {
        const link = externalLink(s.stream, IS_TV);
        if (link) { Linking.openURL(link).catch(() => showSnackbar({ text: "Couldn't open it", tone: 'reject' })); }
    };

    const view = sheetView(answers ?? [], filter, last);
    const what = joinMeta(meta.name, video && !isFilm(meta) && episodeLabel(video), video?.title !== meta.name && video?.title);

    return (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={2}>{what}</Text>
            {request.notice === 'notReady' && (
                <Card style={styles.notice}>
                    <Text style={[type.row, { color: colors.text }]}>This source isn't ready yet</Text>
                    <Text style={[type.caption, { color: colors.textSecondary }]}>The addon is still preparing it. Pick another or try later.</Text>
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
                            trailing={<Button label="Retry" onPress={() => retry(a.addonId)} />}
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
                                preferFocus={s.stream.url === view.lastUrl}
                                onPress={() => onPlay(s, video)}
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
                        <Button label="Try again" variant="primary" preferFocus onPress={tryAgain} />
                    </View>
                </View>
            )}
            {answers?.length === 0 && (
                <View style={styles.nothing}>
                    <Text style={[type.body, styles.center, { color: colors.textSecondary }]}>No addon offers sources for this.</Text>
                    <Button label="Manage addons" onPress={onManage} preferFocus />
                </View>
            )}
            <Text style={[type.caption, styles.foot, { color: colors.textTertiary }]}>
                {view.loading ? 'Sources appear as each addon answers. Tap one any time.'
                    : !isFilm(meta) ? 'Glide picks the same source for the next episode.' : ''}
            </Text>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    body: { gap: metrics.space.md, paddingHorizontal: metrics.gutter, paddingBottom: metrics.space.xl },
    notice: { gap: metrics.space.xs },
    chips: { gap: metrics.space.sm },
    nothing: { alignItems: 'center', gap: metrics.space.sm, paddingVertical: metrics.space.lg },
    center: { textAlign: 'center' },
    actions: { flexDirection: 'row', gap: metrics.space.sm, marginTop: metrics.space.sm },
    foot: { paddingHorizontal: metrics.space.xs },
});

// Addon details (docs/addons.md design S3): info, setup website, Remove, row switches, TV reorder.
import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, ListGroup, ListRow, SectionLabel, showDialog, showSnackbar } from '@/components/ui';
import { ListHeader } from '@/components/VideoRow';
import { AddonHeader, openWebsite } from '@/components/addons/AddAddonSheet';
import { useTheme } from '@/hooks/useTheme';
import { typeLabel } from '@/services/addons/parse';
import { capabilities } from '@/services/addons/route';
import { shownAddons, useAddonStore } from '@/store/addonStore';
import { metrics, type } from '@/theme/theme';
import type { RootStackParamList } from '@/types';
import { IS_TV } from '@/utils/tv';

export default function AddonDetailScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'AddonDetail'>) {
    const { id } = route.params;
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const all = useAddonStore(s => s.addons);
    const allowAdult = useAddonStore(s => s.allowAdult);
    const url = useAddonStore(s => s.urls[id]);
    const broken = useAddonStore(s => s.broken.includes(id));
    const shown = useMemo(() => shownAddons({ addons: all, allowAdult }), [all, allowAdult]);
    const index = shown.findIndex(a => a.id === id);
    const addon = shown[index];
    if (!addon) { return null; } // removed, or hidden by the adult switch

    const m = addon.manifest;
    const caps = capabilities(m);
    const store = useAddonStore.getState();
    const sourceTypes = m.resources.find(r => r.name === 'stream');

    const remove = () => showDialog(`Remove ${m.name}?`, 'Its rows, sources and subtitles leave Glide. You can add it again with its link.', [
        { text: 'Cancel', style: 'cancel' },
        {
            text: 'Remove',
            style: 'destructive',
            onPress: () => {
                navigation.goBack();
                store.remove(id);
                showSnackbar({ text: `Removed ${m.name}` });
            },
        },
    ]);

    return (
        <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top }]}>
            <ListHeader title="Addon" onBack={IS_TV ? undefined : navigation.goBack} />
            <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + metrics.space.xxl + metrics.overscanY }]}>
                <AddonHeader manifest={m} host={addon.host} large />
                {!!m.description && <Text style={[type.body, { color: colors.textSecondary }]}>{m.description}</Text>}

                {broken && (
                    <Card style={styles.broken}>
                        <Text style={[type.row, { color: colors.text }]}>Add it again</Text>
                        <Text style={[type.body, { color: colors.textSecondary }]}>
                            Its link can't be opened on this device, so it stays off. Paste its link again to use it.
                        </Text>
                        <Button label="Add it again" variant="primary" preferFocus onPress={() => navigation.navigate('Addons', { add: true })} />
                    </Card>
                )}

                <View style={styles.actions}>
                    {m.configurable && url && !broken && (
                        <Button label="Set up on its website" icon="external-link" onPress={() => openWebsite(url)} style={styles.flex} />
                    )}
                    <Button label="Remove" icon="trash-2" variant="destructive" onPress={remove} />
                </View>

                {/* TV has no drag: the order changes here. */}
                {IS_TV && shown.length > 1 && (
                    <>
                        <SectionLabel title={`Order: ${index + 1} of ${shown.length}`} />
                        {/* Never disabled: a disabled button would drop the D-pad focus; move() stops at the ends. */}
                        <View style={styles.actions}>
                            <Button label="Move up" icon="arrow-up" onPress={() => store.move(id, index - 1)} />
                            <Button label="Move down" icon="arrow-down" onPress={() => store.move(id, index + 1)} />
                        </View>
                    </>
                )}

                {caps.rows.length > 0 && (
                    <>
                        <SectionLabel title="Rows in Discover" />
                        <ListGroup>
                            {caps.rows.map(c => {
                                const key = `${c.type}/${c.id}`;
                                return (
                                    <ListRow
                                        key={key}
                                        title={c.name}
                                        caption={typeLabel(c.type)}
                                        toggle={{ value: !addon.hiddenRows.includes(key), onChange: on => store.setRowHidden(id, key, !on) }}
                                    />
                                );
                            })}
                        </ListGroup>
                    </>
                )}

                <SectionLabel title="What it does" />
                <ListGroup>
                    <ListRow title="Film and show info" value={caps.details ? 'Yes' : 'No'} />
                    <ListRow
                        title="Sources to play"
                        value={sourceTypes ? (sourceTypes.types ?? m.types).map(typeLabel).join(', ') : 'No'}
                    />
                    <ListRow title="Subtitles" value={caps.subtitles ? 'Yes' : 'No'} />
                </ListGroup>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    content: { paddingHorizontal: metrics.gutter, paddingTop: metrics.space.sm, gap: metrics.space.lg },
    broken: { gap: metrics.space.sm, alignItems: 'flex-start' },
    actions: { flexDirection: 'row', gap: 10 },
});

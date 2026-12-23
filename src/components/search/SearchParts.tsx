// What both search screens show around their results (board page 3, "Search").
import React, { type RefObject, useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, type TextInputInstance, View } from 'react-native';
import Feather from '@react-native-vector-icons/feather';
import { Button, focusColors, IconButton, ListGroup, Touchable } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { tvFocus } from '@/hooks/video-player/useTvRemote';
import { clearRecentSearches, forgetSearch, useRecentSearches } from '@/storage/recentSearches';
import { metrics, type } from '@/theme/theme';
import { IS_TV } from '@/utils/tv';

/** Phones scroll (the keyboard covers half the page). On a TV it all fits, and a scroll view would take focus itself. */
function Page({ children }: { children: React.ReactNode }) {
    return IS_TV ? <View style={styles.page}>{children}</View> : (
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}>
            {children}
        </ScrollView>
    );
}

/** The field is empty: the last searches, or nothing. TV: focus goes to `field` before a pressed control goes away. */
export function RecentSearches({ onPick, field }: { onPick: (query: string) => void; field: RefObject<TextInputInstance | null> }) {
    const { colors } = useTheme();
    const recent = useRecentSearches();
    // Words the app puts in a field leave its cursor at the start: typing went in front of them, and on a TV
    // Right had to pass every letter to reach the X. To the end, once the field has them (this list is gone then).
    const picked = useRef(0);
    useEffect(() => () => {
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the field as it is then
        if (picked.current) { field.current?.setSelection(picked.current, picked.current); }
    }, [field]);
    if (recent.length === 0) { return null; }
    const clear = () => { tvFocus(field); clearRecentSearches(); };
    const rows = recent.map(query => (
        <Touchable
            key={query}
            onPress={() => { tvFocus(field); picked.current = query.length; onPick(query); }}
            stateLayer={!IS_TV}
            scaleTo={IS_TV ? undefined : 1}
            accessibilityLabel={`Search ${query}`}
            style={[styles.row, IS_TV && [styles.rowTv, { backgroundColor: colors.surface }]]}
        >
            {tvFocused => {
                const c = focusColors(colors, tvFocused);
                return (
                    <>
                        <Feather name="clock" size={18} color={c.textSecondary} />
                        <Text style={[type.row, styles.rowText, { color: c.text }]} numberOfLines={1}>{query}</Text>
                        {!IS_TV && (
                            <IconButton icon="x" iconSize={18} color={colors.textSecondary} onPress={() => forgetSearch(query)} accessibilityLabel={`Remove ${query}`} />
                        )}
                    </>
                );
            }}
        </Touchable>
    ));
    return (
        <Page>
            <View style={IS_TV && styles.columnTv}>
                <View style={styles.header}>
                    <Text
                        accessibilityRole="header"
                        style={[IS_TV ? type.section : styles.label, styles.rowText, { color: IS_TV ? colors.text : colors.textTertiary }]}
                    >
                        Recent searches
                    </Text>
                    {IS_TV ? <Button label="Clear" onPress={clear} accessibilityLabel="Clear recent searches" /> : (
                        <Touchable onPress={clear} accessibilityLabel="Clear recent searches" style={styles.clear}>
                            <Text style={[type.label, styles.bold, { color: colors.text }]}>Clear</Text>
                        </Touchable>
                    )}
                </View>
                {IS_TV ? <View style={styles.rowsTv}>{rows}</View> : <ListGroup>{rows}</ListGroup>}
            </View>
        </Page>
    );
}

/** The button never takes the TV remote by itself: it would leave the search box while the viewer types. */
export function NothingFound({ query, action, onAction }: { query: string; action?: string; onAction?: () => void }) {
    const { colors } = useTheme();
    return (
        <Page>
            <View style={styles.nothing}>
                <View style={[styles.glyph, { backgroundColor: colors.fill }]}>
                    <Feather name="search" size={28} color={colors.textSecondary} />
                </View>
                <Text style={[styles.title, { color: colors.text }]}>{`Nothing found for "${query}"`}</Text>
                <Text style={[styles.hint, { color: colors.textSecondary }]}>Check the spelling or try another word.</Text>
                {action && onAction && <Button label={action} variant="primary" size="lg" onPress={onAction} style={styles.action} />}
            </View>
        </Page>
    );
}

const styles = StyleSheet.create({
    page: { paddingHorizontal: metrics.gutter, paddingBottom: metrics.space.xl },
    columnTv: { width: 400 },
    header: { flexDirection: 'row', alignItems: 'center', minHeight: metrics.touch, paddingLeft: IS_TV ? 0 : metrics.space.xs, marginBottom: IS_TV ? 6 : 0 },
    label: { fontSize: 11, lineHeight: 16, fontWeight: '600', letterSpacing: 1, textTransform: 'uppercase' },
    clear: { height: metrics.touch, minWidth: metrics.touch, paddingHorizontal: metrics.space.sm, alignItems: 'flex-end', justifyContent: 'center' },
    bold: { fontWeight: '600' },
    row: { flexDirection: 'row', alignItems: 'center', gap: metrics.space.md, minHeight: 56, paddingLeft: metrics.space.lg, paddingRight: metrics.space.xs },
    rowTv: { minHeight: 44, paddingRight: metrics.space.lg, borderRadius: metrics.radius.md },
    rowsTv: { gap: 6 },
    rowText: { flex: 1 },
    nothing: { alignItems: 'center', paddingTop: IS_TV ? 84 : 72, gap: 10 },
    glyph: { width: 72, height: 72, borderRadius: metrics.radius.pill, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
    title: { fontSize: IS_TV ? 28 : 20, lineHeight: IS_TV ? 34 : 26, fontWeight: '600', textAlign: 'center' },
    hint: { fontSize: IS_TV ? 18 : 15, lineHeight: IS_TV ? 26 : 21, textAlign: 'center' },
    action: { marginTop: metrics.space.lg },
});

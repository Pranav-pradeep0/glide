// TV focus without an outline (docs/ux-overhaul.md §12.8): pure parts, so jest can check them.
import type { ColorScheme } from '@/theme/colors';

/**
 * How a focused touchable shows it on a TV (the player too).
 *  - fill: solid accent (white on dark) with dark text, a slight grow and a soft shadow.
 *  - picture: a poster or still grows a fifth; the rest of its PictureRow dims to 45% (board "Squircle, 60").
 *  - none: it draws its own focused look (the side rail).
 */
export type TvFocusStyle = 'fill' | 'picture' | 'none';

/** Fill and text colours for something that may hold the TV focus: the accent and its text when focused. */
export function focusColors(colors: ColorScheme, focused: boolean) {
    return focused
        ? { fill: colors.primary, text: colors.onPrimary, textSecondary: colors.onPrimaryMuted }
        : { fill: undefined, text: colors.text, textSecondary: colors.textSecondary };
}

/** A picture's opacity in its row: 45% while another picture of the row has focus. `focusedId` is '' for none. */
export function pictureOpacity(focusedId: string, id: string): number {
    'worklet';
    return focusedId !== '' && focusedId !== id ? 0.45 : 1;
}

/** How much a focused TV touchable grows. Rows (stateLayer) and `scaleTo` 1 stay put: they span their list and would be clipped. */
export function tvGrow(style: TvFocusStyle, { stateLayer, scaleTo, lessMotion }: { stateLayer: boolean; scaleTo: number; lessMotion: boolean }): number {
    if (lessMotion) { return 1; }
    if (style === 'picture') { return 1.2; }
    return style === 'fill' && !stateLayer && scaleTo !== 1 ? 1.06 : 1;
}

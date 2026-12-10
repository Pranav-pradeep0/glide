// TV focus without an outline (docs/ux-overhaul.md §12.8): pure parts, so jest can check them.
import type { ColorScheme } from '@/theme/colors';

/**
 * How a focused touchable shows it on a TV (the player too).
 *  - fill: solid accent (white on dark) with dark text, a slight grow and a soft shadow.
 *  - picture: a poster or still grows 12%; while one has focus, the pictures of every PictureRow
 *    darken under a black layer (board 3, "TV Discover like the phone", the darker frame).
 *  - none: it draws its own focused look (the side rail).
 */
export type TvFocusStyle = 'fill' | 'picture' | 'none';

/** Fill and text colours for something that may hold the TV focus: the accent and its text when focused. */
export function focusColors(colors: ColorScheme, focused: boolean) {
    return focused
        ? { fill: colors.primary, text: colors.onPrimary, textSecondary: colors.onPrimaryMuted }
        : { fill: undefined, text: colors.text, textSecondary: colors.textSecondary };
}

/** How dark the black layer over a picture is: 58% while another picture has focus. `focusedId` is '' for none. */
export function pictureShade(focusedId: string, id: string): number {
    'worklet';
    return focusedId !== '' && focusedId !== id ? 0.58 : 0;
}

/** How much a focused TV touchable grows. Pictures 12%, buttons 6%. Rows (stateLayer) and `scaleTo` 1 stay put: they span their list and would be clipped. */
export function tvGrow(style: TvFocusStyle, { stateLayer, scaleTo, lessMotion }: { stateLayer: boolean; scaleTo: number; lessMotion: boolean }): number {
    // Pictures keep their grow with less motion (owner, 2026-12-10): a plain scale, not animated.
    if (style === 'picture') { return 1.12; }
    if (lessMotion) { return 1; }
    return style === 'fill' && !stateLayer && scaleTo !== 1 ? 1.06 : 1;
}

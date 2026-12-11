/**
 * How the player draws a subtitle (SubtitleOverlay), in dp. One place, so the Settings
 * preview, a scaled copy of the player, cannot drift from it.
 */
export const SUBTITLE_LETTER_SPACING = 0.3;
export const SUBTITLE_LINE_HEIGHT_RATIO = 1.28;
/** Player's side margin, box padding, corner radius, max box width (share of the width inside the margins). */
export const SUBTITLE_SIDE_MARGIN = 16;
export const SUBTITLE_PAD_X = 8;
export const SUBTITLE_PAD_Y = 2;
export const SUBTITLE_RADIUS = 4;
export const SUBTITLE_MAX_WIDTH = 0.9;
/** The box is at least one line plus this tall. */
export const SUBTITLE_MIN_HEIGHT_EXTRA = 8;
/** The box centre can sit this far (share of player height) from the screen centre. */
export const SUBTITLE_MAX_OFFSET = 0.45;
export const SUBTITLE_OUTLINE_OFFSET_Y = 1;

// Worklets: the Settings preview calls these on the UI thread while the size slider moves.
export const subtitleMinHeight = (fontSize: number) => {
    'worklet';
    return Math.round(fontSize * SUBTITLE_LINE_HEIGHT_RATIO) + SUBTITLE_MIN_HEIGHT_EXTRA;
};

/** Pixel offset of the box centre below the screen centre, as the player computes it. */
export const subtitleOffsetY = (playerH: number, ratio: number) => {
    'worklet';
    return playerH * Math.max(-SUBTITLE_MAX_OFFSET, Math.min(SUBTITLE_MAX_OFFSET, ratio));
};

/**
 * The player scaled to a frame `frameW` wide: every player dp times `k` gives the preview's dp.
 * `offsetY` is the box centre below the frame centre.
 */
export function subtitlePreviewGeometry(playerW: number, playerH: number, frameW: number, ratio: number) {
    const k = frameW / playerW;
    return {
        k,
        frameH: playerH * k,
        offsetY: subtitleOffsetY(playerH, ratio) * k,
        sideMargin: SUBTITLE_SIDE_MARGIN * k,
        padX: SUBTITLE_PAD_X * k,
        padY: SUBTITLE_PAD_Y * k,
        radius: SUBTITLE_RADIUS * k,
        letterSpacing: SUBTITLE_LETTER_SPACING * k,
    };
}

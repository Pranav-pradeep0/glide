import { Platform } from 'react-native';

/**
 * Running on Android TV (the device's UI mode is television). TV-only code checks this, so
 * phones never reach it; the TV launcher entry in the manifest is what lists the app on TVs.
 */
export const IS_TV = Platform.isTV;

/**
 * nativeIDs for what sits in a list row (`Touchable` with `stateLayer`). On TV native flips a focused row's
 * colours, black to white (TvRemoteModule.look): a picture's box marked KEEP_COLOURS isn't flipped, and red
 * text marked KEEP_HUE stays red instead of turning cyan. Mark the box, not a picture that arrives later.
 */
export const KEEP_COLOURS = 'tv-keep-colours';
export const KEEP_HUE = 'tv-keep-hue';

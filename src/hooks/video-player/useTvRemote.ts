/**
 * The TV remote in the video player (TvRemoteModule, native).
 *
 * Stock React Native has no TV key events, so the Activity hands keys to the native module
 * first. The player tells it ahead of time which keys are its own (see TvKeyMode), so focus
 * moves without a round trip to JS, and only the player's keys come here. Overlays (panels,
 * modals, cards) declare themselves with useTvFocusScope: focus goes in when one opens, stays
 * inside while it is open, and returns to whatever opened it when it closes.
 *
 * Everything here is a no-op off TV.
 */

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { DeviceEventEmitter, NativeModules, findNodeHandle } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { IS_TV } from '@/utils/tv';

const { TvRemoteModule } = NativeModules;

/**
 * - off: every key is the system's.
 * - hidden: controls hidden; the D-pad is the player's (OK, arrows), nothing moves focus.
 * - focus: controls up; the D-pad moves focus within the screen, Left / Right scrub on the seek bar.
 *
 * Fast forward, rewind, next, previous, captions, audio and info are the player's in both; play / pause stays the
 * media session's, and arrives here unconsumed.
 */
type TvKeyMode = 'off' | 'hidden' | 'focus';
const MODES: Record<TvKeyMode, number> = { off: 0, hidden: 1, focus: 2 };

type TvKey =
    | 'up' | 'down' | 'left' | 'right' | 'center'
    | 'fastForward' | 'rewind' | 'next' | 'previous' | 'playPause' | 'captions' | 'audio' | 'info';

export interface TvKeyEvent {
    key: TvKey;
    action: 'down' | 'up';
    /** Auto-repeat count while held; 0 for the first press. */
    repeat: number;
    /** False: the key went on to the focus system or the media session; this is just a heads-up. */
    consumed: boolean;
}

/** One press of Left / Right, as on Google TV and YouTube. */
const TV_SEEK_SECONDS = 10;

/**
 * Where a remote seek lands after one more key event. Held, it speeds up: 1.5 s a repeat,
 * growing to 15 s after about 7 s of holding.
 * ponytail: counts repeats, so the speed follows the remote's repeat rate (~20/s); time it if remotes differ.
 */
export function tvSeekTarget(from: number, direction: 1 | -1, repeat: number, duration: number): number {
    const step = repeat === 0 ? TV_SEEK_SECONDS : Math.min(15, 1.5 + repeat * 0.1);
    return Math.max(0, Math.min(duration, from + direction * step));
}

const tagOf = (ref?: RefObject<unknown>): number => {
    const tag = ref?.current ? findNodeHandle(ref.current as any) : null;
    return tag ?? -1;
};

/** Focus this view (or the first focusable one inside it). */
export function tvFocus(ref: RefObject<unknown>) {
    if (!IS_TV) { return; }
    const tag = tagOf(ref);
    if (tag !== -1) { TvRemoteModule?.focus(tag); }
}

/** The player: focus to the prompt in front (the Resumed card, Skip intro), else Play. */
export function tvFocusHome() {
    if (IS_TV) { TvRemoteModule?.focusHome(); }
}

/** This view is its page's start: native focuses it now, or keeps it for when the page is entered (Touchable's preferFocus). */
export function tvPrefer(ref: RefObject<unknown>) {
    if (!IS_TV) { return; }
    const tag = tagOf(ref);
    if (tag !== -1) { TvRemoteModule?.prefer(tag); }
}

/**
 * While `open`, focus stays inside `ref`'s view; it starts on `focusRef` (or the first focusable
 * view inside `ref`). Give the view collapsable={false}, even with a background: without it Fabric
 * mounts its children into an ancestor, so nothing is "inside" it and focus can't be kept there.
 *
 * Only while its screen is the current one. Leaving the player from its Loading card (Cancel) kept
 * the card's scope until the player unmounted, after the screen's exit: the native side pulled
 * focus back into the departing card, then it went with the screen and the title page was left
 * with nothing focused (owner, 2026-12-10).
 */
export function useTvFocusScope(ref: RefObject<unknown>, open: boolean, focusRef?: RefObject<unknown>) {
    const current = useIsFocused();
    // A layout effect: native notes what has focus as the opener, so it must hear this before the
    // chosen row inside takes the focus (Touchable's preferFocus, an effect). It came second, so
    // closing Audio or Subtitles went "back" to that row and ended on Play.
    useLayoutEffect(() => {
        if (!IS_TV || !open || !current) { return; }
        const tag = tagOf(ref);
        if (tag === -1) { return; }
        TvRemoteModule?.pushScope(tag, tagOf(focusRef));
        return () => TvRemoteModule?.popScope(tag);
    }, [open, current, ref, focusRef]);
}

/**
 * While `shown`, `ref`'s view (a button) is the player's front: focus goes to it, and Play loses
 * the default to it. It is not a trap: the D-pad still leaves it. Newest front wins. `cardRef`:
 * the prompt's card (collapsable={false}); with the controls hidden, OK and moves inside it are
 * its own. Left out: the button alone. `boxRef`: the whole prompt, when `cardRef` isn't it; focus
 * left in it as it goes moves on at once.
 */
export function useTvFront(ref: RefObject<unknown>, shown: boolean, cardRef?: RefObject<unknown>, boxRef = cardRef) {
    useEffect(() => {
        if (!IS_TV || !shown) { return; }
        const tag = tagOf(ref);
        if (tag === -1) { return; }
        const box = tagOf(boxRef);
        TvRemoteModule?.pushFront(tag, tagOf(cardRef));
        return () => TvRemoteModule?.popFront(tag, box);
    }, [shown, ref, cardRef, boxRef]);
}

/**
 * TV: a row of posters. Down / Up into it lands on the poster last focused in it (else the first
 * shown), and Left / Right wait while the next poster isn't drawn yet (TvRemoteModule). `posters`:
 * when it changes (a recycled row showing another list), where focus was is forgotten; keep it the
 * same while the row only pages on. `top`: Up / Down into the row scrolls the page so the row's top
 * sits that many dp down (the page has scrollsChildToFocus off); -1 leaves the page alone. Give the
 * view collapsable={false}.
 */
export function useTvRow(ref: RefObject<unknown>, posters: unknown, top = -1) {
    useEffect(() => {
        if (!IS_TV) { return; }
        const tag = tagOf(ref);
        if (tag === -1) { return; }
        TvRemoteModule?.addRow(tag, top);
        return () => TvRemoteModule?.removeRow(tag);
    }, [ref, posters, top]);
}

type Dir = 'up' | 'down' | 'left' | 'right';
const DIR_BIT: Record<Dir, number> = { up: 1, down: 2, left: 4, right: 8 };
const mask = (d: Dir[]) => d.reduce((m, x) => m | DIR_BIT[x], 0);

/**
 * TV: a focus group, decided natively on the key before focus moves. `enterFrom`: directions that
 * may go in (others stay out); `trap`: directions that stay inside at its edge; focus lands on
 * `entryRef`'s view, and leaving the way it came goes back to where it was. `rail`: the side rail
 * (Back from the page opens it). `entryKey`: change it when the entry view changes. collapsable={false}.
 */
export function useTvFocusGroup(
    ref: RefObject<unknown>, entryRef: RefObject<unknown>,
    opts: { enterFrom: Dir[]; trap: Dir[]; rail?: boolean }, entryKey: unknown,
) {
    const { enterFrom, trap, rail } = opts;
    useEffect(() => {
        if (!IS_TV) { return; }
        const tag = tagOf(ref);
        if (tag === -1) { return; }
        TvRemoteModule?.addGroup(tag, tagOf(entryRef), mask(enterFrom), mask(trap), !!rail);
    }, [ref, entryRef, entryKey, enterFrom.join(), trap.join(), rail]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!IS_TV) { return; }
        const tag = tagOf(ref);
        return () => { if (tag !== -1) { TvRemoteModule?.removeGroup(tag); } };
    }, [ref]);
}

/** TV: a rail tab was chosen; focus goes into the page once it has drawn. */
export function tvEnterPage(ref: RefObject<unknown>, sameTab: boolean) {
    if (!IS_TV) { return; }
    const tag = tagOf(ref);
    if (tag !== -1) { TvRemoteModule?.enterPage(tag, sameTab); }
}

/** The screen that set the mode last owns it: a player replacing another mounts before the old one unmounts. */
let owner = 0;

interface UseTvRemoteOptions {
    mode: TvKeyMode;
    /** Focus never leaves this view. */
    screenRef: RefObject<unknown>;
    /** Left / Right here scrub instead of moving focus. */
    seekBarRef: RefObject<unknown>;
    /** Where focus starts when nothing in the screen has it. */
    homeRef: RefObject<unknown>;
    onKey: (e: TvKeyEvent) => void;
}

export function useTvRemote({ mode, screenRef, seekBarRef, homeRef, onKey }: UseTvRemoteOptions) {
    const onKeyRef = useRef(onKey);
    onKeyRef.current = onKey;
    const meRef = useRef(-1);

    // Controls showing or hiding only change the mode: no 'off' between (a prompt that came up in
    // that moment lost its focus). Off when this screen leaves or is no longer current.
    const release = () => {
        if (meRef.current !== -1 && owner === meRef.current) { TvRemoteModule?.setMode(MODES.off, -1, -1, -1); }
        meRef.current = -1;
    };
    useEffect(() => {
        if (!IS_TV) { return; }
        if (mode === 'off') { release(); return; }
        if (meRef.current === -1 || owner !== meRef.current) { meRef.current = ++owner; }
        TvRemoteModule?.setMode(MODES[mode], tagOf(screenRef), tagOf(seekBarRef), tagOf(homeRef));
    }, [mode, screenRef, seekBarRef, homeRef]);
    useEffect(() => release, []); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!IS_TV) { return; }
        const sub = DeviceEventEmitter.addListener('onTvRemoteKey', (e: TvKeyEvent) => {
            if (meRef.current === owner) { onKeyRef.current(e); }
        });
        return () => sub.remove();
    }, []);
}

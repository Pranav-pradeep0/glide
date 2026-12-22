import { useState } from 'react';
import { useVideoHistoryStore } from '@/store/videoHistoryStore';

/** The watch history while [live]; else the same value as it was then, so a save by the player doesn't redraw the page behind it. */
export function useHeldHistory(live: boolean) {
    const [held, setHeld] = useState(() => useVideoHistoryStore.getState().history);
    // Not live: the store gives back the same value whatever changes, so a save doesn't redraw the page.
    // Held only outside the selector, every pause in the player redrew it twice (~190 ms each, 2026-12-22).
    const history = useVideoHistoryStore(s => (live ? s.history : held));
    if (live && held !== history) { setHeld(history); }
    return history;
}

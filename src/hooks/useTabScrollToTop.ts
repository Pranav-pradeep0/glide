import { useRef } from 'react';
import { useScrollToTop } from '@react-navigation/native';
import { IS_TV } from '@/utils/tv';

interface OffsetList {
    scrollToOffset: (params: { offset: number; animated?: boolean }) => void;
}

const NONE = { current: null };

/**
 * Phones: tapping the already-open tab scrolls its page to the top. `list` names the list on show.
 * (FlashList's own scrollToTop jumps, so the scroll is asked for here, animated.)
 */
export function useTabScrollToTop(list: () => OffsetList | null | undefined) {
    const latest = useRef(list);
    latest.current = list;
    const target = useRef({ scrollToTop: () => latest.current()?.scrollToOffset({ offset: 0, animated: true }) });
    useScrollToTop(IS_TV ? NONE : target);
}

import { useReducedMotion } from 'react-native-reanimated';
import { LOW_MEMORY } from '@/native/GlideNative';
import { useAppStore } from '@/store/appStore';

/** The viewer asked for calm motion: the system's "remove animations" or the "Lighter animations" switch. */
export const useAskedLessMotion = () => {
    const lighter = useAppStore(s => s.settings.lighterAnimations);
    return useReducedMotion() || lighter;
};

/** Calm motion: asked for, or a low-memory device (docs/tv-low-memory.md §5). */
export const useLessMotion = () => useAskedLessMotion() || LOW_MEMORY;

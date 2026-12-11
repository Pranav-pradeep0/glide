import { useReducedMotion } from 'react-native-reanimated';
import { LOW_MEMORY } from '@/native/GlideNative';
import { useAppStore } from '@/store/appStore';

/** Calm motion: the system's "remove animations", a low-memory device (docs/tv-low-memory.md §5), or the "Lighter animations" switch. */
export const useLessMotion = () => {
    const lighter = useAppStore(s => s.settings.lighterAnimations);
    return useReducedMotion() || LOW_MEMORY || lighter;
};

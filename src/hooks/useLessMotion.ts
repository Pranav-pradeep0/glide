import { useReducedMotion } from 'react-native-reanimated';
import { LOW_MEMORY } from '@/native/GlideNative';

/** Calm motion: the system's "remove animations", or a low-memory device (docs/tv-low-memory.md §5). */
export const useLessMotion = () => useReducedMotion() || LOW_MEMORY;

import React from 'react';
import { useIsFocused } from '@react-navigation/native';
import { SystemBars } from 'react-native-edge-to-edge';
import { IS_TV } from '@/utils/tv';

/**
 * Phone: white clock and status icons while this screen has a dark picture under them (`over`). The
 * light theme's own are dark (RootNavigator), so they vanished on it.
 */
export function PictureClock({ over = true }: { over?: boolean }) {
    const focused = useIsFocused();
    return !IS_TV && over && focused ? <SystemBars style={{ statusBar: 'light' }} /> : null;
}

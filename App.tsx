import RootNavigator from '@/navigation/RootNavigator';
import { FileService } from '@/services/FileService';
import { SMB_AVAILABLE, SmbService } from '@/services/SmbService';
import { useAppStore } from '@/store/appStore';
import { useTheme } from '@/hooks/useTheme';
import { useVideoIndexStore } from '@/store/videoIndexStore';
import { ErrorBoundary } from './ErrorBoundary';
import React, { useEffect, useState, useRef } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { withStallion } from 'react-native-stallion';
import { NativeModules, Platform } from 'react-native';
import { startJankWatch } from '@/utils/trace';

function App() {
  const [appReady, setAppReady] = useState(false);
  const [navReady, setNavReady] = useState(false);
  const theme = useTheme();
  const hasCompletedOnboarding = useAppStore((state) => state.settings.hasCompletedOnboarding);

  const initialize = useVideoIndexStore((state) => state.initialize);
  const hasStartedMediaInitRef = useRef(false);

  useEffect(() => {
    startJankWatch();
    initializeApp();
  }, []);

  useEffect(() => {
    if (!appReady || !navReady || !hasCompletedOnboarding) {
      return;
    }

    if (hasStartedMediaInitRef.current) {
      return;
    }
    hasStartedMediaInitRef.current = true;

    initialize().catch((error) => {
      console.error('Media index initialization error:', error);
    });
  }, [appReady, navReady, hasCompletedOnboarding, initialize]);

  useEffect(() => {
    // On a first run the splash's logo turns into the onboarding's, so that screen hides the splash once its
    // picture is drawn. Not from Android 12 on: there nothing in the app draws until the splash has gone.
    const onboardingHides = !hasCompletedOnboarding && Number(Platform.Version) < 31;
    if (appReady && navReady && !onboardingHides) {
      NativeModules.SplashModule?.hide();
    }
  }, [appReady, navReady, hasCompletedOnboarding]);

  async function initializeApp() {
    try {
      const subtitleCacheDir = FileService.getSubtitleCacheDir();
      await FileService.ensureDir(subtitleCacheDir);
      // Recents can open a share's video before anything else touches the network.
      if (SMB_AVAILABLE && SmbService.servers().length > 0) {
        SmbService.ready().catch(error => console.error('SMB logins:', error));
      }

      console.log('App initialized successfully');
    } catch (error) {
      console.error('Initialization error:', error);
    } finally {
      setAppReady(true);
    }
  }

  return (
    <SafeAreaProvider
      style={{ flex: 1, backgroundColor: theme.colors.background }}
    >
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: theme.colors.background }}>
        <ErrorBoundary>
          <RootNavigator onReady={() => setNavReady(true)} />
        </ErrorBoundary>
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}

export default withStallion(App);

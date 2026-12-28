import React, { useCallback, useEffect, useState } from 'react';
import { useThemedColor } from '@/theme/newUseThemedColor';
import NewPreLoginBulbOverlay from '@/components/brand/newPreLoginBulbOverlay';
import NewThemeTransitionVeil from '@/components/brand/newThemeTransitionVeil';
import { Platform, StyleSheet, View } from '@/theme/newThemedReactNative';
import { SplashScreen, Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  DMSerifDisplay_400Regular,
  DMSerifDisplay_400Regular_Italic,
} from '@expo-google-fonts/dm-serif-display';
import { BrandPalette, Colors, injectNewGlassStyles } from '@/constants/theme';
import { ToastBanner } from '@/components/common/ToastBanner';
import NewOfflineOverlay from '@/components/common/newOfflineOverlay';
import GrandCurtainIntro from '@/components/intro/GrandCurtainIntro';
import { APP_COLUMN_WIDTH, shouldPlayLaunchIntro } from '@/services/newCurtainIntroRules';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { loadSavedLanguage } from '@/lib/i18n';
import '@/lib/i18n';
import { b2bSupabaseRepository } from '@/data/repositories/b2bSupabaseRepository';
import { useAppStore } from '@/store/useAppStore';
import { clearRecoveryMarker, hasRecoveryMarker } from '@/lib/newRecoveryMarker';

SplashScreen.preventAutoHideAsync().catch(() => {});

// Decided once per launch, before the router changes the address. Outside React, so no re-render or remount replays it.
let launchIntroPending = shouldPlayLaunchIntro(
  Platform.OS === 'web' && typeof window !== 'undefined'
    ? { web: true, pathname: window.location.pathname, search: window.location.search, hash: window.location.hash }
    : { web: Platform.OS === 'web' }
);

export default function RootLayout() {
  const router = useRouter();
  const hydrateCustomerFromSupabase = useAppStore((s) => s.hydrateCustomerFromSupabase);
  const customerUser = useAppStore((s) => s.customerUser);
  const role = useAppStore((s) => s.role);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const stackBg = useThemedColor(Colors.cream);
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    DMSerifDisplay_400Regular,
    DMSerifDisplay_400Regular_Italic,
  });

  const [introOpen, setIntroOpen] = useState(launchIntroPending);
  const closeIntro = useCallback(() => {
    launchIntroPending = false;
    setIntroOpen(false);
  }, []);

  useEffect(() => {
    injectNewGlassStyles();
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    loadSavedLanguage().then((saved) => {
      if (saved) {
        setLanguage(saved);
      }
    }).catch(() => {});
  }, [setLanguage]);

  useEffect(() => {
    if (!isSupabaseConfigured() || !supabase) {
      const store = useAppStore.getState();
      store.setAuthSessionStatus(
        store.isAuthenticated && store.customerUser ? 'authenticated' : 'unauthenticated'
      );
      return;
    }

    const isRecoveryRoute =
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      (window.location.pathname.startsWith('/reset-password') ||
        hasRecoveryMarker() ||
        window.location.hash.includes('type=recovery') ||
        window.location.search.includes('type=recovery'));

    if (!isRecoveryRoute) {
      hydrateCustomerFromSupabase().catch(() => {});
    }

    // Supabase may have announced the recovery before this screen started listening.
    if (hasRecoveryMarker()) {
      useAppStore.getState().setPasswordRecoveryActive(true);
    }

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        useAppStore.getState().setPasswordRecoveryActive(true);
        if (
          Platform.OS === 'web' &&
          typeof window !== 'undefined' &&
          !window.location.pathname.startsWith('/reset-password')
        ) {
          router.replace('/reset-password');
        }
        return;
      }

      if (event === 'SIGNED_OUT') {
        clearRecoveryMarker();
        useAppStore.getState().clearLocalAuthSession();
        return;
      }

      if (event === 'INITIAL_SESSION' && !session) {
        useAppStore.getState().clearLocalAuthSession();
        return;
      }

      if (
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        (event === 'INITIAL_SESSION' && Boolean(session))
      ) {
        const onResetScreen =
          Platform.OS === 'web' &&
          typeof window !== 'undefined' &&
          window.location.pathname.startsWith('/reset-password');
        if (!onResetScreen && !useAppStore.getState().passwordRecoveryActive) {
          hydrateCustomerFromSupabase().catch(() => {});
        }
      }
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, [hydrateCustomerFromSupabase, router]);

  useEffect(() => {
    if (!isSupabaseConfigured() || !customerUser?.id) return;
    const isB2B =
      role === 'supplier' ||
      role === 'manufacturer' ||
      customerUser.role === 'supplier' ||
      customerUser.role === 'manufacturer' ||
      Boolean(customerUser.isAdmin);
    if (!isB2B) return;

    useAppStore.getState().loadMarketplaceData().catch(() => {});

    const unsubscribe = b2bSupabaseRepository.subscribeToMarketplaceRealtime(
      customerUser.id,
      ({ table, notification }) => {
        const store = useAppStore.getState();
        store.loadMarketplaceData().catch(() => {});
        if (table === 'new_purchase_orders') {
          store.hydrateB2BFromSupabase().catch(() => {});
        }
        if (notification && !notification.isRead) {
          store.showToast(notification.title);
        }
      }
    );

    return () => {
      unsubscribe();
    };
  }, [customerUser?.id, customerUser?.role, customerUser?.isAdmin, role]);

  const ready = fontsLoaded || Boolean(fontError);
  const app = !ready ? (
    <View style={styles.root}>
      <View style={styles.frame} />
    </View>
  ) : (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <View style={styles.frame}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: stackBg } }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="onboarding/splash" />
            <Stack.Screen name="onboarding/index" />
            <Stack.Screen name="onboarding/language" />
            <Stack.Screen name="onboarding/role-select" />
            <Stack.Screen name="auth/login" />
            <Stack.Screen name="auth/register" />
            <Stack.Screen name="reset-password" />
            <Stack.Screen name="customer" />
            <Stack.Screen name="supplier" />
            <Stack.Screen name="manufacturer" />
            <Stack.Screen name="shared/notifications" />
            <Stack.Screen name="shared/conversations" />
            <Stack.Screen name="shared/chat" />
            <Stack.Screen name="shared/chat-attachment" />
          </Stack>
          <NewPreLoginBulbOverlay />
          <ToastBanner />
          <NewOfflineOverlay />
        </View>
        <NewThemeTransitionVeil />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );

  // The launch intro lies over the running app: session restore and role routing carry on underneath it.
  // On phones it becomes visible when the native splash screen goes away (fonts ready); on web straight away.
  return (
    <View style={styles.launch}>
      {app}
      {introOpen ? <GrandCurtainIntro visible={ready || Platform.OS === 'web'} onFinished={closeIntro} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  launch: {
    flex: 1,
  },
  root: {
    flex: 1,
    backgroundColor: '#D5EBCB',
    position: 'relative',
  },
  frame: {
    flex: 1,
    width: '100%',
    maxWidth: APP_COLUMN_WIDTH,
    alignSelf: 'center',
    backgroundColor: BrandPalette.warmCream,
    overflow: 'hidden',
    borderLeftWidth: Platform.OS === 'web' ? 1 : 0,
    borderRightWidth: Platform.OS === 'web' ? 1 : 0,
    borderColor: '#D5EBCB',
    ...(Platform.OS === 'web'
      ? ({
          boxShadow: '0 0 32px rgba(7, 91, 37, 0.10)',
        } as any)
      : {}),
  },
});

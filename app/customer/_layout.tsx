import { View } from '@/theme/newThemedReactNative';
import NewFlyToCartLayer from '@/components/motion/newFlyToCart';
import NewFlyHeartLayer from '@/components/motion/newFlyHeart';
import { pageEnterLayout } from '@/components/motion/newPageEnter';
import { Stack } from 'expo-router';
import { NewMotionStill } from '@/theme/newMotionPressable';
import NewRoleNavigationOverlay from '@/components/navigation/newRoleNavigationOverlay';
import { useProtectedRoleGuard } from '@/services/newAuthSecurityGuard';

export default function CustomerLayout() {
  useProtectedRoleGuard('customer');

  return (
    <View style={{ flex: 1 }}>
    <Stack screenLayout={pageEnterLayout} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }}>
      <Stack.Screen
        name="newSplashAnimation"
        options={{
          animation: 'fade',
          gestureEnabled: false,
          contentStyle: { backgroundColor: 'transparent' },
        }}
      />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="newLocationPermission" options={{ animation: 'fade' }} />
      <Stack.Screen name="product/[id]" />
      <Stack.Screen name="taste-results" />
      <Stack.Screen name="cart" />
      <Stack.Screen name="checkout" />
      <Stack.Screen name="payment" />
      <Stack.Screen name="newPaymentSuccess" />
      <Stack.Screen name="order-confirmation" />
      <Stack.Screen name="order/[id]" />
      <Stack.Screen name="tracking/[id]" />
      <Stack.Screen name="returns" />
      <Stack.Screen name="complaints" />
      <Stack.Screen name="support" />
      <Stack.Screen name="settings" />
      <Stack.Screen name="wishlist" />
      <Stack.Screen name="newStockNotifications" />
      <Stack.Screen name="orders" />
      <Stack.Screen name="addresses" />
      <Stack.Screen name="taste-feedback" />
      <Stack.Screen name="avakaya-story" />
      <Stack.Screen name="newComboOffers" />
      <Stack.Screen name="newComboDetail" />
    </Stack>
    <NewFlyToCartLayer />
    <NewFlyHeartLayer />
    <NewMotionStill><NewRoleNavigationOverlay role="customer" /></NewMotionStill>
    </View>
  );
}

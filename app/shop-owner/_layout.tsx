import { View } from '@/theme/newThemedReactNative';
import { pageEnterLayout } from '@/components/motion/newPageEnter';
import { useThemedColor } from '@/theme/newUseThemedColor';
import { Stack } from 'expo-router';
import { NewMotionStill } from '@/theme/newMotionPressable';
import NewRoleNavigationOverlay from '@/components/navigation/newRoleNavigationOverlay';
import { Colors } from '@/constants/theme';
import { useProtectedRoleGuard } from '@/services/newAuthSecurityGuard';

export default function ShopOwnerLayout() {
  // Only accounts holding the shop_owner role (or an administrator) may open this section; everyone else is redirected by the guard.
  useProtectedRoleGuard('shop_owner');
  const stackBg = useThemedColor(Colors.cream);
  return (
    <View style={{ flex: 1 }}>
    <Stack
      screenLayout={pageEnterLayout}
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: stackBg },
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="newMyShop" />
      <Stack.Screen name="newIncomingRequests" />
      <Stack.Screen name="newRequestPickles" />
      <Stack.Screen name="newPurchaseBills" />
      <Stack.Screen name="newMyOrders" />
      <Stack.Screen name="newShopPickleDetails" />
      <Stack.Screen name="newShopRequestDetails" />
      <Stack.Screen name="newShopReceiveStock" />
      <Stack.Screen name="newShopRequestBasket" />
      <Stack.Screen name="newShopQuotations" />
      <Stack.Screen name="newShopDeliveries" />
      <Stack.Screen name="newShopOrderTracking" />
      <Stack.Screen name="newShopBusinessInbox" />
      <Stack.Screen name="newShopBusinessChat" />
      <Stack.Screen name="newShopDeliveryHistory" />
      <Stack.Screen name="newShopNotifications" />
      <Stack.Screen name="newShopSettings" />
      <Stack.Screen name="newShopHelp" />
    </Stack>
    <NewMotionStill><NewRoleNavigationOverlay role="shop_owner" /></NewMotionStill>
    </View>
  );
}

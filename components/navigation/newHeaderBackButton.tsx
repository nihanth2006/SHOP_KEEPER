import React, { useCallback, useRef } from "react";
import { Pressable, StyleProp, StyleSheet, ViewStyle } from "@/theme/newThemedReactNative";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, usePathname, useRouter } from "expo-router";
import { useAppStore } from "@/store/useAppStore";
import { BackAccount, isRoleRoot, NavLevel, previousLevel, resolveBack } from "@/services/newBackNavigationRules";

/** Account facts the Back rules need, read at press time so they are never stale. */
export function currentBackAccount(): BackAccount {
  const s = useAppStore.getState();
  return {
    isAuthenticated: Boolean(s.isAuthenticated && s.customerUser),
    role: s.role,
    isAdmin: Boolean(s.customerUser?.isAdmin || s.customerUser?.role === "admin"),
    supplierStatus: s.supplierProfile?.applicationStatus ?? null,
    manufacturerStatus: s.manufacturerProfile?.status ?? null,
  };
}

/** Navigation objects and their states, from the current screen outwards. */
function readLevels(navigation: any): { navs: any[]; levels: NavLevel[] } {
  const navs: any[] = [];
  const levels: NavLevel[] = [];
  for (let nav = navigation; nav; nav = nav.getParent?.()) {
    const state = nav.getState?.();
    if (!state?.routes) continue;
    navs.push(nav);
    levels.push({ type: state.type, index: state.index ?? 0, routes: state.routes, history: state.history });
  }
  return { navs, levels };
}

/**
 * The one Back behaviour of the app: the real previous screen when there is one, otherwise the logical parent for the
 * signed-in role. Use it wherever a screen needs to go back from code (a form that was saved, a "Go back" button...).
 */
export function useScreenBack() {
  const router = useRouter();
  const navigation = useNavigation<any>();
  const pathname = usePathname();
  const lastPress = useRef(0);

  const goBack = useCallback(() => {
    // A fast double tap must not leave two screens at once.
    const now = Date.now();
    if (now - lastPress.current < 400) return;
    lastPress.current = now;
    const { navs, levels } = readLevels(navigation);
    const decision = resolveBack({ pathname, account: currentBackAccount(), levels });
    if (decision.action === "back") navs[decision.level].goBack();
    else router.replace(decision.href as any);
  }, [navigation, pathname, router]);

  /** False only on the account's main dashboard when nothing is behind it. */
  const account = currentBackAccount();
  const hasBack = !isRoleRoot(pathname, account) || previousLevel(readLevels(navigation).levels, account) !== null;

  return { goBack, hasBack };
}

interface NewHeaderBackButtonProps {
  /** Only for steps inside one screen (a wizard, a finished checkout). Leave out for normal screens. */
  onPress?: () => void;
  /** "header" sits on the green header; "surface" on a page or card. */
  tone?: "header" | "surface";
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Left-arrow Back button with a 44pt touch target. Colours follow the theme. */
export default function NewHeaderBackButton({
  onPress,
  tone = "header",
  accessibilityLabel = "Go back",
  style,
  testID = "topbar-back-btn",
}: NewHeaderBackButtonProps) {
  const { goBack } = useScreenBack();
  return (
    <Pressable
      onPress={onPress ?? goBack}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={({ pressed }) => [styles.btn, tone === "surface" && styles.surface, pressed && styles.pressed, style]}
    >
      <Ionicons name="arrow-back" size={24} color={tone === "surface" ? "#173B22" : "#FFFFFF"} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  surface: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#BFE3B2" },
  pressed: { opacity: 0.7 },
});

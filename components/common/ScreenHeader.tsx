import React from "react";
import { StyleSheet, Text, View } from "@/theme/newThemedReactNative";
import { Fonts } from "@/constants/theme";
import NewFlowingGreenHeader from "@/components/brand/newFlowingGreenHeader";
import NewHeaderBackButton, { useScreenBack } from "@/components/navigation/newHeaderBackButton";

export interface ScreenHeaderProps {
  title?: string;
  subtitle?: string;
  /** On for every inner screen; the account's main dashboard never shows it. */
  showBack?: boolean;
  /** Only for steps inside one screen. Without it Back follows history, then the logical parent. */
  onBack?: () => void;
  /** Shown where Back would be when there is no Back (the brand logo on dashboards). */
  home?: React.ReactNode;
  /** Between Back and the title, for example a chat avatar. */
  leading?: React.ReactNode;
  /** Beside the title, for example a verified tick. */
  titleAccessory?: React.ReactNode;
  /** Right-side actions. */
  right?: React.ReactNode;
  showBulb?: boolean;
}

/**
 * Shared header of every screen in all five roles: Back (top-left), title, optional subtitle, right-side actions.
 * It owns the safe area, the theme colours and the spacing, so screens never draw their own Back button.
 */
export default function ScreenHeader({
  title,
  subtitle,
  showBack = true,
  onBack,
  home,
  leading,
  titleAccessory,
  right,
  showBulb = true,
}: ScreenHeaderProps) {
  const { hasBack } = useScreenBack();
  const back = showBack && (Boolean(onBack) || hasBack);
  return (
    <NewFlowingGreenHeader compact={back} showBulb={showBulb}>
      <View style={styles.left}>
        {back ? <NewHeaderBackButton onPress={onBack} style={styles.back} /> : null}
        {!back || !title ? home : null}
        {leading}
      </View>
      <View style={[styles.center, (back || leading) && Boolean(title) ? styles.centerStart : null]}>
        {title ? (
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} accessibilityRole="header">
              {title}
            </Text>
            {titleAccessory}
          </View>
        ) : null}
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={styles.right}>{right}</View>
    </NewFlowingGreenHeader>
  );
}

const styles = StyleSheet.create({
  left: { minWidth: 36, flexDirection: "row", alignItems: "center", justifyContent: "flex-start", gap: 6, flexShrink: 0 },
  // The arrow lines up with the page content while the touch target stays 44pt wide.
  back: { marginLeft: -10 },
  center: { flex: 1, minWidth: 0, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  centerStart: { alignItems: "flex-start" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" },
  title: { fontFamily: Fonts.sansBold, fontSize: 16, color: "#FFFFFF", flexShrink: 1 },
  subtitle: { fontFamily: Fonts.sans, fontSize: 11.5, color: "#FFFFFF", marginTop: 1 },
  right: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 3, flexShrink: 0 },
});

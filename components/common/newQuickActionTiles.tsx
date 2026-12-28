import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors, BrandShadows } from '@/constants/newBrandDesign';
import { Fonts } from '@/constants/theme';

export interface QuickAction { icon: keyof typeof Ionicons.glyphMap; title: string; onPress: () => void }

const GAP = 12;
const MAX = 180;

/** Equal square action tiles: two per row on phones, four on wider screens. */
export default function NewQuickActionTiles({ actions }: { actions: QuickAction[] }) {
  const [width, setWidth] = useState(0);
  const columns = width >= 560 ? 4 : 2;
  const size = width ? Math.min(MAX, Math.floor((width - GAP * (columns - 1)) / columns)) : 0;
  return (
    <View style={styles.grid} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} testID="quick-action-grid">
      {size ? actions.map((a) => (
        <Pressable key={a.title} onPress={a.onPress} accessibilityRole="button" accessibilityLabel={a.title} testID={`quick-action-${a.title}`}
          style={({ pressed }) => [styles.tile, { width: size, height: size }, pressed && styles.pressed]}>
          <View style={styles.icon}><Ionicons name={a.icon} size={26} color={BrandColors.brandGreen} /></View>
          <Text style={styles.title} numberOfLines={2}>{a.title}</Text>
        </Pressable>
      )) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, justifyContent: 'center', alignSelf: 'stretch' },
  tile: { alignItems: 'center', justifyContent: 'center', gap: 10, padding: 10, borderRadius: 22, backgroundColor: BrandColors.white, borderWidth: 1, borderColor: BrandColors.greenHairline, ...BrandShadows.floating },
  pressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
  icon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: BrandColors.lightGreen },
  title: { fontFamily: Fonts.sansBold, fontSize: 13, textAlign: 'center', color: BrandColors.darkText },
});

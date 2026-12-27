import React, { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import NewSwapView from '@/components/motion/newSwapView';
import { useAddToCart } from '@/components/motion/newFlyToCart';
import { Image } from 'expo-image';
import { BrandPalette, Fonts, Shadows } from '@/constants/theme';
import { getProductImageSource, IMAGES } from '@/data/mock/images';
import { comboItemLine, type ComboOffer } from '@/services/newComboRules';
import { useAppStore } from '@/store/useAppStore';
import { formatINR } from '@/utils/format';
import { translateProductName, useTranslation } from '@/lib/i18n';

/** One combo in the Combo Offers list. */
export function ComboOfferTile({ offer, onOpen }: { offer: ComboOffer; onOpen: () => void }) {
  const addComboToCart = useAppStore((s) => s.addComboToCart);
  const language = useAppStore((s) => s.language);
  const { t } = useTranslation();
  const photo = useRef<any>(null);
  const { add, added } = useAddToCart();
  const source = getProductImageSource(offer.image || IMAGES.pickleJar);

  return (
    <View style={styles.card} testID={`combo-card-${offer.id}`}>
      <Pressable accessibilityRole="button" accessibilityLabel={`View details of ${offer.title}`} onPress={onOpen}>
        <View ref={photo}><Image source={source} style={styles.image} contentFit="cover" /></View>
        <View style={styles.badges}>
          <Text style={[styles.badge, offer.available ? styles.good : styles.bad]}>{offer.available ? 'Available' : 'Out of Stock'}</Text>
          {offer.savings > 0 ? <Text style={[styles.badge, styles.good]}>{`Save ${formatINR(offer.savings)} (${offer.discountPct}%)`}</Text> : null}
        </View>
        <Text style={styles.title}>{offer.title}</Text>
        {offer.items.map((i) => (
          <Text key={`${i.productId}-${i.sizeLabel}`} style={styles.item}>✓ {comboItemLine({ ...i, name: translateProductName(i.name, language) })}</Text>
        ))}
        <View style={styles.priceRow}>
          {offer.savings > 0 ? <Text style={styles.original}>{formatINR(offer.originalPrice)}</Text> : null}
          <Text style={styles.price}>{formatINR(offer.offerPrice)}</Text>
        </View>
      </Pressable>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" style={[styles.button, styles.secondary]} onPress={onOpen} testID={`combo-view-${offer.id}`}>
          <Text style={styles.secondaryText}>View Details</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={!offer.available} testID={`combo-add-${offer.id}`}
          style={[styles.button, offer.available ? styles.primary : styles.disabled]}
          onPress={() => add(() => addComboToCart(offer), photo, source)}>
          <NewSwapView id={added ? 'added' : 'add'}>
            <Text style={offer.available ? styles.primaryText : styles.disabledText}>{!offer.available ? 'Out of Stock' : added ? '✓ Added' : t('customer.home.addToCart', 'Add to cart')}</Text>
          </NewSwapView>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 12, borderRadius: 20, borderWidth: 1, borderColor: BrandPalette.creamBorder, backgroundColor: BrandPalette.warmCream, gap: 10, ...Shadows.card },
  image: { width: '100%', height: 160, borderRadius: 14, backgroundColor: BrandPalette.white },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  badge: { overflow: 'hidden', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, fontFamily: Fonts.sansBold, fontSize: 10, borderWidth: 1 },
  good: { color: BrandPalette.emeraldDeep, backgroundColor: BrandPalette.emeraldSoft, borderColor: BrandPalette.emeraldBorder },
  bad: { color: BrandPalette.dangerDark, backgroundColor: '#FDECEC', borderColor: '#F3B9B9' },
  title: { color: BrandPalette.darkText, fontFamily: Fonts.serif, fontSize: 18, marginTop: 6, marginBottom: 4 },
  item: { color: BrandPalette.textSecondary, fontFamily: Fonts.sansMedium, fontSize: 12, lineHeight: 19 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 6 },
  original: { color: BrandPalette.textMuted, fontFamily: Fonts.sans, fontSize: 13, textDecorationLine: 'line-through' },
  price: { color: BrandPalette.emeraldDeep, fontFamily: Fonts.sansBold, fontSize: 21 },
  actions: { flexDirection: 'row', gap: 8 },
  button: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  primary: { backgroundColor: BrandPalette.emerald },
  primaryText: { color: BrandPalette.white, fontFamily: Fonts.sansBold, fontSize: 13 },
  secondary: { borderWidth: 1.5, borderColor: BrandPalette.emerald },
  secondaryText: { color: BrandPalette.emeraldDeep, fontFamily: Fonts.sansBold, fontSize: 13 },
  disabled: { backgroundColor: '#E5E7E2' },
  disabledText: { color: '#5B655C', fontFamily: Fonts.sansBold, fontSize: 13 },
});

import React, { useCallback } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Fonts, Shadows } from '@/constants/theme';
import { getProductImageSource, IMAGES } from '@/data/mock/images';
import { useTranslation } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';

/** Customer Home's way into Combo Offers: the whole card is one button. */
export default function NewComboEntryCard() {
  const router = useRouter();
  const { t } = useTranslation();
  const language = useAppStore((s) => s.language);
  const title = language === 'en' ? 'Combo Offers' : t('customer.home.comboOffers', 'Combo Offers');
  const offers = useAppStore((s) => s.comboOffers);
  const products = useAppStore((s) => s.customerProducts);
  const load = useAppStore((s) => s.loadComboOffers);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  // pictures from the live offers; before any exist, from the catalogue
  const images = Array.from(new Set([
    ...(offers ?? []).flatMap((o) => (o.ownImage ? [o.image] : o.items.map((i) => i.image))),
    ...products.map((p) => p.image),
  ].filter(Boolean))).slice(0, 3);
  const count = offers?.length ?? 0;
  const best = Math.max(0, ...(offers ?? []).map((o) => o.savings));
  const sub = count > 0
    ? `${count} combo${count === 1 ? '' : 's'} of our pickles${best > 0 ? ` · save up to ₹${best}` : ''}`
    : t('customer.home.comboEntrySub', 'Pickle jars bundled together at one price.');

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`} testID="home-combo-entry"
      onPress={() => router.push('/customer/newComboOffers' as any)} style={({ pressed }) => [st.card, pressed && st.pressed]}>
      <View style={st.top}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={st.kicker}>{t('customer.home.comboKicker', 'BUNDLE & SAVE')}</Text>
          <Text style={st.title}>{title}</Text>
          <Text style={st.sub}>{sub}</Text>
        </View>
        <View style={st.images}>
          {(images.length ? images : [IMAGES.pickleJar]).map((src, i) => (
            <Image key={String(src)} source={getProductImageSource(src)} style={[st.image, i > 0 && st.overlap]} contentFit="cover" />
          ))}
        </View>
      </View>
      <View style={st.cta}>
        <Text style={st.ctaText}>{t('customer.home.viewAllCombos', 'View All Combos')}</Text>
        <Ionicons name="arrow-forward-circle" size={24} color="#FFFFFF" />
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  card: { borderRadius: 22, backgroundColor: '#0B5A27', padding: 16, gap: 14, borderWidth: 1.5, borderColor: '#38A84A', ...Shadows.card },
  pressed: { opacity: 0.86, transform: [{ scale: 0.985 }] },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  kicker: { fontFamily: Fonts.sansBold, fontSize: 10, letterSpacing: 1.4, color: '#BFE9A8' },
  title: { fontFamily: Fonts.serif, fontSize: 23, color: '#FFF9EA' },
  sub: { fontFamily: Fonts.sans, fontSize: 12, lineHeight: 17, color: '#E4F4DC' },
  images: { flexDirection: 'row' },
  image: { width: 50, height: 66, borderRadius: 12, borderWidth: 2, borderColor: '#FFF9EA', backgroundColor: '#FFF9EA' },
  overlap: { marginLeft: -18 },
  cta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, borderRadius: 999, backgroundColor: '#1F9D45' },
  ctaText: { fontFamily: Fonts.sansBold, fontSize: 14, color: '#FFFFFF' },
});

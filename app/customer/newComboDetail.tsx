import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { ScrollView, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Fonts } from '@/constants/theme';
import { TopBar } from '@/components/common/TopBar';
import { Button } from '@/components/common/Button';
import { NewCustomerThemeCanvas } from '@/components/common/newCustomerThemeCanvas';
import { useLiveCombos } from '@/components/customer/newComboLive';
import { getProductImageSource, IMAGES } from '@/data/mock/images';
import { BUY_NOW_INTENT } from '@/services/newCheckoutIntent';
import { useAppStore } from '@/store/useAppStore';
import { formatINR } from '@/utils/format';
import { translateProductName } from '@/lib/i18n';

export default function NewComboDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const offers = useAppStore((s) => s.comboOffers);
  const language = useAppStore((s) => s.language);
  const addComboToCart = useAppStore((s) => s.addComboToCart);
  const startComboBuyNow = useAppStore((s) => s.startComboBuyNow);
  const inCart = useAppStore((s) => s.cart.find((c) => c.productId === id)?.quantity ?? 0);
  useLiveCombos();
  const o = offers?.find((x) => x.id === id);

  return (
    <NewCustomerThemeCanvas variant="shopping" style={{ flex: 1 }}>
      <TopBar title="Combo details" showBack />
      <ScrollView contentContainerStyle={st.scroll} testID="combo-detail-screen">
        {!offers ? <Text style={st.muted}>Loading…</Text> : null}
        {offers && !o ? (
          <View style={st.card}><Text style={st.title}>This offer is no longer available</Text><Button title="See current combos" onPress={() => router.replace('/customer/newComboOffers' as any)} /></View>
        ) : null}
        {o ? (
          <>
            <Image source={getProductImageSource(o.image || IMAGES.pickleJar)} style={st.hero} contentFit="cover" />
            <Text style={st.title}>{o.title}</Text>
            {o.description ? <Text style={st.muted}>{o.description}</Text> : null}
            <View style={st.card}>
              <Text style={st.heading}>Included pickles · {o.totalJars} jars</Text>
              {o.items.map((i) => (
                <View key={`${i.productId}-${i.sizeLabel}`} style={st.line}>
                  <Image source={getProductImageSource(i.image || IMAGES.pickleJar)} style={st.thumb} contentFit="cover" />
                  <View style={{ flex: 1 }}>
                    <Text style={st.name}>{translateProductName(i.name, language)}</Text>
                    <Text style={st.muted}>{i.sizeLabel} jar · Qty {i.quantity} · {formatINR(i.unitPrice)} each</Text>
                  </View>
                  <Text style={st.name}>{formatINR(i.unitPrice * i.quantity)}</Text>
                </View>
              ))}
            </View>
            <View style={st.card}>
              <View style={st.line}><Text style={st.muted}>Bought separately</Text><Text style={[st.name, o.savings > 0 && st.strike]}>{formatINR(o.originalPrice)}</Text></View>
              <View style={st.line}><Text style={st.heading}>Combo price</Text><Text style={st.price} testID="combo-detail-price">{formatINR(o.offerPrice)}</Text></View>
              {o.savings > 0 ? <View style={st.line}><Text style={st.muted}>You save</Text><Text style={st.name}>{formatINR(o.savings)} ({o.discountPct}%)</Text></View> : null}
              <Text style={[st.stock, !o.available && st.out]}>{o.available ? (o.maxSets <= 5 ? `Available · only ${o.maxSets} left` : 'Available') : 'Out of Stock'}</Text>
              {o.endsOn ? <Text style={st.muted}>Offer ends {o.endsOn}</Text> : null}
              {inCart > 0 ? <Text style={st.muted}>{inCart} in your cart</Text> : null}
            </View>
            <Button title="Add to Cart" fullWidth disabled={!o.available} onPress={() => addComboToCart(o)} testID="combo-detail-add" />
            <Button title="Buy Now" variant="secondary" fullWidth disabled={!o.available} testID="combo-detail-buy"
              onPress={() => { if (startComboBuyNow(o)) router.push({ pathname: '/customer/checkout', params: { intent: BUY_NOW_INTENT } } as any); }} />
          </>
        ) : null}
      </ScrollView>
    </NewCustomerThemeCanvas>
  );
}

const st = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 60, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
  hero: { width: '100%', height: 220, borderRadius: 20, backgroundColor: '#FFFFFF' },
  title: { fontFamily: Fonts.serif, fontSize: 23, color: '#173B22' },
  heading: { fontFamily: Fonts.sansBold, fontSize: 13.5, color: '#173B22' },
  muted: { fontFamily: Fonts.sans, fontSize: 12, lineHeight: 17, color: '#4F6A57' },
  card: { gap: 10, padding: 14, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D5EBCB' },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  thumb: { width: 46, height: 46, borderRadius: 10, backgroundColor: '#F1FBEA' },
  name: { fontFamily: Fonts.sansBold, fontSize: 13, color: '#173B22' },
  strike: { textDecorationLine: 'line-through', color: '#4F6A57' },
  price: { fontFamily: Fonts.sansBold, fontSize: 22, color: '#075B25' },
  stock: { fontFamily: Fonts.sansBold, fontSize: 12.5, color: '#087B2E' },
  out: { color: '#B3261E' },
});

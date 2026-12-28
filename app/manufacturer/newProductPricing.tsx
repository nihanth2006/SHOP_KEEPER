import React, { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Fonts, Radii } from '@/constants/theme';
import { Button } from '@/components/common/Button';
import NewResponsiveSheet from '@/components/common/newResponsiveSheet';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { Card, Empty, ErrorBox, Field, Loading, MfgPage, Row, SectionTitle, fmtDate, money, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { fetchFinishedStock, fetchListingProducts, fetchPriceHistory, publishPrice, type SizePriceRow } from '@/services/newMfgRedesignService';
import { useAppStore } from '@/store/useAppStore';
import { getProductImageSourceFor } from '@/data/mock/images';

/** One pickle in Customer Shop Stock: stock by size and batch, and each size's selling price edited on its own. Editing a price never moves stock. */
export default function NewProductPricingScreen() {
  const { productId } = useLocalSearchParams<{ productId?: string }>();
  const showToast = useAppStore((s) => s.showToast);
  const state = useAsyncData(async () => {
    const [products, stock, history] = await Promise.all([fetchListingProducts(), fetchFinishedStock(), fetchPriceHistory(String(productId))]);
    return { product: products.find((p) => p.id === productId) ?? null, stock: stock.filter((s) => s.productId === productId), history };
  }, [productId]);
  const product = state.data?.product;
  const [editing, setEditing] = useState<SizePriceRow | null>(null);
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = Number(next);
  const valid = /^\d+$/.test(next) && value >= 1 && value <= 1000000;

  const save = async () => {
    if (!product || !editing || !valid || busy) return;
    if (value === editing.price) { setEditing(null); return; }
    setBusy(true); setError(null);
    try {
      await publishPrice(product.id, [{ label: editing.label, price: value }], 'Price edited in Customer Shop Stock');
      showToast(`${editing.label} price is now ${money(value)}.`, 'success');
      setEditing(null);
      await state.reload(false);
    } catch (e: any) { setError(e?.message ?? 'Could not save the price.'); } finally { setBusy(false); }
  };

  const sum = (label: string, key: 'availableJars' | 'reservedJars' | 'soldJars') => (state.data?.stock ?? []).filter((s) => s.sizeLabel === label).reduce((a, s) => a + s[key], 0);

  return (
    <MfgPage title="Price & Stock" state={state} testID="product-pricing-screen">
      {state.error ? <ErrorBox message={state.error} onRetry={() => state.reload(true)} /> : null}
      {!state.data && state.loading ? <Loading /> : null}
      {state.data && !product ? <Empty icon="basket-outline" title="This pickle is not in the catalogue" /> : null}
      {product ? (
        <>
          <Card>
            {product.image ? <Image source={getProductImageSourceFor(product)} style={st.image} contentFit="contain" /> : null}
            <Text style={st.name}>{product.name}</Text>
          </Card>
          {product.sizes.map((s) => (
            <Card key={s.label}>
              <View style={st.head}><Text style={st.size}>{s.label} jar</Text><Text style={st.price} testID={`price-${s.grams}`}>{money(s.price)}</Text></View>
              <Row label="Available jars" value={String(sum(s.label, 'availableJars'))} bold />
              <Row label="Reserved" value={String(sum(s.label, 'reservedJars'))} />
              <Row label="Sold" value={String(sum(s.label, 'soldJars'))} />
              <Button title="Edit price" variant="secondary" compact onPress={() => { setEditing(s); setNext(String(s.price)); setError(null); }} testID={`edit-${s.grams}`} />
            </Card>
          ))}
          <SectionTitle>Batches</SectionTitle>
          {state.data!.stock.length === 0 ? <Empty icon="cube-outline" title="No batch of yours is in customer stock" text="Prices can still be edited." /> : null}
          {state.data!.stock.map((b) => (
            <Card key={b.finishedStockId}>
              <Row label={`${b.batchCode} · ${b.sizeLabel}`} value={`${b.availableJars} available`} bold />
              <Text style={st.muted}>Packed {b.packagedJars} · reserved {b.reservedJars} · sold {b.soldJars}{b.expiryDate ? ` · best before ${b.expiryDate}` : ''}</Text>
            </Card>
          ))}
          <SectionTitle>Price changes you made</SectionTitle>
          {state.data!.history.length === 0 ? <Text style={st.muted}>No changes yet.</Text> : null}
          {state.data!.history.slice(0, 20).map((h) => (
            <Card key={h.id}>
              <Row label={`${h.sizeLabel} · ${fmtDate(h.effectiveAt)}`} value={`${money(h.previousPrice)} → ${money(h.newPrice)}`} bold />
              <Text style={st.muted}>{h.reason}{h.batchCode ? ` · batch ${h.batchCode}` : ''}</Text>
            </Card>
          ))}
          <Text style={st.muted}>Orders already placed keep the price they were placed at.</Text>
        </>
      ) : null}
      <NewResponsiveSheet visible={!!editing} title="Edit price" onClose={() => setEditing(null)} testID="price-sheet">
        <Row label="Pickle" value={product?.name ?? ''} />
        <Row label="Jar size" value={editing?.label ?? ''} />
        <Row label="Current price" value={money(editing?.price ?? 0)} />
        <Field label="New price (₹, whole rupees)" value={next} onChange={(v) => setNext(v.replace(/[^0-9]/g, ''))} keyboardType="numeric" />
        {error ? <Text style={st.muted}>{error}</Text> : null}
        <Button title="Save Price" fullWidth loading={busy} disabled={!valid || busy} onPress={save} testID="save-price" />
        <Button title="Cancel" variant="secondary" compact disabled={busy} onPress={() => setEditing(null)} />
      </NewResponsiveSheet>
    </MfgPage>
  );
}
const st = StyleSheet.create({
  image: { width: '100%', height: 180, borderRadius: Radii.lg },
  name: { fontFamily: Fonts.serif, fontSize: 20, color: T.deepGreen },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  size: { fontFamily: Fonts.serif, fontSize: 17, color: T.deepGreen },
  price: { fontFamily: Fonts.serif, fontSize: 19, color: T.deepGreen },
  muted: { fontFamily: Fonts.sans, fontSize: 11.5, color: T.mutedText, lineHeight: 16 },
});

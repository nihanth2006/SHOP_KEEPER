import React, { useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { Image, StyleSheet, Switch, Text, View } from '@/theme/newThemedReactNative';
import { Fonts } from '@/constants/theme';
import { Button } from '@/components/common/Button';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { Card, Chips, Empty, ErrorBox, Field, Hero, Loading, MfgPage, Pill, ReasonDialog, SearchBox, money, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { fetchListingProducts, setProductListing, uploadProductImage, type ListingProduct } from '@/services/newMfgRedesignService';
import { useAppStore } from '@/store/useAppStore';
import { getProductImageSourceFor } from '@/data/mock/images';

type Filter = 'all' | 'published' | 'hidden' | 'featured';

/** Customer Home management: publish / hide, feature, order, description, promo line and image. Changes reach the customer app immediately. */
export default function NewCustomerHomeManagementScreen() {
  const router = useRouter();
  const showToast = useAppStore((s) => s.showToast);
  const products = useAsyncData(fetchListingProducts);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [edit, setEdit] = useState<ListingProduct | null>(null);
  const [desc, setDesc] = useState(''); const [promo, setPromo] = useState('');
  const [confirmHide, setConfirmHide] = useState<ListingProduct | null>(null);

  const list = useMemo(() => (products.data ?? []).filter((p) => {
    if (q && !`${p.name} ${p.category}`.toLowerCase().includes(q.toLowerCase())) return false;
    return filter === 'all' || (filter === 'published' && p.isActive) || (filter === 'hidden' && !p.isActive) || (filter === 'featured' && p.isFeatured);
  }), [products.data, q, filter]);

  const run = async (id: string, fn: () => Promise<any>, ok: string) => {
    setBusy(id);
    try { await fn(); showToast(ok, 'success'); await products.reload(false); } catch (e: any) { showToast(e?.message ?? 'Could not save.', 'error'); } finally { setBusy(null); }
  };
  const move = (p: ListingProduct, dir: -1 | 1) => run(p.id, () => setProductListing(p.id, { displayOrder: Math.max(0, p.displayOrder + dir) }), 'Order updated.');
  const upload = async (p: ListingProduct) => {
    setBusy(p.id);
    try {
      const r = await uploadProductImage();
      if (r.cancelled) return;
      if (!r.url) { showToast(r.error ?? 'Could not upload the image.', 'error'); return; }
      await setProductListing(p.id, { image: r.url }); showToast('Image updated.', 'success'); await products.reload(false);
    } catch (e: any) { showToast(e?.message ?? 'Could not save the image.', 'error'); } finally { setBusy(null); }
  };
  const openEdit = (p: ListingProduct) => { setEdit(p); setDesc(p.description ?? ''); setPromo(p.promoText ?? ''); };

  return (
    <MfgPage title="Customer Home" state={products} testID="customer-home-management">
      <Hero kicker="CUSTOMER HOME SCREEN" title="What customers see" sub="Publish or hide a pickle, feature it, change its order, description, image and promo line. Prices are set from the cost simulator so history is kept." />
      {products.error ? <ErrorBox message={products.error} onRetry={() => products.reload(true)} /> : null}
      <SearchBox value={q} onChange={setQ} placeholder="Search pickles or categories" />
      <Chips value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'published', label: 'Published' }, { value: 'hidden', label: 'Hidden' }, { value: 'featured', label: 'Featured' }]} />
      {products.loading && !products.data ? <Loading /> : null}
      {!products.loading && list.length === 0 ? <Empty title="No pickles match" text="Change the search or filter." /> : null}

      {list.map((p) => (
        <Card key={p.id} testID={`listing-${p.id}`}>
          <View style={st.row}>
            {p.image ? <Image source={getProductImageSourceFor(p)} style={st.img} /> : <View style={[st.img, st.noImg]}><Text style={st.muted}>No image</Text></View>}
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={st.name} numberOfLines={2}>{p.name}</Text>
              <Text style={st.muted}>{p.category || 'Uncategorised'} · {money(p.price)} · {p.availableJars} jars</Text>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <Pill label={p.isActive ? 'Published' : 'Hidden'} tone={p.isActive ? 'good' : 'neutral'} />
                {p.isFeatured ? <Pill label="Featured" tone="info" /> : null}
                <Pill label={p.isAvailable && p.availableJars > 0 ? 'Available' : 'Out of stock'} tone={p.isAvailable && p.availableJars > 0 ? 'good' : 'warn'} />
              </View>
              {p.promoText ? <Text style={st.promo} numberOfLines={2}>“{p.promoText}”</Text> : null}
            </View>
          </View>
          <View style={st.switchRow}>
            <Text style={st.label}>Visible to customers</Text>
            <Switch value={p.isActive} disabled={busy === p.id} onValueChange={(v) => (v ? run(p.id, () => setProductListing(p.id, { isActive: true }), `${p.name} is now published.`) : setConfirmHide(p))} />
          </View>
          <View style={st.switchRow}>
            <Text style={st.label}>Featured on Home</Text>
            <Switch value={p.isFeatured} disabled={busy === p.id} onValueChange={(v) => run(p.id, () => setProductListing(p.id, { isFeatured: v, featuredOrder: v ? 1 : undefined }), v ? 'Featured.' : 'Removed from featured.')} />
          </View>
          <View style={st.actions}>
            <Button title="Move up" compact variant="secondary" disabled={busy === p.id || p.displayOrder <= 0} onPress={() => move(p, -1)} />
            <Button title="Move down" compact variant="secondary" disabled={busy === p.id} onPress={() => move(p, 1)} />
            <Button title="Edit text" compact variant="secondary" onPress={() => openEdit(p)} />
            <Button title="Change image" compact variant="secondary" disabled={busy === p.id} onPress={() => upload(p)} />
          </View>
        </Card>
      ))}

      <Button title="Out-of-stock controls & restock alerts" variant="secondary" onPress={() => router.push('/manufacturer/newOutStockManagement' as any)} />

      <Button title="Combo offers →" variant="secondary" onPress={() => router.push('/manufacturer/newComboOffers' as any)} />

      <ReasonDialog visible={!!confirmHide} title={`Hide ${confirmHide?.name ?? 'this pickle'}?`} message="Customers will no longer see it on Home or Explore. Existing orders are not affected." confirmLabel="Hide" danger requireReason={false}
        onCancel={() => setConfirmHide(null)} onConfirm={() => { const p = confirmHide!; setConfirmHide(null); void run(p.id, () => setProductListing(p.id, { isActive: false }), `${p.name} is hidden.`); }} />

      {edit ? (
        <Card style={{ borderColor: T.forestGreen, borderWidth: 1.5 }}>
          <Text style={st.name}>Edit “{edit.name}”</Text>
          <Field label="Description (at least 10 characters)" value={desc} onChange={setDesc} multiline />
          <Field label="Promo line (optional, 160 characters)" value={promo} onChange={setPromo} placeholder="e.g. Fresh batch, limited stock" />
          <View style={st.actions}>
            <Button title="Save" compact loading={busy === edit.id} onPress={() => run(edit.id, async () => { await setProductListing(edit.id, { description: desc.trim() ? desc : undefined, promoText: promo.trim() ? promo : undefined, clearPromo: !promo.trim() && !!edit.promoText }); setEdit(null); }, 'Saved.')} />
            <Button title="Close" compact variant="secondary" onPress={() => setEdit(null)} />
          </View>
        </Card>
      ) : null}
    </MfgPage>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  img: { width: 76, height: 76, borderRadius: 14, backgroundColor: '#ECEFEA' },
  noImg: { alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: Fonts.sansBold, fontSize: 14.5, color: T.deepGreen },
  muted: { fontFamily: Fonts.sans, fontSize: 11.5, color: T.mutedText, lineHeight: 16 },
  promo: { fontFamily: Fonts.sans, fontSize: 11.5, color: '#075B25', fontStyle: 'italic' },
  label: { fontFamily: Fonts.sansMedium, fontSize: 12.5, color: T.deepGreen },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

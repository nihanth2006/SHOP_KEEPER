import React, { useState } from 'react';
import { Image } from 'expo-image';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Fonts } from '@/constants/theme';
import { Button } from '@/components/common/Button';
import NewResponsiveSheet from '@/components/common/newResponsiveSheet';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { Card, Chips, Empty, ErrorBox, Field, Hero, Loading, MfgPage, Pill, Row, SearchBox, SectionTitle, money, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { fetchListingProducts, uploadProductImage, type ListingProduct } from '@/services/newMfgRedesignService';
import { comboFormProblem, comboItemLine, comboTotals, type ComboOffer, type ComboStatus } from '@/services/newComboRules';
import { fetchMyComboOffers, saveComboOffer, setComboPublished } from '@/services/newComboService';
import { useAppStore } from '@/store/useAppStore';
import { getProductImageSource } from '@/data/mock/images';

type Line = { productId: string; sizeLabel: string; quantity: number };
type Form = { id: string | null; title: string; description: string; price: string; startsOn: string; endsOn: string; image: string; lines: Line[]; wasPublished: boolean };
const EMPTY: Form = { id: null, title: '', description: '', price: '', startsOn: '', endsOn: '', image: '', lines: [], wasPublished: false };
const TONE: Record<ComboStatus, 'good' | 'neutral' | 'info' | 'warn'> = { PUBLISHED: 'good', HIDDEN: 'neutral', SCHEDULED: 'info', EXPIRED: 'warn' };
const STATUS: Record<ComboStatus, string> = { PUBLISHED: 'Published', HIDDEN: 'Not published', SCHEDULED: 'Scheduled', EXPIRED: 'Expired' };

export default function NewManufacturerComboOffersScreen() {
  const showToast = useAppStore((s) => s.showToast);
  const combos = useAsyncData(fetchMyComboOffers);
  const products = useAsyncData(fetchListingProducts);
  const [form, setForm] = useState<Form | null>(null);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const byId = new Map((products.data ?? []).map((p) => [p.id, p]));
  const priceOf = (l: Line) => byId.get(l.productId)?.sizes.find((s) => s.label === l.sizeLabel)?.price ?? 0;
  const priced = (form?.lines ?? []).map((l) => ({ ...l, unitPrice: priceOf(l) }));
  const totals = comboTotals(priced, Number(form?.price ?? 0));
  const problem = form ? comboFormProblem(form, priced) : null;
  const patch = (p: Partial<Form>) => { setError(null); setForm((f) => (f ? { ...f, ...p } : f)); };
  const setLine = (i: number, p: Partial<Line>) => patch({ lines: form!.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });

  const addProduct = (p: ListingProduct) => {
    const lines = form!.lines;
    // the first size of this pickle that is not in the combo yet
    const size = p.sizes.find((s) => !lines.some((l) => l.productId === p.id && l.sizeLabel === s.label));
    if (!size) { showToast(`${p.name} is already in the combo in every size.`, 'error'); return; }
    patch({ lines: [...lines, { productId: p.id, sizeLabel: size.label, quantity: 1 }] });
    setPicking(false); setQuery('');
  };

  const edit = (c: ComboOffer) => {
    setError(null);
    setForm({ id: c.id, title: c.title, description: c.description, price: String(c.offerPrice), startsOn: c.startsOn ?? '', endsOn: c.endsOn ?? '', image: c.ownImage ?? '',
      lines: c.items.map((i) => ({ productId: i.productId, sizeLabel: i.sizeLabel, quantity: i.quantity })), wasPublished: c.isActive });
  };

  const upload = async () => {
    setBusy(true); setError(null);
    try {
      const r = await uploadProductImage();
      if (r.url) patch({ image: r.url }); else if (!r.cancelled) setError(r.error ?? 'Could not upload the image.');
    } catch (e: any) { setError(e?.message ?? 'Could not upload the image.'); } finally { setBusy(false); }
  };

  const save = async (publish: boolean) => {
    if (!form || problem || busy) return;
    setBusy(true); setError(null);
    try {
      await saveComboOffer({ id: form.id, title: form.title.trim(), description: form.description.trim(), offerPrice: Number(form.price), items: form.lines,
        image: form.image, startsOn: form.startsOn || null, endsOn: form.endsOn || null, publish });
      showToast(publish ? 'Combo published. Customers can see it now.' : 'Combo saved. It is not visible to customers.', 'success');
      setForm(null); await combos.reload(false);
    } catch (e: any) { setError(e?.message ?? 'Could not save the combo.'); } finally { setBusy(false); }
  };

  const toggle = async (c: ComboOffer) => {
    setBusy(true);
    try { await setComboPublished(c.id, !c.isActive); showToast(c.isActive ? `${c.title} is unpublished.` : `${c.title} is published.`, 'success'); await combos.reload(false); }
    catch (e: any) { showToast(e?.message ?? 'Could not change the combo.', 'error'); } finally { setBusy(false); }
  };

  const matches = (products.data ?? []).filter((p) => p.isActive && p.sizes.length > 0 && p.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <MfgPage title="Combo Offers" state={combos} testID="mfg-combo-offers">
      {combos.error ? <ErrorBox message={combos.error} onRetry={() => combos.reload(true)} /> : null}
      {products.error ? <ErrorBox message={products.error} onRetry={() => products.reload(true)} /> : null}
      {!form ? (
        <>
          <Hero kicker="COMBO OFFERS" title="Bundles of your pickles" sub="Published offers appear on Customer Home and the Combo Offers page." />
          <Button title="Create Combo Offer" fullWidth onPress={() => { setError(null); setForm(EMPTY); }} testID="combo-create" />
          {combos.loading && !combos.data ? <Loading /> : null}
          {combos.data && combos.data.length === 0 ? <Empty icon="gift-outline" title="No combos yet" text="Create one to offer jars together at one price." /> : null}
          {(combos.data ?? []).map((c) => (
            <Card key={c.id} testID={`mfg-combo-${c.id}`}>
              <View style={st.head}>
                {c.image ? <Image source={getProductImageSource(c.image)} style={st.img} contentFit="cover" /> : <View style={st.img} />}
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={st.name}>{c.title}</Text>
                  <View style={st.wrap}><Pill label={STATUS[c.status]} tone={TONE[c.status]} /><Pill label={c.available ? 'Available' : 'Out of stock'} tone={c.available ? 'good' : 'warn'} /></View>
                </View>
              </View>
              {c.items.map((i) => <Text key={`${i.productId}-${i.sizeLabel}`} style={st.muted}>{comboItemLine(i)} · {i.available} jars in stock</Text>)}
              <Row label="Bought separately" value={money(c.originalPrice)} />
              <Row label="Combo price" value={money(c.offerPrice)} bold />
              <Row label="Customer saves" value={c.savings > 0 ? `${money(c.savings)} (${c.discountPct}%)` : 'Nothing at current jar prices'} />
              {c.startsOn || c.endsOn ? <Text style={st.muted}>{c.startsOn ? `From ${c.startsOn}` : ''} {c.endsOn ? `Until ${c.endsOn}` : ''}</Text> : null}
              <View style={st.wrap}>
                <Button title="Edit" compact variant="secondary" onPress={() => edit(c)} testID={`combo-edit-${c.id}`} />
                <Button title={c.isActive ? 'Unpublish' : 'Publish'} compact disabled={busy} onPress={() => toggle(c)} testID={`combo-toggle-${c.id}`} />
              </View>
            </Card>
          ))}
        </>
      ) : (
        <>
          <SectionTitle>{form.id ? 'Edit combo' : 'New combo'}</SectionTitle>
          <Card>
            <Field label="Combo name" value={form.title} onChange={(v) => patch({ title: v })} />
            <Field label="Description" value={form.description} onChange={(v) => patch({ description: v })} multiline />
            {form.image ? <Image source={getProductImageSource(form.image)} style={st.banner} contentFit="cover" /> : <Text style={st.muted}>Without its own image, the first pickle's picture is shown.</Text>}
            <View style={st.wrap}>
              <Button title={form.image ? 'Change image' : 'Add image'} compact variant="secondary" disabled={busy} onPress={upload} />
              {form.image ? <Button title="Remove image" compact variant="secondary" onPress={() => patch({ image: '' })} /> : null}
            </View>
          </Card>

          <SectionTitle>Pickles in this combo</SectionTitle>
          {form.lines.map((l, i) => {
            const p = byId.get(l.productId);
            return (
              <Card key={`${l.productId}-${l.sizeLabel}`} testID={`combo-line-${i}`}>
                <View style={st.head}><Text style={[st.name, { flex: 1 }]}>{p?.name ?? l.productId}</Text><Pressable onPress={() => patch({ lines: form.lines.filter((_, j) => j !== i) })} hitSlop={8}><Text style={st.remove}>Remove</Text></Pressable></View>
                <Chips value={l.sizeLabel} onChange={(v) => { if (!form.lines.some((x, j) => j !== i && x.productId === l.productId && x.sizeLabel === v)) setLine(i, { sizeLabel: v }); }}
                  options={(p?.sizes ?? []).map((s) => ({ value: s.label, label: `${s.label} · ₹${s.price}` }))} />
                <View style={st.qty}>
                  <Text style={st.muted}>Jars</Text>
                  <Pressable style={st.step} onPress={() => setLine(i, { quantity: Math.max(1, l.quantity - 1) })} accessibilityLabel="One jar less"><Text style={st.stepText}>−</Text></Pressable>
                  <Text style={st.name}>{l.quantity}</Text>
                  <Pressable style={st.step} onPress={() => setLine(i, { quantity: Math.min(20, l.quantity + 1) })} accessibilityLabel="One jar more" testID={`combo-more-${i}`}><Text style={st.stepText}>+</Text></Pressable>
                  <Text style={[st.name, { marginLeft: 'auto' }]}>{money(priceOf(l) * l.quantity)}</Text>
                </View>
              </Card>
            );
          })}
          <Button title="Add a pickle" variant="secondary" fullWidth onPress={() => setPicking(true)} testID="combo-add-pickle" />

          <SectionTitle>Price and dates</SectionTitle>
          <Card testID="combo-review">
            <Row label="Jars in one combo" value={String(totals.jars)} />
            <Row label="Original total (today's jar prices)" value={money(totals.original)} />
            <Field label="Combo selling price (₹)" value={form.price} onChange={(v) => patch({ price: v.replace(/[^0-9]/g, '') })} keyboardType="numeric" />
            <Row label="Customer saves" value={totals.savings > 0 ? `${money(totals.savings)} (${totals.discountPct}%)` : '—'} />
            <Field label="Start date (optional, YYYY-MM-DD)" value={form.startsOn} onChange={(v) => patch({ startsOn: v.trim() })} />
            <Field label="End date (optional, YYYY-MM-DD)" value={form.endsOn} onChange={(v) => patch({ endsOn: v.trim() })} />
            <Text style={st.muted}>A combo has no stock of its own: it sells while every jar in it is in stock.</Text>
          </Card>
          {error ? <Text style={st.error}>{error}</Text> : problem ? <Text style={st.muted}>{problem}</Text> : null}
          <Button title={form.wasPublished ? 'Save and keep published' : 'Publish combo'} fullWidth loading={busy} disabled={!!problem || busy} onPress={() => save(true)} testID="combo-publish" />
          <Button title={form.wasPublished ? 'Save and unpublish' : 'Save without publishing'} fullWidth variant="secondary" disabled={!!problem || busy} onPress={() => save(false)} testID="combo-save-hidden" />
          <Button title="Cancel" compact variant="secondary" onPress={() => setForm(null)} />
        </>
      )}

      <NewResponsiveSheet visible={picking} title="Add a pickle" onClose={() => setPicking(false)} testID="combo-picker">
        <SearchBox value={query} onChange={setQuery} placeholder="Search pickles" />
        <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
          {matches.map((p) => (
            <Pressable key={p.id} style={st.pick} onPress={() => addProduct(p)} testID={`combo-pick-${p.id}`}>
              <Text style={st.name}>{p.name}</Text>
              <Text style={st.muted}>{p.isAvailable && p.availableJars > 0 ? `${p.availableJars} jars in stock` : 'Out of stock'}</Text>
            </Pressable>
          ))}
          {matches.length === 0 ? <Text style={st.muted}>No pickle matches your search.</Text> : null}
        </ScrollView>
      </NewResponsiveSheet>
    </MfgPage>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  img: { width: 64, height: 64, borderRadius: 14, backgroundColor: '#ECEFEA' },
  banner: { width: '100%', height: 150, borderRadius: 14 },
  name: { fontFamily: Fonts.sansBold, fontSize: 14, color: T.deepGreen },
  muted: { fontFamily: Fonts.sans, fontSize: 11.5, lineHeight: 16, color: T.mutedText },
  error: { fontFamily: Fonts.sansBold, fontSize: 12.5, color: '#B3261E' },
  remove: { fontFamily: Fonts.sansBold, fontSize: 12, color: '#B3261E' },
  qty: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  step: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: T.forestGreen, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontFamily: Fonts.sansBold, fontSize: 18, color: T.forestGreen },
  pick: { minHeight: 48, justifyContent: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#D5EBCB' },
});

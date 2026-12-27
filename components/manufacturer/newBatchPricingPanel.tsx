import React, { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Fonts } from '@/constants/theme';
import { Button } from '@/components/common/Button';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { Card, Chips, ErrorBox, Field, Hero, Loading, MfgPage, Pill, Row, SectionTitle, money, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { fetchBatchPricing, saveBatchPricing, type BatchPricing } from '@/services/newBatchPricingService';
import { parseMoney, priceWarning, sizeCost, suggestedPrice } from '@/services/newBatchPricingRules';
import { MARGIN_PRESETS } from '@/services/newPricingMath';
import { useAppStore } from '@/store/useAppStore';

type Expense = { name: string; amount: string };
const EXPENSES = ['Labour', 'Gas and power', 'Overheads'];
type SizeForm = { packing: string; price: string };

/** Cost Simulator for one production batch: cost and selling price per jar size, saved on the server before the batch can be pushed. */
export default function NewBatchPricingPanel({ batchId }: { batchId: string }) {
  const router = useRouter();
  const showToast = useAppStore((s) => s.showToast);
  const state = useAsyncData<BatchPricing>(() => fetchBatchPricing(batchId), [batchId]);
  const d = state.data;
  const [ingredients, setIngredients] = useState('');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [margin, setMargin] = useState('40'); const [custom, setCustom] = useState('');
  const [forms, setForms] = useState<Record<number, SizeForm>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [belowCost, setBelowCost] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [filledFor, setFilledFor] = useState<string | null>(null);

  // fill once per batch from what is already on record; a later refresh must not wipe what is being typed
  useEffect(() => {
    if (!d || filledFor === d.batchId) return;
    const s = d.saved;
    setIngredients(s ? String(s.enteredMaterial || '') : '');
    const known = (s ? s.expenses : d.suggestedExpenses).map((e) => ({ name: e.name, amount: String(e.amount) }));
    setExpenses([...known, ...EXPENSES.filter((n) => !known.some((k) => k.name === n)).map((name) => ({ name, amount: '' }))]);
    if (s?.targetMargin) { const preset = MARGIN_PRESETS.includes(s.targetMargin as any); setMargin(preset ? String(s.targetMargin) : 'custom'); setCustom(preset ? '' : String(s.targetMargin)); }
    setForms(Object.fromEntries(d.sizes.map((z) => {
      const old = s?.sizes.find((x) => x.grams === z.grams);
      return [z.grams, { packing: String(old?.packingPerJar ?? z.suggestedPackingPerJar ?? ''), price: old ? String(old.price) : '' }];
    })));
    setFilledFor(d.batchId); setDirty(false);
  }, [d, filledFor]);

  const marginPct = margin === 'custom' ? parseMoney(custom) ?? 0 : Number(margin);
  const amounts = [parseMoney(ingredients), ...expenses.map((e) => parseMoney(e.amount))];
  const sharedTotal = (d?.recordedMaterialCost ?? 0) + amounts.reduce((a: number, v) => a + (v ?? 0), 0);
  const badCost = amounts.some((v) => v === null) || Object.values(forms).some((f) => parseMoney(f.packing) === null);
  const rows = (d?.sizes ?? []).map((z) => {
    const f = forms[z.grams] ?? { packing: '', price: '' };
    const c = sizeCost(sharedTotal, d!.producedKg, z.grams, parseMoney(f.packing) ?? 0);
    const suggested = sharedTotal > 0 ? suggestedPrice(c.costPerJar, marginPct) : null;
    // a size that was not packed keeps its current price unless one is typed
    const price = f.price !== '' ? Number(f.price) : z.jars > 0 ? suggested ?? 0 : 0;
    return { ...z, ...c, form: f, suggested, price, ...priceWarning(sharedTotal > 0 ? c.costPerJar : 0, price) };
  });
  const missing = rows.filter((r) => r.jars > 0 && !(r.price >= 1));
  const canSave = !!d && d.packed && !d.published && sharedTotal > 0 && !badCost && missing.length === 0 && !busy;
  const savedOk = !!d?.saved?.matchesPackaging && !dirty;

  const edit = (grams: number, patch: Partial<SizeForm>) => { setDirty(true); setBelowCost(null); setForms((p) => ({ ...p, [grams]: { ...(p[grams] ?? { packing: '', price: '' }), ...patch } })); };

  const save = async (allowBelowCost: boolean) => {
    setBusy(true); setError(null);
    try {
      await saveBatchPricing({
        batchId, otherMaterial: parseMoney(ingredients) ?? 0, targetMargin: marginPct || null, allowBelowCost,
        expenses: expenses.map((e) => ({ name: e.name, amount: parseMoney(e.amount) ?? 0 })).filter((e) => e.amount > 0),
        sizes: rows.filter((r) => r.price >= 1).map((r) => ({ grams: r.grams, price: Math.round(r.price), packingPerJar: r.packingPerJar })),
      });
      setBelowCost(null); setDirty(false);
      // keep the typed figures, and show them as fixed prices from now on
      setForms((p) => Object.fromEntries(rows.map((r) => [r.grams, { packing: p[r.grams]?.packing ?? '', price: r.price >= 1 ? String(Math.round(r.price)) : '' }])));
      showToast('Prices saved for this batch.', 'success');
      await state.reload(false);
    } catch (e: any) {
      if (e?.hint === 'BELOW_COST') setBelowCost(e.message); else setError(e?.message ?? 'Could not save the prices.');
    } finally { setBusy(false); }
  };

  return (
    <MfgPage title="Cost Simulator" state={state} testID="batch-pricing-screen">
      {state.error ? <ErrorBox message={state.error} onRetry={() => state.reload(true)} /> : null}
      {!d && state.loading ? <Loading /> : null}
      {d ? (
        <>
          <Hero kicker={`BATCH ${d.batchCode}`} title={d.productName} sub={`Finished quantity ${d.finishedKg} kg · packed ${rows.filter((r) => r.jars > 0).map((r) => `${r.jars} × ${r.label}`).join(' · ') || 'nothing yet'}`} />
          {!d.packed ? <><Text style={st.warn}>Confirm the packaging first.</Text><Button title="Packaging Calculator →" onPress={() => router.push('/manufacturer/newJarPackaging' as any)} /></> : null}
          {d.published ? <><Text style={st.warn}>This batch is already in customer stock. Change its prices in Customer Shop Stock.</Text><Button title="Customer Shop Stock →" onPress={() => router.push('/manufacturer/newCustomerExploreStock' as any)} /></> : null}

          <SectionTitle>1. Batch cost</SectionTitle>
          <Card>
            <Row label="Ingredients on record (used lots)" value={money(d.recordedMaterialCost)} />
            {d.unpricedLots > 0 ? <Text style={st.warn}>{d.unpricedLots} used lot(s) have no recorded price. Add their cost below.</Text> : null}
            <Field label="Other ingredient cost for this batch (₹)" value={ingredients} onChange={(v) => { setDirty(true); setIngredients(v); }} keyboardType="decimal-pad" />
            {expenses.map((e, i) => (
              <Field key={e.name} label={`${e.name} for this batch (₹)`} value={e.amount} keyboardType="decimal-pad" onChange={(v) => { setDirty(true); setExpenses((p) => p.map((x, j) => (j === i ? { ...x, amount: v } : x))); }} />
            ))}
            <Row label="Shared batch cost" value={money(sharedTotal)} bold />
            <Text style={st.muted}>Shared cost is divided by weight over {d.producedKg} kg produced. Jar, lid and label costs are added per size.</Text>
          </Card>

          <SectionTitle>2. Gross margin</SectionTitle>
          <Chips value={margin} onChange={(v: string) => { setDirty(true); setMargin(v); setForms((p) => Object.fromEntries(Object.entries(p).map(([k, f]) => [k, { ...f, price: '' }]))); }}
            options={[...MARGIN_PRESETS.map((m) => ({ value: String(m), label: `${m}%` })), { value: 'custom', label: 'Custom' }]} />
          {margin === 'custom' ? <Field label="Custom gross margin (%)" value={custom} onChange={(v) => { setDirty(true); setCustom(v); }} keyboardType="decimal-pad" /> : null}

          <SectionTitle>3. Price each jar size</SectionTitle>
          {rows.map((r) => (
            <Card key={r.grams}>
              <View style={st.head}><Text style={st.size}>{r.label} jar</Text><Text style={st.muted}>{r.jars > 0 ? `${r.jars} packed` : 'not packed in this batch'}</Text></View>
              <Field label="Jar, lid, label and packing per jar (₹)" value={r.form.packing} onChange={(v) => edit(r.grams, { packing: v })} keyboardType="decimal-pad" />
              <Row label="Share of batch cost" value={money(r.sharedPerJar)} />
              <Row label="Total cost per jar" value={sharedTotal > 0 ? money(r.costPerJar) : '—'} bold />
              <Field label={`Selling price (₹) · now ${money(r.currentPrice)}`} value={r.form.price !== '' ? r.form.price : r.price ? String(r.price) : ''}
                onChange={(v) => edit(r.grams, { price: v.replace(/[^0-9]/g, '') })} keyboardType="numeric" />
              {r.jars === 0 && !r.price ? <Text style={st.muted}>Not packed: the price stays {money(r.currentPrice)} unless you enter one{r.suggested ? ` (${margin === 'custom' ? custom : margin}% margin would be ${money(r.suggested)})` : ''}.</Text> : null}
              {r.margin != null && r.price > 0 ? <Pill label={r.belowCost ? `Below cost · margin ${r.margin.toFixed(1)}%` : `Gross margin ${r.margin.toFixed(1)}%`} tone={r.belowCost ? 'bad' : r.margin < 15 ? 'warn' : 'good'} /> : null}
            </Card>
          ))}

          {sharedTotal <= 0 && d.packed && !d.published ? <Text style={st.muted}>Enter the batch cost to see costs and suggested prices.</Text> : null}
          {error ? <Text style={st.warn}>{error}</Text> : null}
          {belowCost ? <><Text style={st.warn}>{belowCost}</Text><Button title="Save below cost anyway" variant="secondary" loading={busy} disabled={busy} onPress={() => save(true)} testID="save-below-cost" /></> : null}
          {!d.published ? <Button title={savedOk ? 'Prices saved ✓' : 'Save prices'} fullWidth loading={busy} disabled={!canSave} onPress={() => save(false)} testID="save-batch-pricing" /> : null}
          {savedOk && !d.published ? <Button title="Push to Customer Stock →" fullWidth onPress={() => router.push('/manufacturer/newMakeAvailable' as any)} testID="go-push" /> : null}
          {d.saved && !d.saved.matchesPackaging ? <Text style={st.warn}>The packaging changed since these prices were saved. Save them again.</Text> : null}
        </>
      ) : null}
    </MfgPage>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  size: { fontFamily: Fonts.serif, fontSize: 18, color: T.deepGreen },
  muted: { fontFamily: Fonts.sans, fontSize: 11.5, color: T.mutedText, lineHeight: 16 },
  warn: { fontFamily: Fonts.sansBold, fontSize: 12, color: T.deepGreen, lineHeight: 17 },
});

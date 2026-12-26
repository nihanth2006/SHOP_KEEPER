// Manufacturer-only dialogs of the shop business chat: the quotation builder (create / revise) and the dispatch form.
// The totals shown here are a PREVIEW; the database recomputes them and is the only authority.
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Fonts } from '@/constants/theme';
import { Button } from '@/components/common/Button';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { Field, money } from '@/components/manufacturer/newMfgUi';
import type { QuoteLineInput, ShopBizQuotation, ShopBizRequestItem } from '@/services/newShopBusinessService';
import { previewQuotation } from '@/services/newShopBusinessRules';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (n: number): string => { const d = new Date(Date.now() + n * 86400000); return d.toISOString().slice(0, 10); };

export interface QuoteDraftValues {
  lines: QuoteLineInput[]; deliveryCharge: number; discount: number; taxPercent: number; expectedDispatch: string | null; expectedDelivery: string | null;
  validityDays: number; terms: string; notes: string;
}

export function QuotationBuilderModal({ visible, items, previous, busy, error, onClose, onSubmit }: {
  visible: boolean; items: ShopBizRequestItem[]; previous: ShopBizQuotation | null; busy?: boolean; error?: string | null;
  onClose: () => void; onSubmit: (v: QuoteDraftValues, send: boolean) => void;
}) {
  const usable = useMemo(() => items.filter((i) => !['REJECTED', 'RELEASED'].includes(i.item_status)), [items]);
  const [packets, setPackets] = useState<Record<string, string>>({});
  const [price, setPrice] = useState<Record<string, string>>({});
  const [delivery, setDelivery] = useState('0');
  const [discount, setDiscount] = useState('0');
  const [tax, setTax] = useState('0');
  const [dispatchOn, setDispatchOn] = useState('');
  const [deliverOn, setDeliverOn] = useState('');
  const [validity, setValidity] = useState('7');
  const [terms, setTerms] = useState('');
  const [notes, setNotes] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const pk: Record<string, string> = {}; const pr: Record<string, string> = {};
    for (const i of usable) {
      const prevLine = previous?.items.find((x) => x.request_item_id === i.id);
      pk[i.id] = String(prevLine?.packets ?? i.packets_requested);
      pr[i.id] = String(prevLine?.unit_price_per_kg ?? i.price_per_kg);
    }
    setPackets(pk); setPrice(pr);
    setDelivery(String(previous?.delivery_charge ?? 0)); setDiscount(String(previous?.discount_amount ?? 0)); setTax(String(previous?.tax_percent ?? 0));
    setDispatchOn(previous?.expected_dispatch_date ?? addDays(2)); setDeliverOn(previous?.expected_delivery_date ?? addDays(5));
    setValidity(String(previous?.validity_days ?? 7)); setTerms(previous?.terms ?? 'Payment before dispatch.'); setNotes(previous?.notes ?? ''); setTouched(false);
  }, [visible, usable, previous]);

  const lineInputs = usable.map((i) => ({ packets: Number(packets[i.id] || 0), packetGrams: i.packet_grams, pricePerKg: Number(price[i.id] || 0) }));
  const preview = previewQuotation(lineInputs, delivery, discount, tax);
  const problems: string[] = [...preview.problems];
  usable.forEach((i, idx) => {
    const n = lineInputs[idx].packets;
    if (n > i.packets_requested) problems.push(`${i.product_name} ${i.packet_grams} g: at most ${i.packets_requested} packets were requested.`);
    if (n > 0 && !(lineInputs[idx].pricePerKg > 0)) problems.push(`${i.product_name} ${i.packet_grams} g: enter a price per kg.`);
  });
  if (!DATE_RE.test(dispatchOn) && dispatchOn) problems.push('Dispatch date must look like 2026-12-31.');
  if (!DATE_RE.test(deliverOn) && deliverOn) problems.push('Delivery date must look like 2026-12-31.');
  const vd = Number(validity);
  if (!(vd >= 1 && vd <= 30)) problems.push('Validity must be 1 to 30 days.');

  const submit = (send: boolean) => {
    setTouched(true);
    if (problems.length) return;
    onSubmit({
      lines: usable.map((i, idx) => ({ requestItemId: i.id, packets: lineInputs[idx].packets, pricePerKg: lineInputs[idx].pricePerKg })).filter((l) => l.packets > 0),
      deliveryCharge: preview.delivery, discount: preview.discount, taxPercent: Number(tax) || 0,
      expectedDispatch: dispatchOn || null, expectedDelivery: deliverOn || null, validityDays: vd, terms, notes,
    }, send);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={s.sheet} testID="shopbiz-quote-builder">
          <View style={s.head}><Text style={s.title}>{previous ? 'Revise quotation' : 'Prepare quotation'}</Text><Pressable onPress={onClose} hitSlop={10}><Text style={s.close}>Close</Text></Pressable></View>
          <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
            <Text style={s.hint}>Set the final packets and wholesale price per kg for each pack size. The shop owner can only accept exactly what you send; quantities cannot exceed the request.</Text>
            {usable.map((i, idx) => (
              <View key={i.id} style={s.line}>
                <Text style={s.lineTitle}>{i.product_name} · {i.packet_grams} g</Text>
                <Text style={s.lineSub}>Batch {i.batch_code} · requested {i.packets_requested} packets</Text>
                <View style={s.pair}>
                  <View style={{ flex: 1 }}><Field label="Packets" value={packets[i.id] ?? ''} onChange={(v) => setPackets({ ...packets, [i.id]: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" /></View>
                  <View style={{ flex: 1 }}><Field label="Price per kg (₹)" value={price[i.id] ?? ''} onChange={(v) => setPrice({ ...price, [i.id]: v.replace(/[^0-9.]/g, '') })} keyboardType="decimal-pad" /></View>
                </View>
                <Text style={s.lineSub}>{preview.lines[idx]?.kg ?? 0} kg → {money(preview.lines[idx]?.amount ?? 0)}</Text>
              </View>
            ))}
            <View style={s.pair}>
              <View style={{ flex: 1 }}><Field label="Delivery charges (₹)" value={delivery} onChange={(v) => setDelivery(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" /></View>
              <View style={{ flex: 1 }}><Field label="Discount (₹)" value={discount} onChange={(v) => setDiscount(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" /></View>
            </View>
            <View style={s.pair}>
              <View style={{ flex: 1 }}><Field label="Tax % (if applicable)" value={tax} onChange={(v) => setTax(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" /></View>
              <View style={{ flex: 1 }}><Field label="Valid for (days)" value={validity} onChange={(v) => setValidity(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" /></View>
            </View>
            <View style={s.pair}>
              <View style={{ flex: 1 }}><Field label="Expected dispatch" value={dispatchOn} onChange={setDispatchOn} placeholder="YYYY-MM-DD" /></View>
              <View style={{ flex: 1 }}><Field label="Expected delivery" value={deliverOn} onChange={setDeliverOn} placeholder="YYYY-MM-DD" /></View>
            </View>
            <Field label="Terms" value={terms} onChange={setTerms} multiline />
            <Field label="Notes for the shop owner (optional)" value={notes} onChange={setNotes} multiline />
            <View style={s.totals}>
              <Tot l="Items subtotal" v={money(preview.subtotal)} />
              {preview.discount > 0 ? <Tot l="Discount" v={`− ${money(preview.discount)}`} /> : null}
              {preview.taxAmount > 0 ? <Tot l={`Tax (${Number(tax) || 0}%)`} v={money(preview.taxAmount)} /> : null}
              {preview.delivery > 0 ? <Tot l="Delivery charges" v={money(preview.delivery)} /> : null}
              <Tot l={`Final payable · ${preview.totalKg} kg`} v={money(preview.finalPayable)} bold />
              <Text style={s.lineSub}>Preview only. The server recalculates these amounts when you save.</Text>
            </View>
            {touched && problems.length ? <View style={s.errBox}>{problems.slice(0, 4).map((p) => <Text key={p} style={s.errText}>• {p}</Text>)}</View> : null}
            {error ? <View style={s.errBox}><Text style={s.errText}>{error}</Text></View> : null}
          </ScrollView>
          <View style={s.actions}>
            <View style={{ flex: 1 }}><Button title="Save draft" variant="secondary" disabled={busy} onPress={() => submit(false)} testID="shopbiz-quote-save-draft" /></View>
            <View style={{ flex: 1 }}><Button title={previous ? 'Send revised quotation' : 'Send quotation'} loading={busy} disabled={busy} onPress={() => submit(true)} testID="shopbiz-quote-send" /></View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const Tot = ({ l, v, bold }: { l: string; v: string; bold?: boolean }) => (
  <View style={s.totRow}><Text style={[s.totL, bold && { fontFamily: Fonts.sansBold, color: T.deepGreen }]}>{l}</Text><Text style={[s.totV, bold && { fontFamily: Fonts.serif, fontSize: 18 }]}>{v}</Text></View>
);

// ---------------------------------------------------------------- dispatch (actual packed packets + transport details)
export function DispatchDialog({ visible, items, busy, error, onClose, onSubmit }: {
  visible: boolean; items: ShopBizRequestItem[]; busy?: boolean; error?: string | null; onClose: () => void;
  onSubmit: (payload: { courierPartner: string; trackingReference: string; dispatched: Record<string, number> }) => void;
}) {
  const lines = useMemo(() => items.filter((i) => i.item_status === 'APPROVED' && i.packets_approved > 0), [items]);
  const [courier, setCourier] = useState('');
  const [tracking, setTracking] = useState('');
  const [packed, setPacked] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (visible) { setCourier(''); setTracking(''); setTouched(false); setPacked(Object.fromEntries(lines.map((i) => [i.id, String(i.packets_approved)]))); } }, [visible, lines]);
  const problems: string[] = [];
  if (courier.trim().length < 2) problems.push('Enter the courier or vehicle used.');
  lines.forEach((i) => { const n = Number(packed[i.id]); if (!Number.isInteger(n) || n < 0 || n > i.packets_approved) problems.push(`${i.product_name} ${i.packet_grams} g: enter 0 to ${i.packets_approved} packets.`); });
  if (lines.length && lines.every((i) => Number(packed[i.id]) === 0)) problems.push('Dispatch at least one packet.');
  const short = lines.some((i) => Number(packed[i.id]) < i.packets_approved);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={s.sheet} testID="shopbiz-dispatch-dialog">
          <View style={s.head}><Text style={s.title}>Dispatch order</Text><Pressable onPress={onClose} hitSlop={10}><Text style={s.close}>Close</Text></Pressable></View>
          <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
            <Text style={s.hint}>Record what you actually packed. The shop owner confirms what arrives, and only that quantity enters their stock under your batch ID.</Text>
            {lines.map((i) => (
              <View key={i.id} style={s.line}>
                <Text style={s.lineTitle}>{i.product_name} · {i.packet_grams} g</Text>
                <Text style={s.lineSub}>Batch {i.batch_code} · approved {i.packets_approved} packets</Text>
                <Field label="Packets packed and dispatched" value={packed[i.id] ?? ''} onChange={(v) => setPacked({ ...packed, [i.id]: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" />
              </View>
            ))}
            <Field label="Courier / vehicle" value={courier} onChange={setCourier} placeholder="e.g. DTDC, own vehicle AP09 1234" />
            <Field label="Tracking / reference (optional)" value={tracking} onChange={setTracking} />
            {short ? <Text style={s.errText}>Fewer packets than approved will be recorded as a shortfall for this paid order. Settle it with the shop owner in the chat.</Text> : null}
            {touched && problems.length ? <View style={s.errBox}>{problems.slice(0, 4).map((p) => <Text key={p} style={s.errText}>• {p}</Text>)}</View> : null}
            {error ? <View style={s.errBox}><Text style={s.errText}>{error}</Text></View> : null}
          </ScrollView>
          <View style={s.actions}>
            <View style={{ flex: 1 }}><Button title="Cancel" variant="secondary" onPress={onClose} /></View>
            <View style={{ flex: 1 }}><Button title="Mark dispatched" loading={busy} disabled={busy} testID="shopbiz-dispatch-confirm" onPress={() => {
              setTouched(true);
              if (problems.length) return;
              onSubmit({ courierPartner: courier.trim(), trackingReference: tracking.trim(), dispatched: Object.fromEntries(lines.map((i) => [i.id, Number(packed[i.id])])) });
            }} /></View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '92%', backgroundColor: '#FFF8E6', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: Fonts.serif, fontSize: 20, color: T.deepGreen },
  close: { fontFamily: Fonts.sansBold, fontSize: 13, color: '#148A3A' },
  hint: { fontFamily: Fonts.sans, fontSize: 12, color: T.mutedText, lineHeight: 17 },
  line: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: '#DBF1DE', padding: 12, gap: 6 },
  lineTitle: { fontFamily: Fonts.sansBold, fontSize: 13.5, color: T.deepGreen },
  lineSub: { fontFamily: Fonts.sans, fontSize: 11.5, color: T.mutedText },
  pair: { flexDirection: 'row', gap: 10 },
  totals: { backgroundColor: '#E6F6E9', borderRadius: 14, padding: 12, gap: 6 },
  totRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totL: { fontFamily: Fonts.sans, fontSize: 12.5, color: T.mutedText },
  totV: { fontFamily: Fonts.sansBold, fontSize: 13.5, color: T.deepGreen },
  errBox: { backgroundColor: '#FFF1EC', borderColor: '#C9482B', borderWidth: 1, borderRadius: 12, padding: 10, gap: 3 },
  errText: { fontFamily: Fonts.sansMedium, fontSize: 12, color: '#7A2410', lineHeight: 17 },
  actions: { flexDirection: 'row', gap: 10 },
});

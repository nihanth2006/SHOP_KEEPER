import React, { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Text, View } from '@/theme/newThemedReactNative';
import { Button } from '@/components/common/Button';
import { Card, Empty, ErrorBox, Field, Hero, Loading, MfgPage, ReasonDialog, Row, SectionTitle, fmtDate, fmtQty, money, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { DispatchFacts } from '@/components/shopbiz/newFulfilManufacturerPanels';
import { DiscrepancyCard, FilePicker, HistoryCard, StageTimeline, fs } from '@/components/shopbiz/newFulfilUi';
import { useRealtimeReload } from '@/components/shopowner/newShopUi';
import { cancelShopRequest } from '@/services/newMfgRedesignService';
import { packetLabel } from '@/services/newPacketConversion';
import { paymentLabel } from '@/services/newShopBusinessRules';
import { newShopBusinessService } from '@/services/newShopBusinessService';
import { awaitsReceipt, checkReceipt, coverage, fulfilLabel, kgOf, type ReceiptEntry } from '@/services/newShopFulfilmentRules';
import { newShopFulfilmentService, type FulfilDetail, type FulfilPhoto } from '@/services/newShopFulfilmentService';
import { useAppStore } from '@/store/useAppStore';

/** Delivery tracking of one order. The receipt form is the only place where delivered packets become shop stock. */
export default function NewShopOrderTrackingScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const showToast = useAppStore((s) => s.showToast);
  const data = useAsyncData(async () => (id ? newShopFulfilmentService.detail(id) : null), [id]);
  useRealtimeReload(['new_shop_requests'], () => { void data.reload(false); });
  const [busy, setBusy] = useState<string | null>(null);
  const [cancel, setCancel] = useState(false);
  const [history, setHistory] = useState(false);
  const d = data.data; const o = d?.order; const stage = String(o?.fulfilment_status ?? '');
  const run = async (key: string, fn: () => Promise<any>, ok: string) => {
    setBusy(key);
    try { await fn(); showToast(ok, 'success'); } catch (e: any) { showToast(e?.message ?? 'That did not work.', 'error'); } finally { await data.reload(false); setBusy(null); }
  };
  const chat = async () => {
    setBusy('chat');
    try { const cid = d?.conversation_id ?? await newShopBusinessService.ensureConversation(id!); router.push({ pathname: '/shop-owner/newShopBusinessChat', params: { id: cid } } as any); } catch (e: any) { showToast(e?.message ?? 'Could not open the chat.', 'error'); } finally { setBusy(null); }
  };
  const toPay = ['QUOTED', 'QUOTATION_ACCEPTED', 'PAYMENT_PENDING'].includes(stage);
  const received = stage === 'RECEIVED' || stage === 'COMPLETED';
  const lines = (d?.items ?? []).filter((i) => !['REJECTED'].includes(i.item_status));
  return (
    <MfgPage title={o?.request_no ?? 'Order'} state={data} testID="shop-order-tracking-screen">
      {data.error ? <ErrorBox message={data.error} onRetry={() => data.reload(true)} /> : null}
      {data.loading && !d ? <Loading /> : null}
      {!data.loading && !data.error && !d ? <Empty icon="document-text-outline" title="Order not found" /> : null}
      {d && o ? (
        <>
          <Hero kicker={(o.manufacturer_name ?? 'Manufacturer').toUpperCase()} title={fulfilLabel(stage, d.dispatch?.status)} sub={d.dispatch?.expected_delivery_date && awaitsReceipt(stage) ? `Expected ${fmtDate(d.dispatch.expected_delivery_date)}` : `${money(Number(d.quotation?.final_payable ?? o.total_amount))} · ${d.payment ? paymentLabel(d.payment.status).toLowerCase() : 'no payment yet'}`} />
          {awaitsReceipt(stage) ? <ReceiptForm d={d} onDone={() => data.reload(false)} /> : null}
          {d.dispatch ? <><SectionTitle>Delivery {d.dispatch.dispatch_no}</SectionTitle><Card testID="shop-dispatch-facts"><DispatchFacts d={d} /></Card></> : null}
          {received ? (
            <Card testID="shop-received-lines">
              <Text style={fs.title}>What you confirmed</Text>
              {d.dispatch_lines.map((l) => <View key={l.id} style={fs.block}><Text style={fs.line}>{l.product_name} · {packetLabel(l.packet_grams)}</Text><Text style={fs.muted}>Batch {l.batch_code} · best before {fmtDate(l.expiry_date)}</Text>
                <Row label={`Sent ${l.packets_dispatched}`} value={`${l.packets_received} added${l.packets_damaged ? ` · ${l.packets_damaged} damaged` : ''}${l.packets_missing ? ` · ${l.packets_missing} missing` : ''}`} bold /></View>)}
              <Button title="View in My Stock" compact variant="secondary" onPress={() => router.push('/shop-owner/newShopStock' as any)} />
            </Card>
          ) : null}
          {d.discrepancies.length ? <SectionTitle>Reported differences</SectionTitle> : null}
          {d.discrepancies.map((x) => <DiscrepancyCard key={x.id} x={x}>{x.status !== 'RESOLVED' ? <Button title="Settled, close this" compact variant="secondary" disabled={!!busy} loading={busy === x.id} onPress={() => run(x.id, () => newShopFulfilmentService.resolve(x.id), 'Difference closed.')} testID="shop-resolve-discrepancy" /> : null}</DiscrepancyCard>)}
          <SectionTitle>Progress</SectionTitle>
          <Card><StageTimeline d={d} /></Card>
          <SectionTitle>Products and batches</SectionTitle>
          <Card testID="shop-order-items">
            {lines.map((i) => { const c = coverage(i, d.allocations); const live = d.allocations.filter((a) => a.request_item_id === i.id && a.status !== 'HELD'); const n = i.packets_approved || i.packets_requested; return (
              <View key={i.id} style={fs.block}>
                <Text style={fs.line}>{i.product_name} · {n} × {packetLabel(i.packet_grams)}</Text>
                <Text style={fs.muted}>{fmtQty(kgOf(n, i.packet_grams), 'kg')} · {money(i.line_amount)}{c.allocated ? ` · ${c.allocated} allocated` : ''}{c.packed ? ` · ${c.packed} packed` : ''}</Text>
                {live.map((a) => <Text key={a.id} style={fs.muted}>Batch {a.batch_code}: {a.packets} packets, best before {fmtDate(a.expiry_date)}</Text>)}
                {i.packets_short > 0 ? <Text style={fs.bad}>{i.packets_short} packets will not be supplied: {i.short_reason}</Text> : null}
              </View>); })}
            {d.batches.map((b) => <Text key={b.id} style={fs.muted}>{b.product_name}: new batch {b.batch_code} · {b.status === 'PLANNED' ? 'planned' : b.status === 'IN_PRODUCTION' ? 'in production' : b.status === 'COMPLETED' ? 'finished' : 'not usable'}</Text>)}
          </Card>
          <View style={fs.actions}>
            <Button title={stage === 'QUOTED' ? 'Review the quotation' : toPay ? 'Pay in business chat' : 'Open business chat'} compact variant={toPay ? 'primary' : 'secondary'} loading={busy === 'chat'} disabled={!!busy} onPress={chat} testID="shop-order-chat" />
            <Button title={history ? 'Hide history' : 'Full history'} compact variant="secondary" onPress={() => setHistory(!history)} />
            {['SUBMITTED', 'ACCEPTED', 'REVISION_REQUESTED', 'APPROVED'].includes(o.status) ? <Button title="Cancel order" compact variant="danger" disabled={!!busy} onPress={() => setCancel(true)} /> : null}
          </View>
          {history ? <HistoryCard d={d} /> : null}
        </>
      ) : null}
      <ReasonDialog visible={cancel} danger title="Cancel this order?" message={stage === 'PAID' ? 'You have paid. The manufacturer will owe you a refund.' : 'Reserved stock goes back to the manufacturer.'} confirmLabel="Cancel order" onCancel={() => setCancel(false)} onConfirm={(r) => { setCancel(false); void run('cancel', () => cancelShopRequest(id!, r), 'Order cancelled.'); }} />
    </MfgPage>
  );
}

/** Packets are typed by the person who counted them: nothing is filled in until they say so. */
function ReceiptForm({ d, onDone }: { d: FulfilDetail; onDone: () => Promise<void> }) {
  const showToast = useAppStore((s) => s.showToast);
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState<Record<string, ReceiptEntry>>({});
  const [photos, setPhotos] = useState<Record<string, FulfilPhoto[]>>({});
  const [note, setNote] = useState(''); const [busy, setBusy] = useState(false); const [tried, setTried] = useState(false); const [ask, setAsk] = useState(false);
  useEffect(() => { setVals({}); setPhotos({}); setTried(false); }, [d.dispatch?.id]);
  const lines = d.dispatch_lines; const c = checkReceipt(lines, vals);
  const set = (id: string, p: Partial<ReceiptEntry>) => setVals((v) => ({ ...v, [id]: { ...(v[id] ?? { received: '', damaged: '', remarks: '' }), ...p } }));
  const send = async () => {
    setAsk(false); setBusy(true);
    try {
      const r = await newShopFulfilmentService.receive(String(d.order.id), lines.map((l) => ({ lineId: l.id, received: Number(vals[l.id].received), damaged: Number(vals[l.id].damaged || 0), remarks: vals[l.id].remarks.trim(), images: photos[l.id] ?? [] })), note.trim());
      showToast(r.duplicate ? 'This delivery was already confirmed.' : `${r.addedPackets} packets added to My Stock.${r.discrepancy ? ' The manufacturer was told about the difference.' : ''}`, 'success');
      await onDone();
    } catch (e: any) { showToast(e?.message ?? 'The receipt was not saved.', 'error'); } finally { setBusy(false); }
  };
  if (!open) return (
    <Card testID="shop-receipt-start">
      <Text style={fs.title}>Has the order arrived?</Text>
      <Text style={fs.muted}>Count the packets first. Only what you confirm is added to your stock.</Text>
      <Button title="Confirm receipt" onPress={() => setOpen(true)} testID="shop-confirm-receipt-open" />
    </Card>
  );
  return (
    <Card testID="shop-receipt-form">
      <View style={fs.head}><Text style={fs.title}>What arrived?</Text><Button title="All arrived in good condition" compact variant="secondary" onPress={() => setVals(Object.fromEntries(lines.map((l) => [l.id, { received: String(l.packets_dispatched), damaged: '', remarks: '' }])))} testID="shop-receipt-all" /></View>
      {lines.map((l) => {
        const e = vals[l.id]; const gap = (c.missing[l.id] ?? 0) + Number(e?.damaged || 0);
        return (
          <View key={l.id} style={fs.block}>
            <Text style={fs.line}>{l.product_name} · {packetLabel(l.packet_grams)}</Text>
            <Text style={fs.muted}>Batch {l.batch_code} · {l.packets_dispatched} packets sent</Text>
            <View style={fs.pair}>
              <View style={{ flex: 1 }}><Field label="Received, good" value={e?.received ?? ''} onChange={(v) => set(l.id, { received: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" placeholder="Count" /></View>
              <View style={{ flex: 1 }}><Field label="Damaged" value={e?.damaged ?? ''} onChange={(v) => set(l.id, { damaged: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" placeholder="0" /></View>
              <View style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: 10 }}><Text style={(c.missing[l.id] ?? 0) > 0 ? fs.bad : fs.muted}>Missing {e?.received ? c.missing[l.id] ?? '—' : '—'}</Text></View>
            </View>
            {gap > 0 ? <><Field label="What was wrong?" value={e?.remarks ?? ''} onChange={(v) => set(l.id, { remarks: v })} multiline /><FilePicker conversationId={d.conversation_id} files={photos[l.id] ?? []} onChange={(f) => setPhotos((p) => ({ ...p, [l.id]: f }))} max={5} label="Add photo" onError={(m) => showToast(m, 'error')} /></> : null}
            {tried && c.errors[l.id] ? <Text style={fs.bad}>{c.errors[l.id]}</Text> : null}
          </View>
        );
      })}
      <Field label="Note (optional)" value={note} onChange={setNote} />
      <Row label="Will be added to My Stock" value={`${c.accepted} packets · ${fmtQty(c.acceptedKg, 'kg')}`} bold />
      <Button title="Confirm receipt" loading={busy} disabled={busy} onPress={() => { setTried(true); if (c.ok) setAsk(true); }} testID="shop-receipt-submit" />
      <ReasonDialog visible={ask} title="Add these packets to your stock?" requireReason={false} confirmLabel="Confirm" onCancel={() => setAsk(false)} onConfirm={send}
        message={`${c.accepted} packets (${fmtQty(c.acceptedKg, 'kg')}) in good condition.${c.damaged + c.lost > 0 ? ` ${c.damaged} damaged and ${c.lost} missing will be reported to the manufacturer.` : ''} This can be confirmed only once.`} />
    </Card>
  );
}

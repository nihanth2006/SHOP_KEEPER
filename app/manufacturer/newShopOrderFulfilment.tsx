import React, { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Text, View } from '@/theme/newThemedReactNative';
import { Button } from '@/components/common/Button';
import { Card, Chips, Empty, ErrorBox, Hero, Loading, MfgPage, ReasonDialog, Row, fmtDate, fmtQty, money, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { BatchesPanel, DispatchPanel, PackagingPanel, type Run } from '@/components/shopbiz/newFulfilManufacturerPanels';
import { HistoryCard, StagePill, StageTimeline, fs } from '@/components/shopbiz/newFulfilUi';
import { useRealtimeReload } from '@/components/shopowner/newShopUi';
import { reviewShopRequest } from '@/services/newMfgRedesignService';
import { packetLabel } from '@/services/newPacketConversion';
import { paymentLabel } from '@/services/newShopBusinessRules';
import { newShopBusinessService } from '@/services/newShopBusinessService';
import { fulfilLabel, kgOf, mfgSection } from '@/services/newShopFulfilmentRules';
import { newShopFulfilmentService } from '@/services/newShopFulfilmentService';
import { useAppStore } from '@/store/useAppStore';

type Tab = 'order' | 'batches' | 'packaging' | 'dispatch' | 'history';
const TAB_FOR: Record<string, Tab> = { paid: 'batches', allocation: 'batches', packaging: 'packaging', ready: 'dispatch', dispatched: 'dispatch', completed: 'dispatch' };

/** One shop order for the manufacturer. Every stage has its own tab, and the tab of the current stage opens first. */
export default function NewShopOrderFulfilmentScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const showToast = useAppStore((s) => s.showToast);
  const data = useAsyncData(async () => (id ? newShopFulfilmentService.detail(id) : null), [id]);
  useRealtimeReload(['new_shop_requests'], () => { void data.reload(false); });
  const [tab, setTab] = useState<Tab | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dlg, setDlg] = useState<'reject' | 'cancel' | null>(null);
  const d = data.data; const o = d?.order; const stage = String(o?.fulfilment_status ?? '');
  const section = o ? mfgSection({ stage, status: o.status }) : 'new';
  const paid = !!TAB_FOR[section];
  const at: Tab = tab ?? TAB_FOR[section] ?? 'order';
  const run: Run = async (key, fn, ok) => {
    setBusy(key);
    try { await fn(); showToast(ok, 'success'); setTab(null); return true; } catch (e: any) { showToast(e?.message ?? 'That did not work.', 'error'); return false; } finally { await data.reload(false); setBusy(null); }
  };
  const openChat = async () => {
    setBusy('chat');
    try { const cid = d?.conversation_id ?? await newShopBusinessService.ensureConversation(id!); router.push({ pathname: '/manufacturer/newShopChatConversation', params: { id: cid } } as any); } catch (e: any) { showToast(e?.message ?? 'Could not open the chat.', 'error'); } finally { setBusy(null); }
  };
  const lines = (d?.items ?? []).filter((i) => i.item_status !== 'REJECTED' || section === 'closed');
  const count = (i: (typeof lines)[number]) => i.packets_approved || i.packets_requested;
  return (
    <MfgPage title={o?.request_no ?? 'Shop order'} state={data} testID="fulfil-order-screen">
      {data.error ? <ErrorBox message={data.error} onRetry={() => data.reload(true)} /> : null}
      {data.loading && !d ? <Loading /> : null}
      {!data.loading && !data.error && !d ? <Empty icon="document-text-outline" title="Order not found" /> : null}
      {d && o ? (
        <>
          <Hero kicker={`SHOP ID ${o.shop_code ?? o.shop_number}`} title={o.shop_name} sub={fulfilLabel(stage, d.dispatch?.status)} />
          {paid ? <Chips value={at} onChange={setTab} options={[{ value: 'batches', label: 'Batches' }, { value: 'packaging', label: 'Packaging' }, { value: 'dispatch', label: 'Dispatch' }, { value: 'order', label: 'Order' }, { value: 'history', label: 'History' }]} />
            : <Chips value={at} onChange={setTab} options={[{ value: 'order', label: 'Order' }, { value: 'history', label: 'History' }]} />}
          {at === 'batches' ? <BatchesPanel d={d} busy={busy} run={run} toast={showToast} /> : null}
          {at === 'packaging' ? <PackagingPanel d={d} busy={busy} run={run} toast={showToast} /> : null}
          {at === 'dispatch' ? <DispatchPanel d={d} busy={busy} run={run} toast={showToast} /> : null}
          {at === 'history' ? <HistoryCard d={d} /> : null}
          {at === 'order' ? (
            <>
              <Card>
                <View style={fs.head}><Text style={fs.title}>Products</Text><StagePill stage={stage} delivery={d.dispatch?.status} /></View>
                {lines.map((i) => <Row key={i.id} label={`${i.product_name} · ${count(i)} × ${packetLabel(i.packet_grams)}`} value={`${fmtQty(kgOf(count(i), i.packet_grams), 'kg')} · ${money(i.line_amount)}`} />)}
                {lines.some((i) => i.made_to_order) ? <Text style={fs.muted}>The shop asked for more than the ready stock and accepts production for it.</Text> : null}
                <Row label={d.quotation ? `Payable · ${d.quotation.quote_no}` : 'Expected amount'} value={money(Number(d.quotation?.final_payable ?? o.total_amount))} bold />
                <Row label="Payment" value={d.payment ? paymentLabel(d.payment.status) : 'Not requested yet'} />
                {d.payment?.razorpay_payment_id && d.payment.paid_at ? <Row label="Payment reference" value={d.payment.razorpay_payment_id} /> : null}
                {d.quotation?.expected_preparation_date ? <Row label="Prepare by" value={fmtDate(d.quotation.expected_preparation_date)} /> : null}
                {d.quotation?.expected_delivery_date ? <Row label="Promised delivery" value={fmtDate(d.quotation.expected_delivery_date)} /> : null}
              </Card>
              <Card>
                <Text style={fs.title}>Shop</Text>
                <Row label="Shop number" value={String(o.shop_number ?? '—')} /><Row label="Phone" value={String(o.shop_phone ?? '—')} />
                <Text style={fs.muted}>Deliver to: {o.delivery_address}</Text>
                {o.notes ? <Text style={fs.line}>Note: {o.notes}</Text> : null}
              </Card>
              <Card><StageTimeline d={d} /></Card>
            </>
          ) : null}
          <View style={fs.actions}>
            <Button title={section === 'new' ? 'Open chat and send a quotation' : 'Open business chat'} compact variant={section === 'new' ? 'primary' : 'secondary'} loading={busy === 'chat'} disabled={!!busy} onPress={openChat} testID="fulfil-open-chat" />
            {['REQUESTED', 'QUOTED'].includes(stage) ? <Button title="Reject request" compact variant="danger" disabled={!!busy} onPress={() => setDlg('reject')} testID="fulfil-reject" /> : null}
            {['APPROVED', 'PREPARING'].includes(o.status) && at === 'order' ? <Button title="Cancel order" compact variant="danger" disabled={!!busy} onPress={() => setDlg('cancel')} /> : null}
          </View>
        </>
      ) : null}
      <ReasonDialog visible={dlg === 'reject'} danger title="Reject this request?" message="The shop owner is told your reason." confirmLabel="Reject" onCancel={() => setDlg(null)} onConfirm={(r) => { setDlg(null); void run('reject', () => reviewShopRequest(id!, 'REJECT', r), 'Request rejected.'); }} />
      <ReasonDialog visible={dlg === 'cancel'} danger title="Cancel this order?" message={paid ? 'The shop owner has paid. All reserved stock is released and a refund becomes due; send it from the payment card in the chat.' : 'The reserved stock is released and the unpaid payment request is cancelled.'} confirmLabel="Cancel order" onCancel={() => setDlg(null)}
        onConfirm={(r) => { setDlg(null); void run('cancel', () => reviewShopRequest(id!, 'CANCEL', r), paid ? 'Order cancelled. The refund is now due.' : 'Order cancelled.'); }} />
    </MfgPage>
  );
}

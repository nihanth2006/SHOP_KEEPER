// Manufacturer <-> Shop Owner business chat · one conversation per outlet stock request.
// Same screen for both roles (role comes from the server's viewer_role): realtime chat, attachments, quotation cards,
// payment card with Razorpay Pay Now, and the packing / dispatch / receipt progress of the order.
// All business changes are database RPCs or the new-shop-payments Edge Function; this screen only asks and then shows what the server confirms.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import NewFreshItem from '@/components/motion/newFreshItem';
import NewMessageJump from '@/components/motion/newMessageJump';
import { useFreshIds } from '@/components/motion/newMotionHooks';
import { isNearEnd } from '@/services/newMotionRules';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '@/constants/theme';
import { TopBar } from '@/components/common/TopBar';
import { Button } from '@/components/common/Button';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { ErrorBox, ReasonDialog, Row, fmtDate, money } from '@/components/manufacturer/newMfgUi';
import { ChatBubble, Composer, OrderPill, PaymentCard, PaymentPill, QuotationCard, QuotationPill } from '@/components/shopbiz/newShopBizUi';
import { DispatchDialog, QuotationBuilderModal, type QuoteDraftValues } from '@/components/shopbiz/newShopBizManufacturerDialogs';
import { pickChatAttachment } from '@/services/newChatFilePicker';
import { newShopBusinessService, type ShopBizDetail, type ShopBizMessage, type ShopBizPaymentRequest } from '@/services/newShopBusinessService';
import { deriveStage, nextFulfilmentStep, stageLabel, type ShopBizRole } from '@/services/newShopBusinessRules';
import { useAppStore } from '@/store/useAppStore';

type Dialog = null | 'reject_quote' | 'revision' | 'withdraw' | 'cancel_order' | 'reject_request' | 'quote_builder' | 'dispatch';

export function NewShopBizWorkspace({ role }: { role: ShopBizRole }) {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const showToast = useAppStore((s) => s.showToast);
  const customerUser = useAppStore((s) => s.customerUser);
  const [detail, setDetail] = useState<ShopBizDetail | null>(null);
  const [messages, setMessages] = useState<ShopBizMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const scroller = useRef<any>(null);
  const initial = useRef(true);
  // Set once the history has loaded: only messages that arrive after that slide in.
  const [historyReady, setHistoryReady] = useState(false);
  const nearEnd = useRef(true);
  const [unseen, setUnseen] = useState(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const loadDetail = useCallback(async (isRefresh = false) => {
    if (!id) return;
    if (isRefresh) setRefreshing(true);
    try {
      const d = await newShopBusinessService.detail(id);
      if (alive.current) { setDetail(d); setError(null); }
    } catch (e: any) { if (alive.current) setError(e?.message ?? 'Could not load this conversation.'); }
    finally { if (alive.current) { setLoading(false); setRefreshing(false); } }
  }, [id]);

  const mergeMessage = useCallback((m: ShopBizMessage) => {
    setMessages((prev) => {
      const i = prev.findIndex((x) => x.id === m.id);
      if (i >= 0) { const next = prev.slice(); next[i] = m; return next; }
      return [...prev, m].sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
  }, []);

  const loadMessages = useCallback(async () => {
    if (!id) return;
    try { const list = await newShopBusinessService.messages(id); if (alive.current) { setMessages(list); setHistoryReady(true); } } catch (e: any) { if (alive.current) setError(e?.message ?? 'Could not load messages.'); }
  }, [id]);

  // first load + realtime
  useEffect(() => {
    void loadDetail(); void loadMessages();
  }, [loadDetail, loadMessages]);
  const requestId = (detail?.request?.id as string | undefined) ?? null;
  useEffect(() => {
    if (!id) return;
    return newShopBusinessService.subscribeConversation(id, requestId, {
      message: (m) => { mergeMessage(m); },
      refresh: () => { void loadDetail(); },
    });
  }, [id, requestId, mergeMessage, loadDetail]);

  // read receipts: whenever messages from the other side are on screen
  const unreadFromOther = useMemo(() => messages.filter((m) => m.sender_role !== role && m.sender_role !== 'system' && m.delivery_status !== 'read').length, [messages, role]);
  useEffect(() => { if (id && !loading && unreadFromOther >= 0 && messages.length) void newShopBusinessService.markRead(id).catch(() => undefined); }, [id, loading, messages.length, unreadFromOther]);

  // the shop owner opening a SENT quotation marks it VIEWED
  const quotations = detail?.quotations ?? [];
  const latestQ = quotations.length ? quotations[quotations.length - 1] : null;
  useEffect(() => {
    if (role === 'shop_owner' && latestQ?.status === 'SENT') void newShopBusinessService.markQuotationViewed(latestQ.id).then(() => loadDetail()).catch(() => undefined);
  }, [role, latestQ?.id, latestQ?.status, loadDetail]);

  const fresh = useFreshIds(useMemo(() => messages.map((m) => m.id), [messages]), historyReady, true);
  // A quotation or payment card is drawn a moment after its message, once the server has returned its details.
  const arrived = useRef(new Set<string>());
  fresh.forEach((m) => arrived.current.add(m));
  // Scroll to the newest message, unless the reader is further up: then a chip offers to jump down.
  const lastCount = useRef(0);
  useEffect(() => {
    if (!messages.length) return;
    const added = messages.length - lastCount.current;
    lastCount.current = messages.length;
    const mine = messages[messages.length - 1]?.sender_role === role;
    if (!initial.current && added > 0 && !nearEnd.current && !mine) { setUnseen((n) => n + added); return; }
    const t = setTimeout(() => scroller.current?.scrollToEnd?.({ animated: !initial.current }), 60);
    initial.current = false;
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, quotations.length]);

  const payments = detail?.payment_requests ?? [];
  const livePayment: ShopBizPaymentRequest | null = useMemo(() => [...payments].reverse().find((p) => !['PAYMENT_EXPIRED', 'PAYMENT_REFUNDED'].includes(p.status)) ?? payments[payments.length - 1] ?? null, [payments]);
  const items = detail?.items ?? [];
  const order = (detail?.request ?? {}) as Record<string, any>;
  const orderStatus = String(order.status ?? '');
  const acceptedQ = quotations.find((q) => q.status === 'ACCEPTED') ?? null;
  const payStatus = livePayment?.status ?? 'PAYMENT_NOT_CREATED';
  const stage = detail ? deriveStage({ order_status: orderStatus, quotation_status: (latestQ?.status as any) ?? 'NONE', payment_status: payStatus as any, commerce_mode: order.commerce_mode ?? 'QUOTED' }) : null;
  const step = nextFulfilmentStep(orderStatus, payStatus);

  const run = async (key: string, fn: () => Promise<any>, ok?: string): Promise<boolean> => {
    setBusy(key);
    try { const res = await fn(); if (ok) showToast(ok, 'success'); await loadDetail(); return res === undefined ? true : true; }
    catch (e: any) { showToast(e?.message ?? 'That did not work. Please try again.', 'error'); return false; }
    finally { if (alive.current) setBusy(null); }
  };

  // ---- chat
  const sendText = async (text: string): Promise<boolean> => {
    if (!id) return false;
    setSending(true);
    try { await newShopBusinessService.sendText(id, text); await loadMessages(); return true; }
    catch (e: any) { showToast(e?.message ?? 'The message was not sent. Please try again.', 'error'); return false; }
    finally { if (alive.current) setSending(false); }
  };
  const attach = async (kind: 'image' | 'pdf') => {
    if (!id) return;
    const picked = await pickChatAttachment(kind);
    if (!picked.ok || !picked.file) { if (!picked.cancelled && picked.error) showToast(picked.error, 'error'); return; }
    setSending(true);
    try { await newShopBusinessService.sendAttachment(id, picked.file); await loadMessages(); showToast(kind === 'image' ? 'Photo sent.' : 'Document sent.', 'success'); }
    catch (e: any) { showToast(e?.message ?? 'The file was not sent.', 'error'); }
    finally { if (alive.current) setSending(false); }
  };

  // ---- quotation actions
  const acceptQuote = (qid: string) => run('accept', async () => {
    const r = await newShopBusinessService.acceptQuotation(qid);
    if (r && r.ok === false && r.code === 'EXPIRED') throw new Error('This quotation has expired. Ask the manufacturer for a new one.');
  }, 'Quotation accepted. Your payment request is ready.');
  const submitQuote = async (v: QuoteDraftValues, send: boolean) => {
    if (!requestId) return;
    setBusy('quote'); setDialogError(null);
    try {
      await newShopBusinessService.saveQuotation({ requestId, lines: v.lines, deliveryCharge: v.deliveryCharge, discount: v.discount, taxPercent: v.taxPercent, expectedDispatch: v.expectedDispatch, expectedDelivery: v.expectedDelivery, validityDays: v.validityDays, terms: v.terms, notes: v.notes, send });
      setDialog(null); showToast(send ? 'Quotation sent to the shop owner.' : 'Draft saved.', 'success'); await loadDetail(); await loadMessages();
    } catch (e: any) { setDialogError(e?.message ?? 'The quotation could not be saved.'); } finally { if (alive.current) setBusy(null); }
  };

  // ---- payment
  const pay = async () => {
    if (!latestQ) return;
    setBusy('pay'); setPayError(null);
    try {
      const r = await newShopBusinessService.payNow(latestQ.id, { name: customerUser?.fullName || undefined, email: customerUser?.email || undefined, contact: customerUser?.mobile || undefined });
      if (r.paid) showToast(r.alreadyPaid ? 'This payment was already made.' : 'Payment verified. The manufacturer can now pack your order.', 'success');
      else if (r.cancelled) showToast(r.error || 'Payment cancelled. You were not charged.');
      else { setPayError(r.error || 'The payment was not completed.'); showToast(r.error || 'The payment was not completed.', r.pending ? undefined : 'error'); }
    } finally { if (alive.current) setBusy(null); await loadDetail(); await loadMessages(); }
  };
  const checkPayment = async (pid: string) => {
    setBusy('check'); setPayError(null);
    try {
      const r = await newShopBusinessService.checkPaymentStatus(pid);
      if (!r.ok) setPayError(r.error || 'Could not check the payment.');
      else showToast(r.paid ? 'Payment verified.' : r.message || 'No captured payment found yet.', r.paid ? 'success' : undefined);
    } finally { if (alive.current) setBusy(null); await loadDetail(); }
  };
  const refund = async (pid: string) => {
    setBusy('refund'); setPayError(null);
    try {
      const r = await newShopBusinessService.refund(pid);
      if (!r.ok) setPayError(r.error || 'The refund could not be processed.');
      else showToast(r.refunded ? 'Refund processed.' : r.message || 'Refund started.', r.refunded ? 'success' : undefined);
    } finally { if (alive.current) setBusy(null); await loadDetail(); await loadMessages(); }
  };

  // ---- fulfilment
  const startPacking = () => run('pack', () => newShopBusinessService.advance(requestId!, 'PREPARING'), 'Packing started. The shop owner has been told.');
  const dispatch = async (payload: { courierPartner: string; trackingReference: string; dispatched: Record<string, number> }) => {
    setBusy('dispatch'); setDialogError(null);
    try { await newShopBusinessService.advance(requestId!, 'DISPATCHED', payload); setDialog(null); showToast('Dispatched. The shop owner has been told.', 'success'); await loadDetail(); await loadMessages(); }
    catch (e: any) { setDialogError(e?.message ?? 'The order could not be dispatched.'); } finally { if (alive.current) setBusy(null); }
  };

  const conv = detail?.conversation;
  const counterName = role === 'manufacturer' ? conv?.shop_name || 'Shop' : conv?.manufacturer_name || 'Manufacturer';
  const subtitle = role === 'manufacturer'
    ? [conv?.shop_code, [detail?.shop?.city, detail?.shop?.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ')
    : conv?.manufacturer_verified ? 'Verified manufacturer' : 'Manufacturer';

  if (!id) return <View style={st.root}><TopBar title="Business Chat" showBack /><View style={st.center}><Text style={st.muted}>No conversation selected.</Text></View></View>;

  const closed = ['REJECTED', 'CANCELLED'].includes(orderStatus);
  const requestOpen = ['SUBMITTED', 'ACCEPTED', 'REVISION_REQUESTED'].includes(orderStatus);
  const mfgCanQuote = role === 'manufacturer' && requestOpen && (order.commerce_mode ?? 'QUOTED') === 'QUOTED' && !acceptedQ;
  const draftQ = role === 'manufacturer' && latestQ?.status === 'DRAFT' ? latestQ : null;

  const quoteCard = (qid: string) => {
    const q = quotations.find((x) => x.id === qid);
    if (!q) return null;
    return (
      <QuotationCard key={`q-${q.id}`} q={q} role={role} latest={latestQ?.id === q.id} busy={busy === 'accept' || busy === 'quote'}
        defaultOpen={latestQ?.id === q.id && ['SENT', 'VIEWED', 'ACCEPTED'].includes(q.status)}
        onAccept={() => acceptQuote(q.id)} onReject={() => setDialog('reject_quote')} onRequestRevision={() => setDialog('revision')} onWithdraw={() => setDialog('withdraw')} onRevise={() => { setDialogError(null); setDialog('quote_builder'); }} />
    );
  };

  return (
    <View style={st.root} testID={`shopbiz-${role}-conversation`}>
      <TopBar title={counterName} showBack />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1 }}>
        <ScrollView ref={scroller} scrollEventThrottle={100}
          onScroll={(e) => {
            const n = e.nativeEvent;
            nearEnd.current = isNearEnd(n.contentOffset.y, n.layoutMeasurement.height, n.contentSize.height);
            if (nearEnd.current) setUnseen(0);
          }}
          contentContainerStyle={st.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { void loadDetail(true); void loadMessages(); }} tintColor="#148A3A" colors={['#148A3A']} />}>
          {error ? <ErrorBox message={error} onRetry={() => { void loadDetail(); void loadMessages(); }} /> : null}
          {loading && !detail ? <View style={st.center}><ActivityIndicator color="#148A3A" /><Text style={st.muted}>Opening conversation…</Text></View> : null}
          {detail ? (
            <>
              <View style={st.panel} testID="shopbiz-order-panel">
                <View style={st.panelHead}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={st.panelKicker}>{role === 'manufacturer' ? 'SHOP ORDER' : 'WHOLESALE ORDER'} · {order.request_no}</Text>
                    <Text style={st.panelTitle}>{stage ? stageLabel(stage) : ''}</Text>
                    <Text style={st.muted}>{subtitle}</Text>
                  </View>
                  <View style={{ gap: 6, alignItems: 'flex-end' }}>
                    <OrderPill status={orderStatus} />
                    {latestQ ? <QuotationPill status={latestQ.status} /> : null}
                    {livePayment ? <PaymentPill status={livePayment.status} /> : null}
                  </View>
                </View>
                {items.map((i) => (
                  <View key={i.id} style={st.itemRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={st.itemTitle}>{i.product_name} · {i.packet_grams} g</Text>
                      <Text style={st.muted}>Batch {i.batch_code} · requested {i.packets_requested}{i.packets_approved ? ` · approved ${i.packets_approved}` : ''}{i.packets_dispatched != null ? ` · dispatched ${i.packets_dispatched}` : ''}{i.packets_received != null ? ` · received ${i.packets_received}` : ''}</Text>
                    </View>
                    <Text style={st.itemAmt}>{money(i.line_amount)}</Text>
                  </View>
                ))}
                {role === 'manufacturer' && detail.shop.phone ? <Row label="Shop contact" value={detail.shop.phone} /> : null}
                <Row label="Delivery address" value={String(order.delivery_address ?? '—')} />
                {order.courier_partner ? <Row label="Transport" value={`${order.courier_partner}${order.tracking_reference ? ` · ${order.tracking_reference}` : ''}`} /> : null}
                {order.dispatched_at ? <Row label="Dispatched" value={fmtDate(order.dispatched_at)} /> : null}
                {order.received_at ? <Row label="Received" value={fmtDate(order.received_at)} /> : null}
                {order.has_discrepancy ? <Text style={st.warn}>The shop owner reported a delivery discrepancy.{order.receipt_note ? ` "${order.receipt_note}"` : ''}</Text> : null}
                {order.decision_reason && closed ? <Text style={st.warn}>Reason: {order.decision_reason}</Text> : null}
                <View style={st.actions}>
                  {mfgCanQuote && !draftQ ? <Button title={latestQ && ['REVISION_REQUESTED', 'EXPIRED', 'REJECTED', 'WITHDRAWN'].includes(latestQ.status) ? 'Send a new quotation' : 'Prepare quotation'} compact onPress={() => { setDialogError(null); setDialog('quote_builder'); }} testID="shopbiz-prepare-quote-btn" /> : null}
                  {role === 'manufacturer' && step === 'PREPARING' ? <Button title="Start packing" compact loading={busy === 'pack'} disabled={!!busy} onPress={startPacking} testID="shopbiz-start-packing-btn" /> : null}
                  {role === 'manufacturer' && step === 'DISPATCHED' ? <Button title="Mark dispatched" compact disabled={!!busy} onPress={() => { setDialogError(null); setDialog('dispatch'); }} testID="shopbiz-dispatch-btn" /> : null}
                  {role === 'manufacturer' && orderStatus === 'APPROVED' && payStatus !== 'PAYMENT_PAID_VERIFIED' && acceptedQ ? <Text style={st.muted}>Waiting for the shop owner's verified payment before packing can start.</Text> : null}
                  {role === 'manufacturer' && ['APPROVED', 'PREPARING'].includes(orderStatus) ? <Button title="Cancel order" compact variant="danger" disabled={!!busy} onPress={() => setDialog('cancel_order')} testID="shopbiz-cancel-order-btn" /> : null}
                  {role === 'manufacturer' && requestOpen ? <Button title="Reject request" compact variant="secondary" disabled={!!busy} onPress={() => setDialog('reject_request')} testID="shopbiz-reject-request-btn" /> : null}
                  {role === 'shop_owner' && orderStatus === 'DISPATCHED' ? <Button title="Confirm stock received" compact onPress={() => router.push({ pathname: '/shop-owner/newShopReceiveStock', params: { id: requestId! } } as any)} testID="shopbiz-confirm-receipt-btn" /> : null}
                  {role === 'shop_owner' && ['FULFILLED', 'DELIVERED'].includes(orderStatus) ? <Button title="View in My Stock" compact variant="secondary" onPress={() => router.push('/shop-owner/newShopStock' as any)} /> : null}
                  <Button title="Request details" compact variant="secondary" onPress={() => router.push(role === 'manufacturer' ? ({ pathname: '/manufacturer/newShopRequests' } as any) : ({ pathname: '/shop-owner/newShopRequestDetails', params: { id: requestId! } } as any))} />
                </View>
                {draftQ ? (
                  <View style={{ gap: 6 }}>
                    <Text style={st.panelKicker}>YOUR DRAFT (the shop owner cannot see it yet)</Text>
                    <QuotationCard q={draftQ} role="manufacturer" latest busy={busy === 'quote'} onRevise={() => { setDialogError(null); setDialog('quote_builder'); }} onWithdraw={() => setDialog('withdraw')} />
                  </View>
                ) : null}
              </View>

              {messages.map((m) => {
                if (m.message_type === 'quotation' && m.quotation_id) { const card = quoteCard(m.quotation_id); return card ? <NewFreshItem key={m.id} fresh={arrived.current.has(m.id)}>{card}</NewFreshItem> : null; }
                if (m.message_type === 'payment_request' && m.payment_request_id) {
                  const p = payments.find((x) => x.id === m.payment_request_id);
                  if (!p) return null;
                  const isLive = livePayment?.id === p.id;
                  return (
                    <NewFreshItem key={m.id} fresh={arrived.current.has(m.id)}>
                    <PaymentCard p={p} role={role} quotationStatus={acceptedQ ? 'ACCEPTED' : latestQ?.status ?? 'NONE'} orderStatus={isLive ? orderStatus : 'CLOSED'} paying={busy === 'pay' && isLive} checking={busy === 'check' && isLive} refunding={busy === 'refund' && isLive}
                      error={isLive ? payError : null} onPay={pay} onCheck={() => checkPayment(p.id)} onRefund={() => refund(p.id)} />
                    </NewFreshItem>
                  );
                }
                return <ChatBubble key={m.id} m={m} mine={m.sender_role === role} animate={fresh.has(m.id)} />;
              })}
              {!messages.length && !loading ? <View style={st.center}><Ionicons name="chatbubbles-outline" size={28} color={T.mutedText} /><Text style={st.muted}>No messages yet. Say hello or discuss quantities and price.</Text></View> : null}
            </>
          ) : null}
        </ScrollView>
        <NewMessageJump count={unseen} onPress={() => { setUnseen(0); scroller.current?.scrollToEnd?.({ animated: true }); }} />
        </View>
        {detail ? <Composer onSend={sendText} onAttach={attach} sending={sending} disabled={!detail} /> : null}
      </KeyboardAvoidingView>

      <ReasonDialog visible={dialog === 'reject_quote'} danger title="Reject this quotation?" message="Tell the manufacturer why. They can send a new quotation." confirmLabel="Reject" busy={busy === 'q'} onCancel={() => setDialog(null)}
        onConfirm={(reason) => { setDialog(null); void run('q', () => newShopBusinessService.rejectQuotation(latestQ!.id, reason), 'Quotation rejected.'); }} />
      <ReasonDialog visible={dialog === 'revision'} title="Request a revision" message="What should change (price, quantity, delivery charges)?" confirmLabel="Send request" onCancel={() => setDialog(null)}
        onConfirm={(note) => { setDialog(null); void run('q', () => newShopBusinessService.requestRevision(latestQ!.id, note), 'Revision requested.'); }} />
      <ReasonDialog visible={dialog === 'withdraw'} danger title="Withdraw this quotation?" message="The shop owner will be told. You can send a new one." confirmLabel="Withdraw" requireReason={false} onCancel={() => setDialog(null)}
        onConfirm={(reason) => { setDialog(null); void run('q', () => newShopBusinessService.withdrawQuotation(latestQ!.id, reason || undefined), 'Quotation withdrawn.'); }} />
      <ReasonDialog visible={dialog === 'cancel_order'} danger title="Cancel this order?" message={payStatus === 'PAYMENT_PAID_VERIFIED' ? 'The shop owner has already paid. The stock is released and a refund becomes due.' : 'The reserved stock is released and the unpaid payment request is cancelled.'} confirmLabel="Cancel order" onCancel={() => setDialog(null)}
        onConfirm={(reason) => { setDialog(null); void run('cancel', () => newShopBusinessService.cancelOrder(requestId!, reason), payStatus === 'PAYMENT_PAID_VERIFIED' ? 'Order cancelled. Refund the shop owner from the payment card.' : 'Order cancelled.'); }} />
      <ReasonDialog visible={dialog === 'reject_request'} danger title="Reject this request?" message="The shop owner is told your reason." confirmLabel="Reject request" onCancel={() => setDialog(null)}
        onConfirm={(reason) => { setDialog(null); void run('reject', () => newShopBusinessService.rejectRequest(requestId!, reason), 'Request rejected.'); }} />
      <QuotationBuilderModal visible={dialog === 'quote_builder'} items={items} previous={latestQ && ['DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED', 'EXPIRED', 'REJECTED', 'WITHDRAWN'].includes(latestQ.status) ? latestQ : null}
        busy={busy === 'quote'} error={dialogError} onClose={() => setDialog(null)} onSubmit={submitQuote} />
      <DispatchDialog visible={dialog === 'dispatch'} items={items} busy={busy === 'dispatch'} error={dialogError} onClose={() => setDialog(null)} onSubmit={dispatch} />
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFF8E6' },
  scroll: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 12, paddingTop: 10, paddingBottom: 16, gap: 6 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 28 },
  muted: { fontFamily: Fonts.sans, fontSize: 12, color: T.mutedText, lineHeight: 17 },
  warn: { fontFamily: Fonts.sansMedium, fontSize: 12, color: '#9A2A12', lineHeight: 17 },
  panel: { backgroundColor: '#E6F6E9', borderRadius: 18, padding: 14, gap: 8, marginBottom: 6, borderWidth: 1, borderColor: '#DBF1DE' },
  panelHead: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  panelKicker: { fontFamily: Fonts.sansBold, fontSize: 10, letterSpacing: 1, color: '#148A3A' },
  panelTitle: { fontFamily: Fonts.serif, fontSize: 19, color: T.deepGreen },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, borderTopWidth: 1, borderTopColor: '#CFE9D4' },
  itemTitle: { fontFamily: Fonts.sansBold, fontSize: 12.5, color: T.deepGreen },
  itemAmt: { fontFamily: Fonts.sansBold, fontSize: 12.5, color: T.deepGreen },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
});

// Manufacturer <-> Shop Owner business chat · shared building blocks (chat bubbles, composer, quotation card, payment card, badges).
// Micro-interactions here never delay or fake a business result: bubbles slide in, buttons show their real loading state,
// the "verified" checkmark animates only when the SERVER reports PAYMENT_PAID_VERIFIED.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Linking, Pressable, StyleSheet, Text, TextInput, View } from '@/theme/newThemedReactNative';
import NewCountBadge from '@/components/motion/newCountBadge';
import NewReveal from '@/components/motion/newReveal';
import { prefersReducedMotion } from '@/theme/newReducedMotion';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '@/constants/theme';
import { Button } from '@/components/common/Button';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { Pill, fmtDate, money } from '@/components/manufacturer/newMfgUi';
import { formatFileSize } from '@/services/newBusinessChatRules';
import { newShopBusinessService, type ShopBizMessage, type ShopBizPaymentRequest, type ShopBizQuotation } from '@/services/newShopBusinessService';
import {
  canPayNow, canRefund, describeQuotationItems, orderLabel, orderTone, paymentLabel, paymentTone, quotationActions, quotationLabel, quotationTone,
  tickState, type ShopBizRole, type ShopBizTone,
} from '@/services/newShopBusinessRules';

const GREEN = '#148A3A';
const MINT = '#E6F6E9';

export const TonePill = ({ label, tone }: { label: string; tone: ShopBizTone }) => <Pill label={label} tone={tone} />;
export const QuotationPill = ({ status }: { status: string }) => <TonePill label={quotationLabel(status)} tone={quotationTone(status)} />;
export const PaymentPill = ({ status }: { status: string }) => <TonePill label={paymentLabel(status)} tone={paymentTone(status)} />;
export const OrderPill = ({ status }: { status: string }) => <TonePill label={orderLabel(status)} tone={orderTone(status)} />;

/** Unread counter that "pops" when the number changes. */
export function UnreadBadge({ count }: { count: number }) {
  return <NewCountBadge count={count} style={st.unread} textStyle={st.unreadText} accessibilityLabel={`${count} unread`} />;
}

/** ✓ sent · ✓✓ delivered · mint ✓✓ read. Only shown inside the sender's own green bubble. */
export function DeliveryTicks({ status }: { status: string | null | undefined }) {
  const s = tickState(status);
  return <Ionicons name={s === 'sent' ? 'checkmark' : 'checkmark-done'} size={14} color={s === 'read' ? '#8DF5B0' : '#FFFFFF'} accessibilityLabel={`Message ${s}`} />;
}

function timeOf(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

// ---------------------------------------------------------------- chat bubble (text / image / pdf / system)
export function ChatBubble({ m, mine, animate }: { m: ShopBizMessage; mine: boolean; animate?: boolean }) {
  // Decided when the bubble mounts, so a later re-render or a read receipt never moves it again.
  const enters = useRef(Boolean(animate) && !prefersReducedMotion()).current;
  const slide = useRef(new Animated.Value(enters ? 0 : 1)).current;
  useEffect(() => { if (enters) Animated.timing(slide, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(); }, [enters, slide]);
  const motion = { opacity: slide, transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] };

  if (m.sender_role === 'system') {
    return (
      <Animated.View style={[st.systemRow, motion]}>
        <View style={st.systemPill}><Text style={st.systemText}>{m.content}</Text><Text style={st.systemTime}>{timeOf(m.created_at)}</Text></View>
      </Animated.View>
    );
  }
  return (
    <Animated.View style={[st.bubbleRow, mine ? { justifyContent: 'flex-end' } : { justifyContent: 'flex-start' }, motion]}>
      <View style={[st.bubble, mine ? st.bubbleMine : st.bubbleTheirs, m.localState === 'failed' && { borderColor: '#C9482B', borderWidth: 1 }]}>
        {m.message_type === 'image' && m.attachment_path ? <ImageAttachment path={m.attachment_path} name={m.attachment_name} /> : null}
        {m.message_type === 'pdf' && m.attachment_path ? <PdfAttachment path={m.attachment_path} name={m.attachment_name} size={m.attachment_size} /> : null}
        {m.content ? <Text style={[st.bubbleText, mine && { color: '#FFFFFF' }]}>{m.content}</Text> : null}
        <View style={st.metaRow}>
          <Text style={[st.time, mine && { color: '#FFFFFF' }]}>{m.localState === 'sending' ? 'Sending…' : m.localState === 'failed' ? 'Failed to send' : timeOf(m.created_at)}</Text>
          {mine && !m.localState ? <DeliveryTicks status={m.delivery_status} /> : null}
        </View>
      </View>
    </Animated.View>
  );
}

function useSignedUrl(path: string | null | undefined, downloadName?: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!path) return;
    newShopBusinessService.signedUrl(path, downloadName ?? undefined).then((u) => { if (alive) setUrl(u); }).catch((e) => { if (alive) setError(e?.message ?? 'Unavailable'); });
    return () => { alive = false; };
  }, [path, downloadName]);
  return { url, error };
}

function ImageAttachment({ path, name }: { path: string; name: string | null }) {
  const { url, error } = useSignedUrl(path);
  if (error) return <Text style={st.attachErr}>Photo unavailable</Text>;
  if (!url) return <View style={st.imgBox}><ActivityIndicator color={GREEN} /></View>;
  return (
    <Pressable onPress={() => { void Linking.openURL(url); }} accessibilityRole="imagebutton" accessibilityLabel={name ?? 'Photo'}>
      <Image source={{ uri: url }} style={st.img} resizeMode="cover" />
    </Pressable>
  );
}

function PdfAttachment({ path, name, size }: { path: string; name: string | null; size: number | null }) {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try { void Linking.openURL(await newShopBusinessService.signedUrl(path, name ?? 'document.pdf')); } catch { /* the bubble stays; the user can retry */ } finally { setBusy(false); }
  };
  return (
    <Pressable onPress={open} style={st.pdf} accessibilityRole="button" accessibilityLabel={`Open ${name ?? 'document'}`}>
      <Ionicons name="document-text-outline" size={22} color={GREEN} />
      <View style={{ flex: 1 }}><Text style={st.pdfName} numberOfLines={1}>{name ?? 'Document.pdf'}</Text><Text style={st.pdfMeta}>PDF · {formatFileSize(size)}</Text></View>
      {busy ? <ActivityIndicator size="small" color={GREEN} /> : <Ionicons name="download-outline" size={18} color={GREEN} />}
    </Pressable>
  );
}

// ---------------------------------------------------------------- composer
export function Composer({ onSend, onAttach, disabled, sending }: { onSend: (text: string) => Promise<boolean>; onAttach: (kind: 'image' | 'pdf') => void; disabled?: boolean; sending?: boolean }) {
  const [text, setText] = useState('');
  const press = useRef(new Animated.Value(1)).current;
  const go = async () => {
    const t = text.trim();
    if (!t || sending || disabled) return;
    if (!prefersReducedMotion()) Animated.sequence([Animated.timing(press, { toValue: 0.88, duration: 70, useNativeDriver: true }), Animated.spring(press, { toValue: 1, friction: 4, useNativeDriver: true })]).start();
    const ok = await onSend(t);
    if (ok) setText('');
  };
  return (
    <View style={st.composer}>
      <Pressable onPress={() => onAttach('image')} disabled={disabled} style={st.iconBtn} accessibilityLabel="Attach a photo" testID="shopbiz-attach-image"><Ionicons name="image-outline" size={20} color={GREEN} /></Pressable>
      <Pressable onPress={() => onAttach('pdf')} disabled={disabled} style={st.iconBtn} accessibilityLabel="Attach a PDF" testID="shopbiz-attach-pdf"><Ionicons name="document-attach-outline" size={20} color={GREEN} /></Pressable>
      <TextInput value={text} onChangeText={setText} placeholder="Type a message" placeholderTextColor={T.mutedText} style={st.composerInput} multiline editable={!disabled} testID="shopbiz-message-input" maxLength={4000}
        onSubmitEditing={go} />
      <Animated.View style={{ transform: [{ scale: press }] }}>
        <Pressable onPress={go} disabled={!text.trim() || sending || disabled} style={[st.sendBtn, (!text.trim() || sending || disabled) && { opacity: 0.45 }]} accessibilityLabel="Send message" testID="shopbiz-send-btn">
          {sending ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="send" size={17} color="#FFFFFF" />}
        </Pressable>
      </Animated.View>
    </View>
  );
}

// ---------------------------------------------------------------- quotation card
export interface QuotationCardProps {
  q: ShopBizQuotation; role: ShopBizRole; latest: boolean; busy?: boolean;
  onAccept?: () => void; onReject?: () => void; onRequestRevision?: () => void; onWithdraw?: () => void; onRevise?: () => void; defaultOpen?: boolean;
}
export function QuotationCard({ q, role, latest, busy, onAccept, onReject, onRequestRevision, onWithdraw, onRevise, defaultOpen }: QuotationCardProps) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const expired = q.valid_until ? new Date(q.valid_until).getTime() < Date.now() : false;
  const a = quotationActions(role, q.status, { expired });
  const superseded = q.status === 'REVISED';
  return (
    <View style={[st.qCard, superseded && { opacity: 0.86 }]} testID={`shopbiz-quotation-${q.quote_no}-v${q.version_no}`}>
      <View style={st.qHead}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={st.qKicker}>QUOTATION</Text>
          <Text style={st.qTitle}>{q.quote_no} · v{q.version_no}</Text>
          <Text style={st.qSub} numberOfLines={open ? 3 : 2}>{describeQuotationItems(q.items)}</Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}><QuotationPill status={q.status} /><Text style={st.qTotal}>{money(q.final_payable)}</Text></View>
      </View>
      <Pressable onPress={() => setOpen(!open)} style={st.qToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={st.qToggleText}>{open ? 'Hide details' : 'View items and charges'}</Text><Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={GREEN} />
      </Pressable>
      <NewReveal open={open} style={st.qBody}>
          {q.items.map((i) => (
            <View key={i.id} style={st.qLine}>
              <View style={{ flex: 1 }}>
                <Text style={st.qLineTitle}>{i.product_name} · {i.packet_grams} g × {i.packets}</Text>
                <Text style={st.qLineSub}>{Number(i.quantity_kg)} kg at {money(i.unit_price_per_kg)}/kg · batch {i.batch_code}</Text>
              </View>
              <Text style={st.qLineAmt}>{money(i.line_subtotal)}</Text>
            </View>
          ))}
          <KV label="Items subtotal" value={money(q.subtotal)} />
          {Number(q.discount_amount) > 0 ? <KV label="Discount" value={`− ${money(q.discount_amount)}`} /> : null}
          {Number(q.tax_amount) > 0 ? <KV label={`Tax (${Number(q.tax_percent)}%)`} value={money(q.tax_amount)} /> : null}
          {Number(q.delivery_charge) > 0 ? <KV label="Delivery charges" value={money(q.delivery_charge)} /> : null}
          <KV label="Final payable" value={money(q.final_payable)} bold />
          <KV label="Total quantity" value={`${Number(q.total_kg)} kg`} />
          {q.expected_preparation_date ? <KV label="Prepared by" value={fmtDate(q.expected_preparation_date)} /> : null}
          {q.allow_production ? <KV label="Supply" value="Ready stock and new production" /> : null}
          {q.expected_dispatch_date ? <KV label="Expected dispatch" value={fmtDate(q.expected_dispatch_date)} /> : null}
          {q.expected_delivery_date ? <KV label="Expected delivery" value={fmtDate(q.expected_delivery_date)} /> : null}
          {q.valid_until ? <KV label={expired && ['SENT', 'VIEWED'].includes(q.status) ? 'Expired on' : 'Valid until'} value={fmtDate(q.valid_until)} /> : null}
          {q.terms ? <Text style={st.qNote}>Terms: {q.terms}</Text> : null}
          {q.notes ? <Text style={st.qNote}>Note: {q.notes}</Text> : null}
          {q.revision_note ? <Text style={st.qNoteWarn}>Revision requested: {q.revision_note}</Text> : null}
          {q.reject_reason ? <Text style={st.qNoteWarn}>Rejected: {q.reject_reason}</Text> : null}
          {q.withdraw_reason ? <Text style={st.qNoteWarn}>Withdrawn: {q.withdraw_reason}</Text> : null}
          {q.status === 'ACCEPTED' ? <Text style={st.qNoteGood}>Accepted {fmtDate(q.accepted_at)}. These terms are locked.</Text> : null}
      </NewReveal>
      {latest && (a.canAccept || a.canReject || a.canRequestRevision || a.canWithdraw || a.canRevise) ? (
        <View style={st.qActions}>
          {a.canAccept ? <Button title="Accept quotation" compact loading={busy} disabled={busy} onPress={onAccept} testID="shopbiz-accept-btn" /> : null}
          {a.canRequestRevision ? <Button title="Request revision" compact variant="secondary" disabled={busy} onPress={onRequestRevision} testID="shopbiz-revision-btn" /> : null}
          {a.canReject ? <Button title="Reject" compact variant="danger" disabled={busy} onPress={onReject} testID="shopbiz-reject-btn" /> : null}
          {a.canRevise ? <Button title={q.status === 'DRAFT' ? 'Edit and send' : 'Send revised quotation'} compact variant={q.status === 'EXPIRED' || q.status === 'REVISION_REQUESTED' ? 'primary' : 'secondary'} disabled={busy} onPress={onRevise} testID="shopbiz-revise-btn" /> : null}
          {a.canWithdraw ? <Button title="Withdraw" compact variant="danger" disabled={busy} onPress={onWithdraw} testID="shopbiz-withdraw-btn" /> : null}
        </View>
      ) : null}
      {role === 'shop_owner' && latest && ['SENT', 'VIEWED'].includes(q.status) && expired ? <Text style={st.qNoteWarn}>This quotation has expired. Ask the manufacturer for a new one.</Text> : null}
    </View>
  );
}

const KV = ({ label, value, bold }: { label: string; value: string; bold?: boolean }) => (
  <View style={st.kv}><Text style={[st.kvL, bold && { fontFamily: Fonts.sansBold, color: T.deepGreen }]}>{label}</Text><Text style={[st.kvV, bold && { fontFamily: Fonts.sansBold, fontSize: 15 }]}>{value}</Text></View>
);

// ---------------------------------------------------------------- payment card
export interface PaymentCardProps {
  p: ShopBizPaymentRequest; role: ShopBizRole; quotationStatus: string; orderStatus: string;
  paying?: boolean; checking?: boolean; refunding?: boolean; onPay?: () => void; onCheck?: () => void; onRefund?: () => void; error?: string | null;
}
export function PaymentCard({ p, role, quotationStatus, orderStatus, paying, checking, refunding, onPay, onCheck, onRefund, error }: PaymentCardProps) {
  // Only the server writes PAYMENT_PAID_VERIFIED; the check mark below never appears for anything else.
  const verified = p.status === 'PAYMENT_PAID_VERIFIED';
  const pop = useRef(new Animated.Value(verified ? 1 : 0)).current;
  const wasVerified = useRef(verified);
  useEffect(() => {
    if (verified && !wasVerified.current && !prefersReducedMotion()) Animated.spring(pop, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }).start();
    else if (verified) pop.setValue(1);
    wasVerified.current = verified;
  }, [verified, pop]);
  const showPay = canPayNow(role, quotationStatus, p.status, orderStatus);
  const waiting = ['PAYMENT_INITIATED', 'PAYMENT_PENDING', 'PAYMENT_AUTHORIZED'].includes(p.status);
  return (
    <View style={[st.qCard, verified && { borderColor: GREEN }]} testID={`shopbiz-payment-${p.id}`}>
      <View style={st.qHead}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={st.qKicker}>PAYMENT REQUEST</Text>
          <Text style={st.qTitle}>{p.id}</Text>
          <Text style={st.qSub}>{p.quote_no} · {p.request_no}</Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <PaymentPill status={p.status} />
          <Text style={st.qTotal}>{money(p.amount_inr)}</Text>
        </View>
      </View>
      <KV label="From" value={p.shop_name || 'Shop'} />
      <KV label="To" value={p.manufacturer_name || 'Manufacturer'} />
      {p.product_summary ? <KV label="Products" value={p.product_summary} /> : null}
      <KV label="Total quantity" value={`${Number(p.total_kg)} kg`} />
      <KV label="Amount" value={`${money(p.amount_inr)} (${p.amount_paise} paise)`} bold />
      {p.razorpay_order_id ? <KV label="Razorpay order" value={p.razorpay_order_id} /> : null}
      {p.razorpay_payment_id ? <KV label="Razorpay payment" value={p.razorpay_payment_id} /> : null}
      {p.payment_method ? <KV label="Method" value={p.payment_method.toUpperCase()} /> : null}
      <KV label="Requested" value={fmtDate(p.created_at)} />
      {p.expires_at && !verified ? <KV label="Request expires" value={fmtDate(p.expires_at)} /> : null}
      {p.paid_at ? <KV label="Paid and verified" value={fmtDate(p.paid_at)} /> : null}
      {p.failure_reason && ['PAYMENT_FAILED', 'PAYMENT_CANCELLED'].includes(p.status) ? <Text style={st.qNoteWarn}>{p.failure_reason}</Text> : null}
      {p.razorpay_mode === 'test' ? <Text style={st.testNote}>Razorpay TEST mode: no real money moves.</Text> : null}
      {verified ? (
        <Animated.View style={[st.verified, { transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }], opacity: pop.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }]}>
          <Ionicons name="checkmark-circle" size={22} color={GREEN} />
          <Text style={st.verifiedText}>Payment verified by Razorpay and the server.{role === 'manufacturer' ? ' You can now pack and dispatch this order.' : ' The manufacturer can now pack your order.'}</Text>
        </Animated.View>
      ) : null}
      {p.status === 'PAYMENT_REFUND_PENDING' ? <Text style={st.qNoteWarn}>This order was closed after payment. {role === 'manufacturer' ? 'Refund the shop owner below.' : 'A refund will be issued by the manufacturer.'}</Text> : null}
      {p.status === 'PAYMENT_REFUNDED' ? <Text style={st.qNoteGood}>Refunded {fmtDate(p.refunded_at)}.</Text> : null}
      {paying && !verified ? <Text style={st.qSub} accessibilityLiveRegion="polite">Finish in the Razorpay window. The payment is marked paid only after the server has verified it.</Text> : null}
      {error ? <Text style={st.qNoteWarn}>{error}</Text> : null}
      <View style={st.qActions}>
        {showPay ? <Button title={paying ? 'Opening payment…' : `Pay Now ${money(p.amount_inr)}`} loading={paying} disabled={paying} onPress={onPay} testID="shopbiz-pay-now-btn" /> : null}
        {(waiting || (showPay && p.razorpay_order_id)) && onCheck ? <Button title="Check payment status" compact variant="secondary" loading={checking} disabled={checking || paying} onPress={onCheck} testID="shopbiz-check-payment-btn" /> : null}
        {canRefund(role, p.status) ? <Button title="Refund shop owner" compact loading={refunding} disabled={refunding} onPress={onRefund} testID="shopbiz-refund-btn" /> : null}
      </View>
    </View>
  );
}

export const st = StyleSheet.create({
  unread: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  unreadText: { color: '#FFFFFF', fontFamily: Fonts.sansBold, fontSize: 11 },
  systemRow: { alignItems: 'center', paddingVertical: 4 },
  systemPill: { maxWidth: '88%', backgroundColor: MINT, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7, gap: 2 },
  systemText: { fontFamily: Fonts.sansMedium, fontSize: 11.5, color: T.deepGreen, textAlign: 'center', lineHeight: 16 },
  systemTime: { fontFamily: Fonts.sans, fontSize: 9.5, color: T.mutedText, textAlign: 'center' },
  bubbleRow: { flexDirection: 'row', paddingVertical: 2 },
  bubble: { maxWidth: '82%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, gap: 5 },
  bubbleMine: { backgroundColor: GREEN, borderBottomRightRadius: 4 },
  bubbleTheirs: { backgroundColor: '#FFFFFF', borderColor: '#DBF1DE', borderWidth: 1, borderBottomLeftRadius: 4 },
  bubbleText: { fontFamily: Fonts.sans, fontSize: 13.5, lineHeight: 19, color: T.deepGreen },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  time: { fontFamily: Fonts.sans, fontSize: 10, color: T.mutedText },
  img: { width: 220, height: 160, borderRadius: 12, backgroundColor: MINT },
  imgBox: { width: 220, height: 160, borderRadius: 12, backgroundColor: MINT, alignItems: 'center', justifyContent: 'center' },
  attachErr: { fontFamily: Fonts.sans, fontSize: 12, color: '#9A2A12' },
  pdf: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: MINT, borderRadius: 12, padding: 10, minWidth: 210 },
  pdfName: { fontFamily: Fonts.sansMedium, fontSize: 12.5, color: T.deepGreen },
  pdfMeta: { fontFamily: Fonts.sans, fontSize: 10.5, color: T.mutedText },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, padding: 8, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#DBF1DE' },
  iconBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: MINT },
  composerInput: { flex: 1, minWidth: 0, maxHeight: 110, minHeight: 38, backgroundColor: '#FFF8E6', borderRadius: 19, paddingHorizontal: 14, paddingVertical: 9, fontFamily: Fonts.sans, fontSize: 13.5, color: T.deepGreen },
  sendBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center' },
  qCard: { backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1.5, borderColor: '#DBF1DE', padding: 14, gap: 8, alignSelf: 'stretch', marginVertical: 4 },
  qHead: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  qKicker: { fontFamily: Fonts.sansBold, fontSize: 10, letterSpacing: 1, color: GREEN },
  qTitle: { fontFamily: Fonts.serif, fontSize: 17, color: T.deepGreen },
  qSub: { fontFamily: Fonts.sans, fontSize: 12, color: T.mutedText, lineHeight: 17 },
  qTotal: { fontFamily: Fonts.serif, fontSize: 20, color: T.deepGreen },
  qToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingVertical: 2 },
  qToggleText: { fontFamily: Fonts.sansBold, fontSize: 12, color: GREEN },
  qBody: { gap: 6, backgroundColor: '#F4FBF5', borderRadius: 12, padding: 10 },
  qLine: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: '#DBF1DE' },
  qLineTitle: { fontFamily: Fonts.sansBold, fontSize: 12.5, color: T.deepGreen },
  qLineSub: { fontFamily: Fonts.sans, fontSize: 11, color: T.mutedText },
  qLineAmt: { fontFamily: Fonts.sansBold, fontSize: 13, color: T.deepGreen },
  qActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  qNote: { fontFamily: Fonts.sans, fontSize: 12, color: T.deepGreen, lineHeight: 17 },
  qNoteWarn: { fontFamily: Fonts.sansMedium, fontSize: 12, color: '#9A2A12', lineHeight: 17 },
  qNoteGood: { fontFamily: Fonts.sansMedium, fontSize: 12, color: '#075B25', lineHeight: 17 },
  testNote: { fontFamily: Fonts.sans, fontSize: 11, color: T.mutedText },
  kv: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  kvL: { fontFamily: Fonts.sans, fontSize: 12, color: T.mutedText },
  kvV: { fontFamily: Fonts.sansMedium, fontSize: 12.5, color: T.deepGreen, textAlign: 'right', flexShrink: 1 },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: MINT, borderRadius: 12, padding: 10 },
  verifiedText: { flex: 1, fontFamily: Fonts.sansMedium, fontSize: 12.5, color: '#075B25', lineHeight: 17 },
});

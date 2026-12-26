// Order fulfilment · pieces used by both roles: stage pill, order card, progress timeline, attachment picker / viewer, discrepancy card and history.
import React, { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { Linking, Modal, Pressable, ScrollView, StillPressable, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '@/constants/theme';
import { Button } from '@/components/common/Button';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { Card, Pill, Row, fmtDate, fmtQty, money } from '@/components/manufacturer/newMfgUi';
import { pickChatAttachment } from '@/services/newChatFilePicker';
import { packetLabel } from '@/services/newPacketConversion';
import { buildTimeline, describeEvent, fulfilLabel, fulfilTone, kgOf, nextAction } from '@/services/newShopFulfilmentRules';
import { newShopFulfilmentService, type FulfilDetail, type FulfilDiscrepancy, type FulfilOrder, type FulfilPhoto } from '@/services/newShopFulfilmentService';

export const StagePill = ({ stage, delivery }: { stage: string | null | undefined; delivery?: string | null }) => <Pill label={fulfilLabel(stage, delivery)} tone={fulfilTone(stage)} />;
export const fmtWhen = (iso: string | null | undefined): string => { if (!iso) return ''; const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${fmtDate(iso)}, ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`; };

/** Compact list card: who, what, how much and whose turn it is. All work happens on the order screen it opens. */
export function OrderCard({ o, role, onPress }: { o: FulfilOrder; role: 'manufacturer' | 'shop_owner'; onPress: () => void }) {
  const live = o.items.filter((i) => !['REJECTED', 'RELEASED'].includes(i.item_status));
  const count = (i: FulfilOrder['items'][number]) => (i.approved ? i.approved - i.short : i.requested);
  const kg = live.reduce((s, i) => s + kgOf(count(i), i.packet_grams), 0);
  const next = nextAction(o, role);
  return (
    <Card onPress={onPress} testID={`fulfil-order-${o.request_no}`}>
      <View style={fs.head}><Text style={fs.title}>{role === 'manufacturer' ? o.shop_name : o.manufacturer_name ?? 'Manufacturer'}</Text><StagePill stage={o.stage} delivery={o.delivery_status} /></View>
      <Text style={fs.muted}>{o.request_no}{role === 'manufacturer' && o.shop_code ? ` · Shop ID ${o.shop_code}` : ''} · {fmtDate(o.created_at)}</Text>
      {live.slice(0, 4).map((i) => <Text key={i.id} style={fs.line}>{i.product_name} · {count(i)} × {packetLabel(i.packet_grams)}</Text>)}
      {live.length > 4 ? <Text style={fs.muted}>and {live.length - 4} more</Text> : null}
      <Row label={`${o.quote_no ? 'Payable' : 'Expected amount'} · ${fmtQty(kg, 'kg')}`} value={money(o.final_payable)} bold />
      {o.payment_status === 'PAYMENT_PAID_VERIFIED' && o.stage !== 'CANCELLED' ? <Text style={fs.muted}>Payment verified{o.paid_at ? ` ${fmtDate(o.paid_at)}` : ''}{o.expected_preparation_date && ['PAID', 'PRODUCTION_IN_PROGRESS', 'PRODUCTION_COMPLETED', 'BATCH_ALLOCATED', 'PACKAGING_IN_PROGRESS'].includes(o.stage) ? ` · prepare by ${fmtDate(o.expected_preparation_date)}` : ''}</Text> : null}
      {o.dispatch_no ? <Text style={fs.muted}>{o.dispatch_no}{o.partner_name ? ` · ${o.partner_name}` : ''}{o.tracking_number ? ` · ${o.tracking_number}` : ''}{o.expected_delivery_date ? ` · expected ${fmtDate(o.expected_delivery_date)}` : ''}</Text> : null}
      {o.open_discrepancies > 0 ? <Text style={fs.bad}>{o.open_discrepancies} reported difference{o.open_discrepancies === 1 ? '' : 's'} open</Text> : null}
      {next ? <Text style={fs.action}>{next} ›</Text> : null}
    </Card>
  );
}

export function StageTimeline({ d }: { d: FulfilDetail }) {
  const stage = String(d.order.fulfilment_status ?? '');
  if (['CANCELLED', 'REJECTED'].includes(stage)) return <Text style={fs.bad}>{fulfilLabel(stage)}{d.order.decision_reason ? `: ${d.order.decision_reason}` : ''}</Text>;
  return (
    <View style={{ gap: 0 }} testID="fulfil-timeline">
      {buildTimeline(stage, d.events).map((s, i, all) => (
        <View key={s.key} style={fs.step} accessibilityLabel={`${s.label}: ${s.done ? 'done' : s.current ? 'now' : 'not yet'}`}>
          <View style={{ alignItems: 'center', width: 18 }}>
            <View style={[fs.dot, (s.done || s.current) && fs.dotOn, s.current && fs.dotNow]}>{s.done ? <Ionicons name="checkmark" size={10} color="#FFFFFF" /> : null}</View>
            {i < all.length - 1 ? <View style={[fs.rail, s.done && { backgroundColor: '#075B25' }]} /> : null}
          </View>
          <View style={{ flex: 1, paddingBottom: 8 }}>
            <Text style={[fs.stepText, !(s.done || s.current) && { color: T.mutedText, fontFamily: Fonts.sans }]}>{s.current ? fulfilLabel(stage, d.dispatch?.status) : s.label}</Text>
            {s.at ? <Text style={fs.muted}>{fmtWhen(s.at)}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

export function HistoryCard({ d }: { d: FulfilDetail }) {
  const rows = d.events.map((e) => ({ ...e, text: describeEvent(e) })).filter((e) => e.text).reverse();
  const who = (r: string | null) => (r === 'manufacturer' ? 'Manufacturer' : r === 'shop_owner' ? 'Shop owner' : 'System');
  return (
    <Card testID="fulfil-history">
      {rows.length === 0 ? <Text style={fs.muted}>No history yet.</Text> : null}
      {rows.map((e) => <View key={e.id} style={fs.event}><Text style={fs.line}>{e.text}</Text><Text style={fs.muted}>{who(e.role)} · {fmtWhen(e.at)}</Text></View>)}
    </Card>
  );
}

// ---------- files ----------
/** Private file: a short-lived link is requested only when the card is on screen. */
export function FileChip({ file, onRemove }: { file: FulfilPhoto; onRemove?: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const pdf = file.path.toLowerCase().endsWith('.pdf');
  useEffect(() => { let on = true; newShopFulfilmentService.signedUrl(file.path).then((u) => { if (on) setUrl(u); }).catch(() => undefined); return () => { on = false; }; }, [file.path]);
  return (
    <View style={fs.file}>
      <Pressable onPress={() => { if (url) void Linking.openURL(url); }} accessibilityRole="button" accessibilityLabel={`Open ${file.name}`}>
        {pdf || !url ? <View style={[fs.thumb, fs.thumbIcon]}><Ionicons name={pdf ? 'document-text-outline' : 'image-outline'} size={22} color={T.mutedText} /></View> : <Image source={{ uri: url }} style={fs.thumb} contentFit="cover" />}
      </Pressable>
      {onRemove ? <Pressable onPress={onRemove} hitSlop={8} style={fs.remove} accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`}><Ionicons name="close" size={12} color="#FFFFFF" /></Pressable> : null}
    </View>
  );
}
export function FilePicker({ conversationId, files, onChange, max = 3, kind = 'image', label, onError }: { conversationId: string | null; files: FulfilPhoto[]; onChange: (f: FulfilPhoto[]) => void; max?: number; kind?: 'image' | 'any'; label: string; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!conversationId) { onError('Open the business chat once, then attach the file again.'); return; }
    const p = await pickChatAttachment(kind);
    if (!p.ok || !p.file) { if (!p.cancelled && p.error) onError(p.error); return; }
    setBusy(true);
    try { onChange([...files, await newShopFulfilmentService.uploadFile(conversationId, p.file)]); } catch (e: any) { onError(e?.message ?? 'The file was not uploaded.'); } finally { setBusy(false); }
  };
  return (
    <View style={fs.files}>
      {files.map((f) => <FileChip key={f.path} file={f} onRemove={() => onChange(files.filter((x) => x.path !== f.path))} />)}
      {files.length < max ? <Button title={label} compact variant="secondary" loading={busy} disabled={busy} onPress={add} /> : null}
    </View>
  );
}

export function DiscrepancyCard({ x, children }: { x: FulfilDiscrepancy; children?: React.ReactNode }) {
  return (
    <Card testID={`fulfil-discrepancy-${x.kind}`}>
      <View style={fs.head}><Text style={fs.title}>{x.packets} {x.kind === 'MISSING' ? 'missing' : 'damaged'}</Text><Pill label={x.status === 'OPEN' ? 'Open' : x.status === 'RESPONDED' ? 'Answered' : 'Closed'} tone={x.status === 'RESOLVED' ? 'good' : x.status === 'OPEN' ? 'bad' : 'warn'} /></View>
      <Text style={fs.muted}>{x.product_name} · {packetLabel(x.packet_grams)} · batch {x.batch_code} · {fmtQty(x.kg, 'kg')} · worth {money(x.amount)}</Text>
      <Text style={fs.line}>“{x.remarks}”</Text>
      {x.images.length ? <View style={fs.files}>{x.images.map((f) => <FileChip key={f.path} file={f} />)}</View> : null}
      {x.response ? <Text style={fs.line}>Manufacturer: {x.response}</Text> : null}
      {children}
    </Card>
  );
}

/** Bottom sheet for one focused decision. */
export function Sheet({ visible, title, onClose, children, testID }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode; testID?: string }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={fs.backdrop} onPress={onClose}>
        <StillPressable style={fs.sheet} onPress={(e) => e.stopPropagation()} testID={testID}>
          <View style={fs.head}><Text style={fs.sheetTitle}>{title}</Text><Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={22} color={T.deepGreen} /></Pressable></View>
          <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 12 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </StillPressable>
      </Pressable>
    </Modal>
  );
}

export const fs = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { flex: 1, fontFamily: Fonts.sansBold, fontSize: 14, color: T.deepGreen },
  muted: { fontFamily: Fonts.sans, fontSize: 11.5, color: T.mutedText, lineHeight: 16 },
  line: { fontFamily: Fonts.sansMedium, fontSize: 12.5, color: T.deepGreen, lineHeight: 18 },
  action: { fontFamily: Fonts.sansBold, fontSize: 12.5, color: '#124E87' },
  bad: { fontFamily: Fonts.sansMedium, fontSize: 12, color: '#9A2A12', lineHeight: 17 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  pair: { flexDirection: 'row', gap: 10 },
  block: { gap: 6, borderTopWidth: 1, borderTopColor: '#EEF3EA', paddingTop: 10 },
  step: { flexDirection: 'row', gap: 10 },
  dot: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#DDE5DA', alignItems: 'center', justifyContent: 'center' },
  dotOn: { backgroundColor: '#075B25' },
  dotNow: { borderWidth: 4, borderColor: '#A9DDB0' },
  rail: { flex: 1, width: 2, minHeight: 10, backgroundColor: '#DDE5DA' },
  stepText: { fontFamily: Fonts.sansBold, fontSize: 12.5, color: T.deepGreen },
  event: { gap: 1, borderTopWidth: 1, borderTopColor: '#EEF3EA', paddingTop: 7 },
  files: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  file: { position: 'relative' },
  thumb: { width: 60, height: 60, borderRadius: 10, backgroundColor: '#ECEFEA' },
  thumbIcon: { alignItems: 'center', justifyContent: 'center' },
  remove: { position: 'absolute', top: -5, right: -5, width: 20, height: 20, borderRadius: 10, backgroundColor: '#9A2A12', alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '88%', backgroundColor: '#FFF8E6', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 12 },
  sheetTitle: { flex: 1, fontFamily: Fonts.serif, fontSize: 19, color: T.deepGreen },
});

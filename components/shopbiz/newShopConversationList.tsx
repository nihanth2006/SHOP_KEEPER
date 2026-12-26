// Manufacturer <-> Shop Owner business chat · dashboard tiles, filters, search and conversation list (used by both roles).
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import NewFreshItem from '@/components/motion/newFreshItem';
import { softColour, useFreshIds } from '@/components/motion/newMotionHooks';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Fonts } from '@/constants/theme';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { Chips, Empty, ErrorBox, Grid, Loading, SearchBox, Stat, money, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { OrderPill, PaymentPill, QuotationPill, UnreadBadge } from '@/components/shopbiz/newShopBizUi';
import { newShopBusinessService } from '@/services/newShopBusinessService';
import {
  MANUFACTURER_FILTERS, SHOP_OWNER_FILTERS, conversationRoute, formatRelativeTime, manufacturerDashboard, matchesFilter, searchRows, shopOwnerDashboard, totalUnread,
  type ShopBizFilter, type ShopBizInboxRow, type ShopBizRole,
} from '@/services/newShopBusinessRules';

/** Loads the role's inbox and keeps it live (conversations, quotations, payments and requests changing reload it). */
export function useShopBizInbox() {
  const state = useAsyncData(() => newShopBusinessService.inbox());
  useEffect(() => newShopBusinessService.subscribeInbox(() => { void state.reload(false); }), [state.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

export function ShopBizDashboard({ rows, role }: { rows: ShopBizInboxRow[]; role: ShopBizRole }) {
  if (role === 'manufacturer') {
    const d = manufacturerDashboard(rows);
    return (
      <Grid>
        <Stat icon="paper-plane-outline" label="Quotations sent" value={d.quotationsSent} />
        <Stat icon="hourglass-outline" label="Awaiting response" value={d.awaitingResponse} tone={d.awaitingResponse ? 'alert' : 'neutral'} />
        <Stat icon="checkmark-circle-outline" label="Accepted" value={d.accepted} />
        <Stat icon="card-outline" label="Payment pending" value={d.paymentPending} tone={d.paymentPending ? 'alert' : 'neutral'} />
        <Stat icon="shield-checkmark-outline" label="Verified payments" value={d.verifiedPayments} tone="good" />
        <Stat icon="cube-outline" label="Awaiting packing" value={d.awaitingPacking} tone={d.awaitingPacking ? 'alert' : 'neutral'} />
        <Stat icon="car-outline" label="Awaiting dispatch" value={d.awaitingDispatch} />
        <Stat icon="ribbon-outline" label="Completed" value={d.completed} tone="good" />
      </Grid>
    );
  }
  const d = shopOwnerDashboard(rows);
  return (
    <Grid>
      <Stat icon="document-text-outline" label="Quotations received" value={d.received} />
      <Stat icon="hourglass-outline" label="Awaiting my acceptance" value={d.awaitingAcceptance} tone={d.awaitingAcceptance ? 'alert' : 'neutral'} />
      <Stat icon="create-outline" label="Revision requests" value={d.revisionRequests} />
      <Stat icon="checkmark-circle-outline" label="Accepted" value={d.accepted} />
      <Stat icon="card-outline" label="Payments pending" value={d.paymentsPending} tone={d.paymentsPending ? 'alert' : 'neutral'} />
      <Stat icon="shield-checkmark-outline" label="Verified payments" value={d.verifiedPayments} tone="good" />
      <Stat icon="cube-outline" label="Awaiting dispatch" value={d.awaitingDispatch} />
      <Stat icon="car-outline" label="In transit" value={d.inTransit} />
      <Stat icon="ribbon-outline" label="Received" value={d.receivedOrders} tone="good" />
    </Grid>
  );
}

export function ShopBizConversationRow({ r, role }: { r: ShopBizInboxRow; role: ShopBizRole }) {
  const router = useRouter();
  const title = role === 'manufacturer' ? r.shop_name || 'Shop' : r.manufacturer_name || 'Manufacturer';
  const sub = role === 'manufacturer'
    ? [r.shop_owner_name, r.shop_code, r.shop_location].filter(Boolean).join(' · ')
    : r.manufacturer_verified ? 'Verified manufacturer' : 'Manufacturer';
  return (
    <Pressable onPress={() => router.push(conversationRoute(role, r.id) as any)} style={({ pressed }) => [st.row, softColour(), r.unread_count > 0 && st.rowUnread, pressed && { opacity: 0.85 }]}
      accessibilityRole="button" accessibilityLabel={`Open conversation with ${title}`} testID={`shopbiz-row-${r.request_no}`}>
      <View style={st.avatar}><Ionicons name={role === 'manufacturer' ? 'storefront-outline' : 'business-outline'} size={20} color="#148A3A" /></View>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={st.topLine}>
          <Text style={st.title} numberOfLines={1}>{title}</Text>
          <Text style={st.time}>{formatRelativeTime(r.last_message_at ?? r.created_at)}</Text>
        </View>
        {sub ? <Text style={st.sub} numberOfLines={1}>{sub}</Text> : null}
        <Text style={st.sub} numberOfLines={1}>Request {r.request_no}{r.quote_no ? ` · ${r.quote_no}` : ''}{r.quotation_amount ? ` · ${money(r.quotation_amount)}` : r.total_amount ? ` · ${money(r.total_amount)}` : ''}</Text>
        <Text style={[st.preview, r.unread_count > 0 && { fontFamily: Fonts.sansBold }]} numberOfLines={1}>{r.last_message_preview || 'No messages yet'}</Text>
        <View style={st.pills}>
          <OrderPill status={r.order_status} />
          {r.commerce_mode === 'QUOTED' && r.quotation_status !== 'NONE' ? <QuotationPill status={r.quotation_status} /> : null}
          {r.payment_status !== 'PAYMENT_NOT_CREATED' ? <PaymentPill status={r.payment_status} /> : null}
        </View>
      </View>
      <UnreadBadge count={r.unread_count} />
    </Pressable>
  );
}

/** Full block: dashboard + search + filters + list. */
export function ShopBizInboxPanel({ role }: { role: ShopBizRole }) {
  const inbox = useShopBizInbox();
  const [filter, setFilter] = useState<ShopBizFilter>('all');
  const [q, setQ] = useState('');
  const rows = inbox.data ?? [];
  const shown = useMemo(() => searchRows(rows.filter((r) => matchesFilter(r, filter, role)), q), [rows, filter, q, role]);
  const fresh = useFreshIds(useMemo(() => rows.map((r) => r.id), [rows]), Boolean(inbox.data));
  const options = role === 'manufacturer' ? MANUFACTURER_FILTERS : SHOP_OWNER_FILTERS;
  return (
    <View style={{ gap: 12 }} testID={`shopbiz-inbox-${role}`}>
      {inbox.error ? <ErrorBox message={inbox.error} onRetry={() => inbox.reload(true)} /> : null}
      {inbox.loading && !inbox.data ? <Loading text="Loading conversations…" /> : (
        <>
          <ShopBizDashboard rows={rows} role={role} />
          <SearchBox value={q} onChange={setQ} placeholder={role === 'manufacturer' ? 'Search shop, shop ID, request or quotation' : 'Search manufacturer, request or quotation'} />
          <Chips options={options as any} value={filter} onChange={setFilter as any} />
          {totalUnread(rows) > 0 ? <Text style={st.sub}>{totalUnread(rows)} unread message{totalUnread(rows) === 1 ? '' : 's'}</Text> : null}
          {shown.length ? shown.map((r) => <NewFreshItem key={r.id} fresh={fresh.has(r.id)}><ShopBizConversationRow r={r} role={role} /></NewFreshItem>) : (
            <Empty icon="chatbubbles-outline" title={rows.length ? 'No conversations match' : 'No shop conversations yet'}
              text={rows.length ? 'Try another filter or search.' : role === 'manufacturer' ? 'A conversation starts automatically when a shop owner submits a stock request to you.' : 'A conversation starts automatically when you request stock from a manufacturer.'} />
          )}
        </>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: '#DBF1DE', padding: 12 },
  rowUnread: { borderColor: '#148A3A', backgroundColor: '#F4FBF5' },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#E6F6E9', alignItems: 'center', justifyContent: 'center' },
  topLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { flex: 1, fontFamily: Fonts.sansBold, fontSize: 14, color: T.deepGreen },
  time: { fontFamily: Fonts.sans, fontSize: 11, color: T.mutedText },
  sub: { fontFamily: Fonts.sans, fontSize: 11.5, color: T.mutedText },
  preview: { fontFamily: Fonts.sans, fontSize: 12.5, color: T.deepGreen },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
});

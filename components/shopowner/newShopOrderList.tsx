// Shop owner order lists: My Orders, Quotations and Delivery Tracking are the same records seen from three stages.
import React, { useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { Button } from '@/components/common/Button';
import NewFreshItem from '@/components/motion/newFreshItem';
import { useFreshIds } from '@/components/motion/newMotionHooks';
import { Chips, Empty, ErrorBox, Hero, Loading, MfgPage, SearchBox, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { OrderCard } from '@/components/shopbiz/newFulfilUi';
import { useRealtimeReload } from '@/components/shopowner/newShopUi';
import { awaitsReceipt, inShopView, type ShopView } from '@/services/newShopFulfilmentRules';
import { newShopFulfilmentService, type FulfilOrder } from '@/services/newShopFulfilmentService';

type Filter = { value: string; label: string; test: (o: FulfilOrder) => boolean };
const all: Filter = { value: 'all', label: 'All', test: () => true };
const PAY = ['QUOTATION_ACCEPTED', 'PAYMENT_PENDING'];
const VIEW: Record<ShopView, { title: string; hero: string; sub: string; empty: string; filters: Filter[] }> = {
  quotations: {
    title: 'Quotations', hero: 'Quotations from manufacturers', sub: 'Open one to accept it, ask for a change or reject it in the business chat.', empty: 'A quotation appears here when a manufacturer answers your request.',
    filters: [{ value: 'open', label: 'To review', test: (o) => o.stage === 'QUOTED' }, { value: 'pay', label: 'To pay', test: (o) => PAY.includes(o.stage) }, all],
  },
  orders: {
    title: 'My Orders', hero: 'My orders', sub: 'From payment to receipt. Stock is added to your shop only after you confirm what arrived.', empty: 'An order appears here when you accept a quotation.',
    filters: [{ value: 'active', label: 'Active', test: (o) => !['COMPLETED', 'CANCELLED', 'RECEIVED'].includes(o.stage) }, { value: 'done', label: 'Received', test: (o) => ['COMPLETED', 'RECEIVED'].includes(o.stage) }, { value: 'closed', label: 'Cancelled', test: (o) => o.stage === 'CANCELLED' }, all],
  },
  deliveries: {
    title: 'Delivery Tracking', hero: 'Deliveries', sub: 'Follow the dispatch, then count the packets and confirm the receipt.', empty: 'Packed and dispatched orders appear here.',
    filters: [{ value: 'confirm', label: 'Awaiting my receipt', test: (o) => awaitsReceipt(o.stage) }, { value: 'ready', label: 'Ready', test: (o) => o.stage === 'READY_FOR_DISPATCH' }, { value: 'done', label: 'Received', test: (o) => ['COMPLETED', 'RECEIVED'].includes(o.stage) }, all],
  },
};

export default function NewShopOrderList({ view }: { view: ShopView }) {
  const v = VIEW[view];
  const router = useRouter();
  const data = useAsyncData(() => newShopFulfilmentService.orders('shop_owner'));
  useRealtimeReload(['new_shop_requests'], () => { void data.reload(false); });
  const [picked, setPicked] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const mine = useMemo(() => (data.data ?? []).filter((o) => inShopView(o, view)), [data.data, view]);
  const f = picked ?? v.filters.find((x) => mine.some(x.test))?.value ?? 'all';
  const t = q.trim().toLowerCase();
  const list = mine.filter((o) => (t ? [o.request_no, o.manufacturer_name ?? '', o.quote_no ?? '', o.dispatch_no ?? '', o.tracking_number ?? '', ...o.items.map((i) => i.product_name)].some((x) => x.toLowerCase().includes(t)) : v.filters.find((x) => x.value === f)!.test(o)));
  const fresh = useFreshIds(useMemo(() => mine.map((o) => o.id), [mine]), Boolean(data.data));
  const open = (o: FulfilOrder) => {
    if (view === 'quotations' && ['QUOTED', ...PAY].includes(o.stage) && o.conversation_id) router.push({ pathname: '/shop-owner/newShopBusinessChat', params: { id: o.conversation_id } } as any);
    else router.push({ pathname: '/shop-owner/newShopOrderTracking', params: { id: o.id } } as any);
  };
  return (
    <MfgPage title={v.title} state={data} testID={`shop-${view}-screen`}>
      <Hero kicker="SHOP OWNER" title={v.hero} sub={v.sub} />
      <SearchBox value={q} onChange={setQ} placeholder="Search order, manufacturer or pickle" />
      {t ? null : <Chips value={f} onChange={setPicked} options={v.filters.map((x) => { const n = mine.filter(x.test).length; return { value: x.value, label: x.value !== 'all' && n ? `${x.label} (${n})` : x.label }; })} />}
      {data.error ? <ErrorBox message={data.error} onRetry={() => data.reload(true)} /> : null}
      {data.loading && !data.data ? <Loading /> : null}
      {data.data && list.length === 0 ? <Empty icon="cube-outline" title="Nothing here" text={mine.length ? undefined : v.empty} /> : null}
      {list.map((o) => <NewFreshItem key={o.id} fresh={fresh.has(o.id)} from="above"><OrderCard o={o} role="shop_owner" onPress={() => open(o)} /></NewFreshItem>)}
      {data.data && !mine.length ? <Button title="Browse the marketplace" variant="secondary" onPress={() => router.push('/shop-owner/newShopMarketplace' as any)} /> : null}
    </MfgPage>
  );
}

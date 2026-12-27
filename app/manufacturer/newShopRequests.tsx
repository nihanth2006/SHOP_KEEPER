import React, { useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import NewFreshItem from '@/components/motion/newFreshItem';
import { useFreshIds } from '@/components/motion/newMotionHooks';
import { Chips, Empty, ErrorBox, Hero, Loading, MfgPage, SearchBox, money, useAsyncData } from '@/components/manufacturer/newMfgUi';
import NewDirectShopRequests from '@/components/shopbiz/newDirectShopRequests';
import { OrderCard } from '@/components/shopbiz/newFulfilUi';
import { useRealtimeReload } from '@/components/shopowner/newShopUi';
import { fetchShopRequests } from '@/services/newMfgRedesignService';
import { MFG_SECTIONS, mfgSection, type MfgSection } from '@/services/newShopFulfilmentRules';
import { newShopFulfilmentService } from '@/services/newShopFulfilmentService';

/**
 * Pickle Outlet Sales: every shop order, grouped by the stage it is in. The list only shows and opens orders; each stage is worked on its own order screen.
 * Quotation and payment happen in the business chat, batches / packaging / dispatch on the order screen, and the shop owner confirms the receipt.
 */
export default function NewShopRequestsScreen() {
  const router = useRouter();
  const { section } = useLocalSearchParams<{ section?: string }>();
  const data = useAsyncData(async () => ({ orders: await newShopFulfilmentService.orders('manufacturer'), direct: (await fetchShopRequests()).some((r) => r.commerceMode === 'DIRECT') }));
  useRealtimeReload(['new_shop_requests'], () => { void data.reload(false); });
  const [picked, setPicked] = useState<MfgSection | 'direct' | null>(MFG_SECTIONS.some((s) => s.value === section) ? (section as MfgSection) : null);
  const [q, setQ] = useState('');
  const orders = useMemo(() => data.data?.orders ?? [], [data.data]);
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const o of orders) { const k = mfgSection(o); m.set(k, (m.get(k) ?? 0) + 1); } return m; }, [orders]);
  // Opens on the first stage that has work waiting, until the user picks one.
  const f = picked ?? MFG_SECTIONS.find((s) => s.value !== 'completed' && s.value !== 'closed' && counts.get(s.value))?.value ?? 'new';
  const list = useMemo(() => orders.filter((o) => {
    const t = q.trim().toLowerCase();
    if (t) return [o.request_no, o.shop_name, o.shop_number, o.shop_code ?? '', o.quote_no ?? '', o.dispatch_no ?? '', ...o.items.map((i) => i.product_name)].some((x) => x.toLowerCase().includes(t));
    return mfgSection(o) === f;
  }), [orders, f, q]);
  const fresh = useFreshIds(useMemo(() => orders.map((o) => o.id), [orders]), Boolean(data.data));
  const active = orders.filter((o) => ['paid', 'allocation', 'packaging', 'ready'].includes(mfgSection(o)));
  return (
    <MfgPage title="Pickle Outlet Sales" state={data} testID="shop-requests-screen">
      <Hero kicker="SHOP ORDERS" title="Orders from shops" sub={active.length ? `${active.length} paid order${active.length === 1 ? '' : 's'} to prepare, worth ${money(active.reduce((s, o) => s + o.final_payable, 0))}.` : 'No paid orders are waiting to be prepared.'} />
      <SearchBox value={q} onChange={setQ} placeholder="Search order, shop, Shop ID or pickle" />
      {q.trim() ? null : (
        <Chips value={f} onChange={setPicked} options={[...MFG_SECTIONS.map((s) => ({ value: s.value as MfgSection | 'direct', label: `${s.label}${counts.get(s.value) ? ` (${counts.get(s.value)})` : ''}` })), ...(data.data?.direct ? [{ value: 'direct' as const, label: 'Direct requests' }] : [])]} />
      )}
      {data.error ? <ErrorBox message={data.error} onRetry={() => data.reload(true)} /> : null}
      {data.loading && !data.data ? <Loading /> : null}
      {f === 'direct' && !q.trim() ? <NewDirectShopRequests /> : (
        <>
          {data.data && list.length === 0 ? <Empty icon="storefront-outline" title={q.trim() ? 'Nothing matches your search' : 'Nothing here'} text={q.trim() ? undefined : MFG_SECTIONS.find((s) => s.value === f)?.empty} /> : null}
          {list.map((o) => <NewFreshItem key={o.id} fresh={fresh.has(o.id)} from="above"><OrderCard o={o} role="manufacturer" onPress={() => router.push({ pathname: '/manufacturer/newShopOrderFulfilment', params: { id: o.id } } as any)} /></NewFreshItem>)}
        </>
      )}
    </MfgPage>
  );
}

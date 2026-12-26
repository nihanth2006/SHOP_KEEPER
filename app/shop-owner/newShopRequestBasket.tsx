import React, { useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from '@/theme/newThemedReactNative';
import { Button } from '@/components/common/Button';
import { Card, Empty, ErrorBox, Field, Hero, Loading, MfgPage, Pill, Row, fmtQty, money, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { fs } from '@/components/shopbiz/newFulfilUi';
import { useRealtimeReload } from '@/components/shopowner/newShopUi';
import { browseShopListings, fetchMyShopProfile, submitShopRequest } from '@/services/newMfgRedesignService';
import { packetLabel } from '@/services/newPacketConversion';
import { MAX_REQUEST_KG } from '@/services/newShopFulfilmentRules';
import { calculateSelection, newIdempotencyKey } from '@/services/newShopOwnerRules';
import { useAppStore } from '@/store/useAppStore';
import { useShopBasket } from '@/store/newShopBasketStore';

/** Several pickles of one manufacturer in one stock request. Prices and availability are read again from the live listings. */
export default function NewShopRequestBasketScreen() {
  const router = useRouter();
  const showToast = useAppStore((s) => s.showToast);
  const { entries, remove, clear } = useShopBasket();
  const data = useAsyncData(async () => ({ listings: await browseShopListings(), profile: await fetchMyShopProfile() }));
  useRealtimeReload(['new_outlet_stock_listings'], () => { void data.reload(false); });
  const [address, setAddress] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef({ of: '', key: '' });
  const profile = data.data?.profile ?? null;
  const to = address ?? (profile ? `${profile.address}, ${profile.city}${profile.pincode ? ' ' + profile.pincode : ''}` : '');
  const lines = entries.map((e) => {
    const l = data.data?.listings.find((x) => x.listingId === e.listingId) ?? null;
    return { e, l, calc: l ? calculateSelection(e.packets, e.madeToOrder ? MAX_REQUEST_KG : l.remainingKg, l.pricePerKg, l.allowedPacketGrams) : null };
  });
  const ok = lines.length > 0 && lines.every((x) => x.calc?.ok) && to.trim().length >= 5 && !busy;
  const total = lines.reduce((s, x) => s + (x.calc?.totalAmount ?? 0), 0); const kg = lines.reduce((s, x) => s + (x.calc?.totalKg ?? 0), 0);
  const send = async () => {
    const items = lines.flatMap(({ e }) => e.packets.map((p) => ({ listingId: e.listingId, packetGrams: p.grams, packets: p.packets, ...(e.madeToOrder ? { madeToOrder: true } : {}) })));
    // The same content keeps its key, so a retry after a lost connection cannot create a second request.
    const of = JSON.stringify([items, to, notes]); if (key.current.of !== of) key.current = { of, key: newIdempotencyKey() };
    setBusy(true);
    try {
      const r = await submitShopRequest(items, to.trim(), notes.trim(), key.current.key);
      showToast(r?.duplicate ? 'This request was already sent.' : `Request ${r?.requestNo ?? ''} sent to ${entries[0]?.manufacturerName}.`, 'success');
      clear(); router.replace({ pathname: '/shop-owner/newShopRequestDetails', params: { id: r.requestId } } as any);
    } catch (e: any) { showToast(e?.message ?? 'Could not send the request.', 'error'); await data.reload(false); } finally { setBusy(false); }
  };
  return (
    <MfgPage title="Stock request" state={data} testID="shop-basket-screen">
      {data.error ? <ErrorBox message={data.error} onRetry={() => data.reload(true)} /> : null}
      {data.loading && !data.data ? <Loading /> : null}
      {!entries.length ? <><Empty icon="basket-outline" title="No pickles chosen yet" text="Open a pickle in the marketplace, choose the packets and add it here." /><Button title="Browse the marketplace" onPress={() => router.push('/shop-owner/newShopMarketplace' as any)} /></> : null}
      {entries.length && data.data ? (
        <>
          <Hero kicker="REQUEST TO" title={entries[0].manufacturerName} sub={`${entries.length} pickle${entries.length === 1 ? '' : 's'} · ${fmtQty(kg, 'kg')}`} />
          {lines.map(({ e, l, calc }) => (
            <Card key={e.listingId} testID={`basket-line-${e.productName}`}>
              <View style={fs.head}><Text style={fs.title}>{e.productName}</Text><Pressable onPress={() => remove(e.listingId)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${e.productName}`}><Text style={fs.action}>Remove</Text></Pressable></View>
              {calc?.lines.map((x) => <Row key={x.grams} label={`${x.packets} × ${packetLabel(x.grams)}`} value={`${fmtQty(x.weightKg, 'kg')} · ${money(x.amount)}`} />)}
              {l && calc && e.madeToOrder && calc.totalKg > l.remainingKg ? <Text style={fs.muted}>{fmtQty(l.remainingKg, 'kg')} is ready; the rest will be produced for you if the manufacturer agrees.</Text> : null}
              {!l ? <Pill label="No longer available. Remove it." tone="bad" /> : calc?.error ? <Pill label={calc.error} tone="bad" /> : null}
              <Pressable onPress={() => router.push({ pathname: '/shop-owner/newShopPickleDetails', params: { id: e.listingId } } as any)} hitSlop={6} accessibilityRole="button"><Text style={fs.action}>Change packets</Text></Pressable>
            </Card>
          ))}
          <Button title="Add another pickle" compact variant="secondary" onPress={() => router.push('/shop-owner/newShopMarketplace' as any)} testID="basket-add-more" />
          <Card>
            <Row label="Expected amount" value={money(total)} bold />
            <Text style={fs.muted}>The manufacturer answers with a quotation. Nothing is reserved or charged now.</Text>
            <Field label="Delivery address" value={to} onChange={setAddress} multiline />
            <Field label="Notes for the manufacturer (optional)" value={notes} onChange={setNotes} multiline />
            <Button title="Send stock request" loading={busy} disabled={!ok} onPress={send} testID="basket-send-btn" />
          </Card>
        </>
      ) : null}
    </MfgPage>
  );
}

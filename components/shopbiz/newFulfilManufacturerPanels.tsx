// Manufacturer side of one paid order: batches (existing stock or new production), packaging, dispatch and delivery. Each panel does one stage.
import React, { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from '@/theme/newThemedReactNative';
import { Button } from '@/components/common/Button';
import { Card, Chips, ErrorBox, Field, Loading, Pill, ReasonDialog, Row, fmtDate, fmtQty, money } from '@/components/manufacturer/newMfgUi';
import { DiscrepancyCard, FileChip, FilePicker, Sheet, fmtWhen, fs } from '@/components/shopbiz/newFulfilUi';
import { packetLabel } from '@/services/newPacketConversion';
import { DELIVERY_METHODS, checkPacking, coverage, dispatchProblem, kgOf, methodLabel, packetsFromKg, type DeliveryMethod } from '@/services/newShopFulfilmentRules';
import { newShopFulfilmentService as svc, type FulfilAllocation, type FulfilDetail, type FulfilDiscrepancy, type FulfilItem, type FulfilPhoto, type FulfilSource, type OpenBatch } from '@/services/newShopFulfilmentService';

export type Run = (key: string, fn: () => Promise<any>, ok: string) => Promise<boolean>;
interface PanelProps { d: FulfilDetail; busy: string | null; run: Run; toast: (m: string, t?: 'success' | 'error') => void }
const digits = (v: string) => v.replace(/[^0-9]/g, '');
const SOURCE_NAME: Record<string, string> = { LISTING: 'Outlet stock', JARS: 'Finished jars', BATCH: 'Finished batch, not packed' };

// ---------------------------------------------------------------- batches
export function BatchesPanel({ d, busy, run }: PanelProps) {
  const router = useRouter();
  const [pick, setPick] = useState<FulfilItem | null>(null);
  const [make, setMake] = useState<{ productId: string; name: string; kg: number } | null>(null);
  const [short, setShort] = useState<FulfilItem | null>(null);
  const [drop, setDrop] = useState<FulfilAllocation | null>(null);
  const id = String(d.order.id); const stage = String(d.order.fulfilment_status);
  const editable = ['PAID', 'BATCH_ALLOCATED', 'PRODUCTION_IN_PROGRESS', 'PRODUCTION_COMPLETED', 'PACKAGING_IN_PROGRESS'].includes(stage);
  const lines = d.items.filter((i) => !['REJECTED', 'RELEASED'].includes(i.item_status));
  const held = d.allocations.filter((a) => a.status === 'HELD');
  const products = Array.from(new Map(lines.map((i) => [i.product_id, i.product_name])));
  return (
    <>
      {held.length && editable ? (
        <Card testID="fulfil-reserved">
          <Text style={fs.title}>Stock is already reserved for this order</Text>
          <Text style={fs.muted}>{held.reduce((s, a) => s + a.packets, 0)} packets ({fmtQty(held.reduce((s, a) => s + a.kg, 0), 'kg')}) were held when the shop accepted the quotation. No new production is needed for them.</Text>
          <Button title="Use the reserved batches" loading={busy === 'reserved'} disabled={!!busy} onPress={() => run('reserved', () => svc.useReserved(id), 'Batches allocated to this order.')} testID="fulfil-use-reserved" />
        </Card>
      ) : null}
      {products.map(([pid, name]) => {
        const mine = lines.filter((i) => i.product_id === pid);
        const openKg = mine.reduce((s, i) => s + kgOf(coverage(i, d.allocations).open, i.packet_grams), 0);
        const made = d.batches.filter((b) => b.product_id === pid);
        const running = made.some((b) => ['PLANNED', 'IN_PRODUCTION'].includes(b.status));
        return (
          <Card key={pid} testID={`fulfil-product-${pid}`}>
            <View style={fs.head}><Text style={fs.title}>{name}</Text><Pill label={openKg > 0 ? `${fmtQty(openKg, 'kg')} to allocate` : 'Covered'} tone={openKg > 0 ? 'warn' : 'good'} /></View>
            {mine.map((i) => {
              const c = coverage(i, d.allocations);
              return (
                <View key={i.id} style={fs.block}>
                  <Row label={`${packetLabel(i.packet_grams)} packets`} value={`${c.held + c.allocated} of ${c.needed} covered`} bold />
                  {d.allocations.filter((a) => a.request_item_id === i.id).map((a) => (
                    <View key={a.id} style={fs.head}>
                      <View style={{ flex: 1 }}>
                        <Text style={fs.line}>{a.packets} packets · {a.batch_code}</Text>
                        <Text style={fs.muted}>{a.status === 'HELD' ? 'Reserved, not confirmed' : 'Allocated'} · {fmtQty(a.kg, 'kg')} · best before {fmtDate(a.expiry_date)}</Text>
                        {a.recalled ? <Text style={fs.bad}>This batch was recalled. Release it.</Text> : null}
                      </View>
                      {editable && a.packed === 0 ? <Pressable onPress={() => setDrop(a)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Release ${a.packets} packets of batch ${a.batch_code}`}><Text style={fs.action}>Release</Text></Pressable> : null}
                    </View>
                  ))}
                  {i.packets_short > 0 ? <Text style={fs.bad}>{i.packets_short} packets will not be supplied: {i.short_reason}</Text> : null}
                  {editable && (c.open > 0 || i.packets_short > 0) ? (
                    <View style={fs.actions}>
                      {c.open > 0 ? <Button title="Choose a batch" compact disabled={!!busy} onPress={() => setPick(i)} testID={`fulfil-pick-${i.packet_grams}`} /> : null}
                      <Button title={i.packets_short > 0 ? 'Change partial supply' : 'Cannot supply all'} compact variant="secondary" disabled={!!busy} onPress={() => setShort(i)} />
                    </View>
                  ) : null}
                </View>
              );
            })}
            {made.map((b) => (
              <View key={b.id} style={fs.block}>
                <View style={fs.head}><Text style={fs.line}>New batch {b.batch_code}</Text><Pill label={b.status === 'PLANNED' ? 'Planned' : b.status === 'IN_PRODUCTION' ? 'In production' : b.status === 'COMPLETED' ? 'Finished' : 'Not usable'} tone={b.status === 'COMPLETED' ? 'good' : b.status === 'FAILED' ? 'bad' : 'info'} /></View>
                <Text style={fs.muted}>{fmtQty(b.needed_kg, 'kg')} needed{b.planned_kg ? ` · ${fmtQty(b.planned_kg, 'kg')} planned` : ''}{b.finished_kg != null ? ` · ${fmtQty(b.finished_kg, 'kg')} finished · ${fmtQty(b.free_kg ?? 0, 'kg')} free` : ''}</Text>
                {b.finished_kg != null && openKg > 0 && (b.free_kg ?? 0) < openKg ? <Text style={fs.bad}>This batch does not cover everything that is still open. Add another batch, or record a partial supply.</Text> : null}
                {b.status === 'PLANNED' ? <Button title="Continue in Production" compact onPress={() => router.push({ pathname: '/manufacturer/newStartProduction', params: { productId: pid } } as any)} testID="fulfil-open-production" /> : null}
                {b.status === 'IN_PRODUCTION' && b.batch_id ? <Button title="Open this batch" compact variant="secondary" onPress={() => router.push({ pathname: '/manufacturer/newBatchDetails', params: { batchId: b.batch_id! } } as any)} /> : null}
              </View>
            ))}
            {editable && openKg > 0 && !running ? <Button title="Start a production batch" compact variant="secondary" disabled={!!busy} onPress={() => setMake({ productId: pid, name, kg: openKg })} testID={`fulfil-produce-${pid}`} /> : null}
          </Card>
        );
      })}
      {pick ? <SourceSheet d={d} item={pick} busy={busy} run={run} onClose={() => setPick(null)} /> : null}
      {make ? <ProductionSheet requestId={id} make={make} busy={busy} run={run} onClose={() => setMake(null)} /> : null}
      {short ? <ShortSheet d={d} item={short} busy={busy} run={run} onClose={() => setShort(null)} /> : null}
      <ReasonDialog visible={!!drop} title="Release this batch?" message="The packets go back to where they came from, and this order line is open again." confirmLabel="Release" requireReason={false} onCancel={() => setDrop(null)}
        onConfirm={() => { const a = drop!; setDrop(null); void run('release', () => svc.release(a.id), 'Batch released.'); }} />
    </>
  );
}

function SourceSheet({ d, item, busy, run, onClose }: { d: FulfilDetail; item: FulfilItem; busy: string | null; run: Run; onClose: () => void }) {
  const [list, setList] = useState<FulfilSource[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [life, setLife] = useState('');
  const open = coverage(item, d.allocations).open;
  const load = () => { setError(null); svc.sources(String(d.order.id), item.product_id).then(setList).catch((e) => setError(e?.message ?? 'Could not load your stock.')); };
  useEffect(load, [d.order.id, item.product_id]);
  const s = list?.find((x) => `${x.source}:${x.source_id}` === on) ?? null;
  const cap = s ? Math.min(open, packetsFromKg(s.available_kg, item.packet_grams)) : 0;
  const n = Number(qty); const needLife = s?.source === 'BATCH' && !s.expiry_date;
  const ok = !!s && Number.isInteger(n) && n >= 1 && n <= cap && (!needLife || (Number(life) >= 1 && Number(life) <= 1095));
  return (
    <Sheet visible title={`Batch for ${packetLabel(item.packet_grams)} packets`} onClose={onClose} testID="fulfil-source-sheet">
      <Text style={fs.muted}>{item.product_name} · {open} packets ({fmtQty(kgOf(open, item.packet_grams), 'kg')}) still need a batch. Only finished, unexpired stock is listed.</Text>
      {error ? <ErrorBox message={error} onRetry={load} /> : null}
      {!list && !error ? <Loading text="Checking your finished stock…" /> : null}
      {list && !list.length ? <Text style={fs.line}>No finished stock of this pickle is available. Start a production batch instead.</Text> : null}
      {(list ?? []).map((x) => {
        const key = `${x.source}:${x.source_id}`; const max = Math.min(open, packetsFromKg(x.available_kg, item.packet_grams));
        return (
          <Pressable key={key} disabled={max < 1} onPress={() => { setOn(key); setQty(String(max)); }} accessibilityRole="radio" accessibilityState={{ selected: on === key }} testID={`fulfil-source-${x.source}`}
            style={{ backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: on === key ? 2 : 1, borderColor: on === key ? '#075B25' : '#E7E1D2', padding: 12, gap: 3, opacity: max < 1 ? 0.55 : 1 }}>
            <View style={fs.head}><Text style={fs.title}>{x.batch_code}</Text><Text style={fs.line}>{fmtQty(x.available_kg, 'kg')}</Text></View>
            <Text style={fs.muted}>{SOURCE_NAME[x.source]}{x.jars ? ` · ${x.jars} × ${packetLabel(x.jar_grams ?? 0)}` : ''}{x.expiry_date ? ` · best before ${fmtDate(x.expiry_date)}` : ' · best before not set'}</Text>
            <Text style={fs.muted}>Enough for {packetsFromKg(x.available_kg, item.packet_grams)} packets</Text>
          </Pressable>
        );
      })}
      {s ? (
        <>
          <Field label={`Packets (up to ${cap})`} value={qty} onChange={(v) => setQty(digits(v))} keyboardType="number-pad" error={qty && !(n >= 1 && n <= cap) ? `Enter 1 to ${cap}.` : undefined} />
          {needLife ? <Field label="Best before, days from production" value={life} onChange={(v) => setLife(digits(v))} keyboardType="number-pad" placeholder="For example 180" /> : null}
          {s.source === 'JARS' ? <Text style={fs.muted}>Whole jars are moved out of customer stock. Anything left over from a jar stays in your outlet stock.</Text> : null}
          <Button title={`Reserve ${ok ? fmtQty(kgOf(n, item.packet_grams), 'kg') : ''} for this order`} disabled={!ok || !!busy} loading={busy === 'allocate'} testID="fulfil-allocate-btn"
            onPress={async () => { if (await run('allocate', () => svc.allocate(String(d.order.id), item.id, s, n, needLife ? Number(life) : null), `Batch ${s.batch_code} allocated.`)) onClose(); }} />
        </>
      ) : null}
    </Sheet>
  );
}

function ProductionSheet({ requestId, make, busy, run, onClose }: { requestId: string; make: { productId: string; name: string; kg: number }; busy: string | null; run: Run; onClose: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState<OpenBatch[]>([]);
  useEffect(() => { svc.openBatches(make.productId).then(setOpen).catch(() => undefined); }, [make.productId]);
  const start = async () => {
    if (await run('produce', () => svc.startProduction(requestId, make.productId), 'Batch planned for this order.')) { onClose(); router.push({ pathname: '/manufacturer/newStartProduction', params: { productId: make.productId } } as any); }
  };
  return (
    <Sheet visible title="Produce for this order" onClose={onClose} testID="fulfil-production-sheet">
      <Text style={fs.muted}>{fmtQty(make.kg, 'kg')} of {make.name} is not covered by ready stock. A new batch follows your normal recipe, ingredient, preservation and finished-quantity steps. When it is finished, allocate it here; anything extra stays in your stock.</Text>
      <Button title={`Plan a new batch of ${fmtQty(make.kg, 'kg')}`} loading={busy === 'produce'} disabled={!!busy} onPress={start} testID="fulfil-plan-batch" />
      {open.length ? <Text style={fs.title}>Or use a batch that is already in production</Text> : null}
      {open.map((b) => (
        <View key={b.id} style={[fs.head, { backgroundColor: '#FFFFFF', borderRadius: 14, padding: 12 }]}>
          <View style={{ flex: 1 }}><Text style={fs.line}>{b.batch_code}</Text><Text style={fs.muted}>{b.status.replace(/_/g, ' ').toLowerCase()}{b.planned_output_kg ? ` · ${fmtQty(Number(b.planned_output_kg), 'kg')} planned` : ''}</Text></View>
          <Button title="Link" compact variant="secondary" disabled={!!busy} onPress={async () => { if (await run('link', () => svc.startProduction(requestId, make.productId, b.id), `Batch ${b.batch_code} linked.`)) onClose(); }} />
        </View>
      ))}
    </Sheet>
  );
}

function ShortSheet({ d, item, busy, run, onClose }: { d: FulfilDetail; item: FulfilItem; busy: string | null; run: Run; onClose: () => void }) {
  const c = coverage(item, d.allocations); const max = item.packets_approved - c.held - c.allocated;
  const [qty, setQty] = useState(String(item.packets_short || c.open)); const [why, setWhy] = useState(item.short_reason ?? '');
  const n = Number(qty || 0); const ok = Number.isInteger(n) && n >= 0 && n <= max && (n === 0 || why.trim().length >= 3) && n !== item.packets_short;
  return (
    <Sheet visible title="Partial supply" onClose={onClose}>
      <Text style={fs.muted}>{item.product_name} · {packetLabel(item.packet_grams)}. The shop owner is told at once. The unsupplied value ({money(kgOf(n, item.packet_grams) * item.price_per_kg)}) is recorded with the dispatch; settle it with them in Business Chat.</Text>
      <Field label={`Packets you cannot supply (0 to ${max})`} value={qty} onChange={(v) => setQty(digits(v))} keyboardType="number-pad" />
      {n > 0 ? <Field label="Reason for the shop owner" value={why} onChange={setWhy} multiline /> : null}
      <Button title={n === 0 ? 'Supply everything' : 'Save partial supply'} disabled={!ok || !!busy} loading={busy === 'short'} onPress={async () => { if (await run('short', () => svc.setShort(String(d.order.id), item.id, n, why.trim()), n ? 'Partial supply recorded.' : 'Partial supply undone.')) onClose(); }} />
    </Sheet>
  );
}

// ---------------------------------------------------------------- packaging
export function PackagingPanel({ d, busy, run }: PanelProps) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const id = String(d.order.id); const stage = String(d.order.fulfilment_status);
  const allocs = d.allocations.filter((a) => a.status === 'ALLOCATED' || a.status === 'DISPATCHED');
  const key = allocs.map((a) => `${a.id}:${a.packed}`).join('|');
  useEffect(() => { setVals({}); }, [key]);
  if (['PAID', 'PRODUCTION_IN_PROGRESS', 'PRODUCTION_COMPLETED'].includes(stage)) return <Card><Text style={fs.title}>Packing opens after allocation</Text><Text style={fs.muted}>Give every order line a batch first. Each packet is packed from the batch you allocated.</Text></Card>;
  const editing = stage === 'BATCH_ALLOCATED' || stage === 'PACKAGING_IN_PROGRESS';
  const check = checkPacking(allocs, editing ? vals : {});
  const dirty = allocs.some((a) => vals[a.id] !== undefined && Number(vals[a.id] || 0) !== a.packed);
  const save = () => svc.pack(id, allocs.map((a) => ({ allocationId: a.id, packets: Number(vals[a.id] ?? a.packed) || 0 })));
  const names = new Map(d.items.map((i) => [i.id, i.product_name]));
  const totalKg = allocs.reduce((s, a) => s + a.kg, 0);
  return (
    <>
      <Card testID="fulfil-packing">
        <View style={fs.head}><Text style={fs.title}>Pack for {d.order.shop_name}</Text>{editing ? <Pressable onPress={() => setVals(Object.fromEntries(allocs.map((a) => [a.id, String(a.packets)])))} hitSlop={8} accessibilityRole="button"><Text style={fs.action}>Fill all</Text></Pressable> : null}</View>
        <Text style={fs.muted}>These packets belong to this order only. Customer jars are packed separately.</Text>
        {allocs.map((a) => (
          <View key={a.id} style={fs.block}>
            <View style={fs.head}>
              <View style={{ flex: 1 }}>
                <Text style={fs.line}>{names.get(a.request_item_id)} · {packetLabel(a.packet_grams)}</Text>
                <Text style={fs.muted}>Batch {a.batch_code} · {a.packets} packets, {fmtQty(a.kg, 'kg')} allocated</Text>
              </View>
              {editing ? <View style={{ width: 92 }}><Field label="Packed" value={vals[a.id] ?? String(a.packed)} onChange={(v) => setVals((p) => ({ ...p, [a.id]: digits(v) }))} keyboardType="number-pad" /></View> : <Text style={fs.line}>{a.packed} packed</Text>}
            </View>
            {check.errors[a.id] ? <Text style={fs.bad}>{check.errors[a.id]}</Text> : null}
          </View>
        ))}
        <Row label="Packed" value={`${check.packets} packets`} bold />
        <Row label="Weight" value={`${fmtQty(check.kg, 'kg')} of ${fmtQty(totalKg, 'kg')}`} bold />
      </Card>
      {editing ? (
        <View style={fs.actions}>
          <Button title="Save packing" variant="secondary" disabled={!check.ok || !dirty || !!busy} loading={busy === 'pack'} onPress={() => run('pack', save, 'Packing saved.')} testID="fulfil-pack-save" />
          <Button title="Mark ready for dispatch" disabled={!check.ok || !check.complete || !!busy} loading={busy === 'ready'} onPress={() => run('ready', async () => { if (dirty || stage === 'BATCH_ALLOCATED') await save(); await svc.ready(id, true); }, 'Order is ready for dispatch.')} testID="fulfil-ready" />
        </View>
      ) : null}
      {stage === 'READY_FOR_DISPATCH' ? <Button title="Reopen packaging" compact variant="secondary" disabled={!!busy} loading={busy === 'reopen'} onPress={() => run('reopen', () => svc.ready(id, false), 'Packaging reopened.')} /> : null}
    </>
  );
}

// ---------------------------------------------------------------- dispatch and delivery
export function DispatchPanel({ d, busy, run, toast }: PanelProps) {
  const today = new Date(); const iso = (n: number) => { const x = new Date(today.getTime() + n * 86400000); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const [method, setMethod] = useState<DeliveryMethod>('COURIER');
  const [partner, setPartner] = useState(''); const [tracking, setTracking] = useState('');
  const [date, setDate] = useState(iso(0)); const [eta, setEta] = useState(() => { const q = String(d.quotation?.expected_delivery_date ?? ''); return q >= iso(0) ? q : iso(3); });
  const [notes, setNotes] = useState(''); const [proof, setProof] = useState<FulfilPhoto[]>([]);
  const [track2, setTrack2] = useState('');
  const id = String(d.order.id); const stage = String(d.order.fulfilment_status); const x = d.dispatch;
  if (x) return (
    <>
      <Card testID="fulfil-dispatch-record">
        <Text style={fs.title}>{x.dispatch_no}</Text>
        <DispatchFacts d={d} />
        {d.dispatch_lines.map((l) => <Text key={l.id} style={fs.line}>{l.product_name} · {l.packets_dispatched} × {packetLabel(l.packet_grams)} · batch {l.batch_code}{l.packets_received != null ? ` · received ${l.packets_received}` : ''}</Text>)}
      </Card>
      {x.status === 'DISPATCHED' || x.status === 'IN_TRANSIT' ? (
        <Card>
          <Text style={fs.title}>Delivery update</Text>
          <Text style={fs.muted}>This only informs the shop. Their stock changes when they confirm what arrived.</Text>
          {x.delivery_method !== 'PICKUP' && !x.tracking_number ? <Field label="Tracking number (optional)" value={track2} onChange={setTrack2} /> : null}
          <View style={fs.actions}>
            {x.status === 'DISPATCHED' ? <Button title="In transit" compact disabled={!!busy} loading={busy === 'transit'} onPress={() => run('transit', () => svc.deliveryUpdate(id, 'IN_TRANSIT', track2), 'The shop owner was told.')} testID="fulfil-in-transit" /> : null}
            <Button title="Delivered" compact variant={x.status === 'DISPATCHED' ? 'secondary' : 'primary'} disabled={!!busy} loading={busy === 'delivered'} onPress={() => run('delivered', () => svc.deliveryUpdate(id, 'DELIVERED', track2), 'The shop owner was asked to confirm the receipt.')} testID="fulfil-delivered" />
          </View>
        </Card>
      ) : null}
      {x.status === 'DELIVERED' ? <Text style={fs.muted}>Waiting for the shop owner to count the packets.</Text> : null}
      {d.discrepancies.map((k) => <Respond key={k.id} x={k} busy={busy} run={run} />)}
    </>
  );
  if (stage !== 'READY_FOR_DISPATCH') return <Card><Text style={fs.title}>Not ready yet</Text><Text style={fs.muted}>Dispatch opens when every packet of this order is packed and marked ready.</Text></Card>;
  const problem = dispatchProblem({ method, partner, dispatchDate: date, expected: eta });
  return (
    <Card testID="fulfil-dispatch-form">
      <Text style={fs.title}>Dispatch to {d.order.shop_name}</Text>
      <Text style={fs.muted}>{d.order.delivery_address}</Text>
      <Row label="Packets" value={`${d.allocations.reduce((s, a) => s + a.packets, 0)} · ${fmtQty(d.allocations.reduce((s, a) => s + a.kg, 0), 'kg')}`} bold />
      <Chips value={method} onChange={setMethod} options={DELIVERY_METHODS} />
      {method !== 'PICKUP' ? <Field label={method === 'OWN_VEHICLE' ? 'Vehicle or driver' : 'Courier or transporter'} value={partner} onChange={setPartner} /> : null}
      {method !== 'PICKUP' ? <Field label="Tracking number (optional)" value={tracking} onChange={setTracking} /> : null}
      <View style={fs.pair}><View style={{ flex: 1 }}><Field label="Dispatch date" value={date} onChange={setDate} placeholder="YYYY-MM-DD" /></View><View style={{ flex: 1 }}><Field label="Expected delivery" value={eta} onChange={setEta} placeholder="YYYY-MM-DD" /></View></View>
      <Field label="Notes for the shop (optional)" value={notes} onChange={setNotes} multiline />
      <FilePicker conversationId={d.conversation_id} files={proof} onChange={setProof} max={1} kind="any" label="Attach dispatch proof" onError={(m) => toast(m, 'error')} />
      {problem ? <Text style={fs.muted}>{problem}</Text> : null}
      <Button title="Dispatch order" disabled={!!problem || !!busy} loading={busy === 'dispatch'} testID="fulfil-dispatch-btn"
        onPress={() => run('dispatch', () => svc.dispatch(id, { method, partner: partner.trim(), tracking: tracking.trim(), dispatchDate: date, expected: eta, notes: notes.trim(), proof: proof[0] ?? null }), 'Order dispatched. The shop owner was told.')} />
    </Card>
  );
}

/** Dispatch facts, shared with the shop owner's tracking screen. */
export function DispatchFacts({ d }: { d: FulfilDetail }) {
  const x = d.dispatch; if (!x) return null;
  return (
    <>
      <Row label="Delivery" value={`${methodLabel(x.delivery_method)}${x.partner_name ? ` · ${x.partner_name}` : ''}`} />
      {x.tracking_number ? <Row label="Tracking" value={x.tracking_number} bold /> : null}
      <Row label="Dispatched" value={fmtDate(x.dispatch_date)} />
      {x.expected_delivery_date ? <Row label="Expected" value={fmtDate(x.expected_delivery_date)} /> : null}
      <Row label="Total" value={`${x.total_packets} packets · ${fmtQty(Number(x.total_kg), 'kg')}`} bold />
      {x.delivered_at ? <Row label="Delivered" value={fmtWhen(x.delivered_at)} /> : null}
      {x.received_at ? <Row label="Receipt confirmed" value={fmtWhen(x.received_at)} /> : null}
      {x.shortfall_packets > 0 ? <Text style={fs.bad}>{x.shortfall_packets} packets (worth {money(Number(x.shortfall_amount))}) of the paid quantity were not supplied.</Text> : null}
      {x.notes ? <Text style={fs.muted}>Note: {x.notes}</Text> : null}
      {x.proof_path ? <FileChip file={{ path: x.proof_path, name: x.proof_name ?? 'Dispatch proof' }} /> : null}
    </>
  );
}

function Respond({ x, busy, run }: { x: FulfilDiscrepancy; busy: string | null; run: Run }) {
  const [text, setText] = useState('');
  return (
    <DiscrepancyCard x={x}>
      {x.status !== 'RESOLVED' ? (
        <>
          <Field label={x.response ? 'Change your answer' : 'How will you settle this?'} value={text} onChange={setText} multiline placeholder="For example: replacement with the next order" />
          <Button title="Send answer" compact disabled={text.trim().length < 3 || !!busy} loading={busy === `respond-${x.id}`} onPress={async () => { if (await run(`respond-${x.id}`, () => svc.respond(x.id, text.trim()), 'Answer sent to the shop owner.')) setText(''); }} />
        </>
      ) : null}
    </DiscrepancyCard>
  );
}

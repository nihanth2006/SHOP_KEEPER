// Manufacturer <-> Shop Owner order fulfilment · pure rules (no network, no React). Unit-tested in newShopFulfilmentRules.test.ts.
// The database decides every stage and quantity; these helpers only name, group and pre-check what the screens show.
export type FulfilStage =
  | 'REQUESTED' | 'QUOTED' | 'QUOTATION_ACCEPTED' | 'PAYMENT_PENDING' | 'PAID' | 'BATCH_ALLOCATED' | 'PRODUCTION_IN_PROGRESS' | 'PRODUCTION_COMPLETED'
  | 'PACKAGING_IN_PROGRESS' | 'READY_FOR_DISPATCH' | 'DISPATCHED' | 'IN_TRANSIT' | 'RECEIVED' | 'COMPLETED' | 'CANCELLED' | 'REJECTED';
export type DeliveryStatus = 'DISPATCHED' | 'IN_TRANSIT' | 'DELIVERED' | 'RECEIVED';
type Tone = 'good' | 'warn' | 'bad' | 'info' | 'neutral';

const LABEL: Record<FulfilStage, string> = {
  REQUESTED: 'Requested', QUOTED: 'Quotation sent', QUOTATION_ACCEPTED: 'Awaiting payment', PAYMENT_PENDING: 'Payment in progress', PAID: 'Paid · awaiting preparation',
  BATCH_ALLOCATED: 'Batch allocated', PRODUCTION_IN_PROGRESS: 'Production in progress', PRODUCTION_COMPLETED: 'Production completed', PACKAGING_IN_PROGRESS: 'Packaging in progress',
  READY_FOR_DISPATCH: 'Ready for dispatch', DISPATCHED: 'Dispatched', IN_TRANSIT: 'In transit', RECEIVED: 'Received · difference open', COMPLETED: 'Completed', CANCELLED: 'Cancelled', REJECTED: 'Rejected',
};
/** "Delivered" is a carrier report inside the transit stage: the goods still wait for the shop owner's count. */
export function fulfilLabel(stage: string | null | undefined, delivery?: string | null): string {
  if (stage === 'IN_TRANSIT' && delivery === 'DELIVERED') return 'Delivered · awaiting receipt';
  return LABEL[stage as FulfilStage] ?? 'Unknown';
}
export function fulfilTone(stage: string | null | undefined): Tone {
  switch (stage) {
    case 'REQUESTED': case 'QUOTED': case 'QUOTATION_ACCEPTED': case 'PAYMENT_PENDING': case 'RECEIVED': return 'warn';
    case 'PAID': case 'READY_FOR_DISPATCH': case 'COMPLETED': return 'good';
    case 'CANCELLED': case 'REJECTED': return 'bad';
    case undefined: case null: return 'neutral';
    default: return 'info';
  }
}

// ---------- lists ----------
export interface FulfilRow { stage: string; status: string; delivery_status?: string | null; open_discrepancies?: number }
export type MfgSection = 'new' | 'quotations' | 'paid' | 'allocation' | 'packaging' | 'ready' | 'dispatched' | 'completed' | 'closed';
export const MFG_SECTIONS: ReadonlyArray<{ value: MfgSection; label: string; empty: string }> = [
  { value: 'new', label: 'New Requests', empty: 'New stock requests from shops appear here.' },
  { value: 'quotations', label: 'Quotations', empty: 'Quotations you have sent, and accepted ones that wait for payment, appear here.' },
  { value: 'paid', label: 'Paid Orders', empty: 'An order appears here once its payment has been verified.' },
  { value: 'allocation', label: 'Batch Allocation', empty: 'Orders that still need a batch, or whose batch is in production, appear here.' },
  { value: 'packaging', label: 'Preparation & Packaging', empty: 'Orders with every batch allocated appear here for packing.' },
  { value: 'ready', label: 'Ready for Dispatch', empty: 'Fully packed orders appear here.' },
  { value: 'dispatched', label: 'Dispatched Orders', empty: 'Orders on the way to a shop appear here.' },
  { value: 'completed', label: 'Completed Orders', empty: 'Orders whose receipt the shop has confirmed appear here.' },
  { value: 'closed', label: 'Rejected / cancelled', empty: 'Nothing was rejected or cancelled.' },
];
/** A paid order moves from "Paid Orders" to "Batch Allocation" as soon as its preparation has begun. */
export function mfgSection(r: FulfilRow): MfgSection {
  switch (r.stage) {
    case 'REQUESTED': return 'new';
    case 'QUOTED': case 'QUOTATION_ACCEPTED': case 'PAYMENT_PENDING': return 'quotations';
    case 'PAID': return r.status === 'PREPARING' ? 'allocation' : 'paid';
    case 'PRODUCTION_IN_PROGRESS': case 'PRODUCTION_COMPLETED': return 'allocation';
    case 'BATCH_ALLOCATED': case 'PACKAGING_IN_PROGRESS': return 'packaging';
    case 'READY_FOR_DISPATCH': return 'ready';
    case 'DISPATCHED': case 'IN_TRANSIT': return 'dispatched';
    case 'RECEIVED': case 'COMPLETED': return 'completed';
    default: return 'closed';
  }
}
export type ShopView = 'quotations' | 'orders' | 'deliveries';
export function inShopView(r: FulfilRow & { quote_no?: string | null }, view: ShopView): boolean {
  if (view === 'quotations') return !!r.quote_no;
  if (view === 'deliveries') return ['READY_FOR_DISPATCH', 'DISPATCHED', 'IN_TRANSIT', 'RECEIVED', 'COMPLETED'].includes(r.stage);
  return !['REQUESTED', 'QUOTED', 'REJECTED'].includes(r.stage);
}
export const awaitsReceipt = (stage: string): boolean => stage === 'DISPATCHED' || stage === 'IN_TRANSIT';
/** What the other side is waiting for from this person, in one line; null when nothing is due. */
export function nextAction(r: FulfilRow, role: 'manufacturer' | 'shop_owner'): string | null {
  if (role === 'manufacturer') {
    switch (r.stage) {
      case 'REQUESTED': return 'Send a quotation';
      case 'PAID': return 'Allocate a batch or start production';
      case 'PRODUCTION_IN_PROGRESS': return 'Finish the batch in Production';
      case 'PRODUCTION_COMPLETED': return 'Allocate the finished batch';
      case 'BATCH_ALLOCATED': case 'PACKAGING_IN_PROGRESS': return 'Pack the order';
      case 'READY_FOR_DISPATCH': return 'Dispatch the order';
      case 'RECEIVED': return r.open_discrepancies ? 'Answer the reported difference' : null;
      default: return null;
    }
  }
  switch (r.stage) {
    case 'QUOTED': return 'Review the quotation';
    case 'QUOTATION_ACCEPTED': case 'PAYMENT_PENDING': return 'Complete the payment';
    case 'DISPATCHED': case 'IN_TRANSIT': return 'Count the packets and confirm the receipt';
    case 'RECEIVED': return r.open_discrepancies ? 'Close the difference when it is settled' : null;
    default: return null;
  }
}

// ---------- progress timeline ----------
export interface TimelineStep { key: string; label: string; done: boolean; current: boolean; at: string | null }
export interface StageEvent { type: string; detail: Record<string, any> | null; at: string }
const STEPS: ReadonlyArray<{ key: string; label: string; stages: FulfilStage[] }> = [
  { key: 'request', label: 'Requested', stages: ['REQUESTED'] },
  { key: 'quote', label: 'Quotation', stages: ['QUOTED', 'QUOTATION_ACCEPTED', 'PAYMENT_PENDING'] },
  { key: 'paid', label: 'Payment verified', stages: ['PAID'] },
  { key: 'production', label: 'Production', stages: ['PRODUCTION_IN_PROGRESS', 'PRODUCTION_COMPLETED'] },
  { key: 'batch', label: 'Batch allocated', stages: ['BATCH_ALLOCATED'] },
  { key: 'packing', label: 'Packaging', stages: ['PACKAGING_IN_PROGRESS'] },
  { key: 'ready', label: 'Ready for dispatch', stages: ['READY_FOR_DISPATCH'] },
  { key: 'dispatched', label: 'Dispatched', stages: ['DISPATCHED'] },
  { key: 'transit', label: 'In transit', stages: ['IN_TRANSIT'] },
  { key: 'received', label: 'Receipt confirmed', stages: ['RECEIVED', 'COMPLETED'] },
];
/** Steps in order. Production is listed only for orders that used it; every time comes from the recorded stage history. */
export function buildTimeline(stage: string, events: StageEvent[]): TimelineStep[] {
  const seen = new Map<string, string>();
  for (const e of events) if (e.type === 'STAGE' && e.detail?.to) seen.set(String(e.detail.to), e.at);
  const steps = STEPS.filter((s) => s.key !== 'production' || s.stages.some((x) => seen.has(x) || x === stage));
  const at = steps.findIndex((s) => (s.stages as string[]).includes(stage));
  return steps.map((s, i) => ({ key: s.key, label: s.label, done: at >= 0 && (i < at || (i === at && stage === 'COMPLETED')), current: i === at && stage !== 'COMPLETED',
    at: at >= 0 && i <= at ? s.stages.map((x) => seen.get(x)).find(Boolean) ?? null : null }));
}

// ---------- allocation and packaging ----------
export const kgOf = (packets: number, grams: number): number => Math.round(packets * grams) / 1000;
export interface AllocLine { id: string; request_item_id: string; packets: number; packet_grams: number; status: string; packed: number }
export interface ItemLine { id: string; packet_grams: number; packets_approved: number; packets_short: number; item_status: string }
export interface Coverage { needed: number; held: number; allocated: number; packed: number; open: number }
/** open = packets that no batch covers yet (a reserved batch counts as cover, it only waits for a tap). */
export function coverage(item: ItemLine, allocs: AllocLine[]): Coverage {
  const mine = allocs.filter((a) => a.request_item_id === item.id);
  const sum = (f: (a: AllocLine) => boolean, v: (a: AllocLine) => number = (a) => a.packets) => mine.filter(f).reduce((s, a) => s + v(a), 0);
  const needed = Math.max(0, item.packets_approved - item.packets_short);
  const held = sum((a) => a.status === 'HELD'); const allocated = sum((a) => a.status === 'ALLOCATED' || a.status === 'DISPATCHED');
  return { needed, held, allocated, packed: sum(() => true, (a) => a.packed), open: Math.max(0, needed - held - allocated) };
}
export const packetsFromKg = (kg: number, grams: number): number => (grams > 0 ? Math.max(0, Math.floor((Math.round(kg * 1000) + 1e-6) / grams)) : 0);

export interface PackCheck { ok: boolean; errors: Record<string, string>; packets: number; kg: number; complete: boolean }
export function checkPacking(allocs: AllocLine[], entered: Record<string, string | undefined>): PackCheck {
  const errors: Record<string, string> = {}; let packets = 0; let grams = 0; let complete = allocs.length > 0;
  for (const a of allocs) {
    const raw = entered[a.id] ?? String(a.packed); const n = raw === '' ? 0 : Number(raw);
    if (!Number.isInteger(n) || n < 0) { errors[a.id] = 'Enter a whole number.'; complete = false; continue; }
    if (n > a.packets) { errors[a.id] = `Only ${a.packets} packets are allocated.`; complete = false; continue; }
    if (n < a.packets) complete = false;
    packets += n; grams += n * a.packet_grams;
  }
  return { ok: Object.keys(errors).length === 0, errors, packets, kg: Math.round(grams) / 1000, complete };
}

// ---------- receipt ----------
export interface ReceiptEntry { received: string; damaged: string; remarks: string }
export interface ReceiptLine { id: string; packets_dispatched: number; packet_grams: number }
export interface ReceiptCheck { ok: boolean; errors: Record<string, string>; missing: Record<string, number>; accepted: number; damaged: number; lost: number; acceptedKg: number }
/** received = packets accepted in good condition. Missing is what is left; it is always calculated, never typed. */
export function checkReceipt(lines: ReceiptLine[], entries: Record<string, ReceiptEntry | undefined>): ReceiptCheck {
  const errors: Record<string, string> = {}; const missing: Record<string, number> = {}; let accepted = 0; let damaged = 0; let lost = 0; let grams = 0;
  for (const l of lines) {
    const e = entries[l.id]; const okN = Number(e?.received === '' ? NaN : e?.received); const dam = Number(e?.damaged || 0);
    if (!e || !Number.isInteger(okN) || okN < 0) { errors[l.id] = 'Enter the packets received in good condition.'; continue; }
    if (!Number.isInteger(dam) || dam < 0) { errors[l.id] = 'Damaged packets must be a whole number.'; continue; }
    const gap = l.packets_dispatched - okN - dam;
    if (gap < 0) { errors[l.id] = `Only ${l.packets_dispatched} packets were sent.`; continue; }
    missing[l.id] = gap; accepted += okN; damaged += dam; lost += gap; grams += okN * l.packet_grams;
    if (gap + dam > 0 && e.remarks.trim().length < 3) errors[l.id] = 'Describe what was missing or damaged.';
  }
  return { ok: Object.keys(errors).length === 0 && lines.length > 0, errors, missing, accepted, damaged, lost, acceptedKg: Math.round(grams) / 1000 };
}

// ---------- dispatch ----------
export const DELIVERY_METHODS = [
  { value: 'COURIER', label: 'Courier' }, { value: 'TRANSPORT', label: 'Transporter' }, { value: 'OWN_VEHICLE', label: 'Own vehicle' }, { value: 'PICKUP', label: 'Shop collects' },
] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number]['value'];
export const methodLabel = (m: string | null | undefined): string => DELIVERY_METHODS.find((x) => x.value === m)?.label ?? '—';
export const isIsoDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export function dispatchProblem(v: { method: string; partner: string; dispatchDate: string; expected: string }): string | null {
  if (!DELIVERY_METHODS.some((m) => m.value === v.method)) return 'Choose how the order is delivered.';
  if (v.method !== 'PICKUP' && v.partner.trim().length < 2) return 'Enter the courier, transporter or vehicle.';
  if (!isIsoDate(v.dispatchDate)) return 'Dispatch date must look like 2026-12-31.';
  if (v.expected && !isIsoDate(v.expected)) return 'Expected delivery must look like 2026-12-31.';
  if (v.expected && v.expected < v.dispatchDate) return 'Expected delivery cannot be before the dispatch date.';
  return null;
}

// ---------- history ----------
export function describeEvent(e: StageEvent): string | null {
  const d = e.detail ?? {};
  switch (e.type) {
    case 'STAGE': return fulfilLabel(d.to);
    case 'QUOTATION_SENT': case 'QUOTATION_REVISED': return `Quotation ${d.quoteNo ?? ''}${d.version ? ` (v${d.version})` : ''} sent`;
    case 'BATCH_ALLOCATED': return `${d.packets} packets allocated from batch ${d.batchCode}`;
    case 'BATCH_RELEASED': return `${d.packets} packets of batch ${d.batchCode} released${d.reason ? `: ${d.reason}` : ''}`;
    case 'PRODUCTION_LINKED': return `Batch ${d.batchCode} planned for ${d.neededKg} kg`;
    case 'PRODUCTION_STARTED': return `Batch ${d.batchCode} started`;
    case 'PRODUCTION_COMPLETED': return `Batch ${d.batchCode} finished with ${d.finishedKg} kg`;
    case 'PRODUCTION_FAILED': return `Batch ${d.batchCode} did not pass`;
    case 'PARTIAL_FULFILMENT': return d.packets ? `${d.packets} packets will not be supplied: ${d.reason}` : 'Partial supply undone';
    case 'PACKED': return `${d.totalPackets} packets packed (${d.totalKg} kg)`;
    case 'DISPATCHED': return `Dispatch ${d.dispatchNo ?? ''}: ${d.packets} packets, ${d.kg} kg`;
    case 'DELIVERY_IN_TRANSIT': return 'Carrier update: in transit';
    case 'DELIVERY_DELIVERED': return 'Carrier update: delivered';
    case 'RECEIPT_CONFIRMED': return `Receipt confirmed: ${d.addedPackets} packets added to shop stock`;
    case 'DISCREPANCY_RESPONSE': return `Manufacturer replied: ${d.response}`;
    case 'DISCREPANCY_RESOLVED': return 'Shop owner closed a difference';
    default: return null;
  }
}

// ---------- request basket ----------
export interface BasketEntry { listingId: string; manufacturerId: string; manufacturerName: string; productName: string; packets: Array<{ grams: number; packets: number }>; madeToOrder: boolean }
/** One request goes to one manufacturer: adding a pickle of another manufacturer starts a new basket. The same listing replaces its earlier selection. */
export function putInBasket(list: BasketEntry[], e: BasketEntry): BasketEntry[] {
  const same = list.filter((x) => x.manufacturerId === e.manufacturerId);
  const packets = e.packets.filter((p) => p.packets > 0);
  if (!packets.length) return same.filter((x) => x.listingId !== e.listingId);
  const at = same.findIndex((x) => x.listingId === e.listingId); const next = { ...e, packets };
  return at < 0 ? [...same, next] : same.map((x, i) => (i === at ? next : x));
}
/** Largest quantity of one pickle in a request (same limit as the database). */
export const MAX_REQUEST_KG = 1000;

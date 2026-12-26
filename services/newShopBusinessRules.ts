// Manufacturer <-> Shop Owner business commerce · PURE rules (no network, no React): labels, status tones, quotation totals preview,
// which actions each role may take, dashboard counters and filters. The database is the authority; these helpers only decide what to SHOW.

export type ShopBizRole = 'manufacturer' | 'shop_owner';

export const QUOTATION_STATUSES = ['DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED', 'REVISED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'] as const;
export type ShopQuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'PAYMENT_NOT_CREATED', 'PAYMENT_REQUEST_CREATED', 'PAYMENT_INITIATED', 'PAYMENT_PENDING', 'PAYMENT_AUTHORIZED', 'PAYMENT_PAID_VERIFIED',
  'PAYMENT_FAILED', 'PAYMENT_CANCELLED', 'PAYMENT_EXPIRED', 'PAYMENT_REFUND_PENDING', 'PAYMENT_REFUNDED',
] as const;
export type ShopPaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type ShopBizTone = 'good' | 'warn' | 'bad' | 'info' | 'neutral';

/** One row of new_shopbiz_inbox() (snake_case, exactly as the database returns it). */
export interface ShopBizInboxRow {
  id: string;
  shop_request_id: string;
  request_no: string;
  manufacturer_user_id: string;
  shop_owner_id: string;
  manufacturer_name: string;
  manufacturer_verified: boolean;
  shop_name: string;
  shop_code: string;
  shop_number?: string | null;
  shop_owner_name?: string | null;
  shop_location?: string | null;
  last_message_preview?: string | null;
  last_message_at?: string | null;
  created_at: string;
  unread_count: number;
  viewer_role: ShopBizRole;
  order_status: string;
  commerce_mode: 'QUOTED' | 'DIRECT';
  total_amount?: number | null;
  courier_partner?: string | null;
  tracking_reference?: string | null;
  dispatched_at?: string | null;
  received_at?: string | null;
  has_discrepancy?: boolean | null;
  quotation_id?: string | null;
  quote_no?: string | null;
  quotation_version?: number | null;
  quotation_status: ShopQuotationStatus | 'NONE';
  quotation_amount?: number | null;
  payment_request_id?: string | null;
  payment_status: ShopPaymentStatus;
  payment_amount?: number | null;
  razorpay_order_id?: string | null;
  paid_at?: string | null;
}

// ---------------------------------------------------------------- labels and tones
const QUOTATION_LABEL: Record<string, string> = {
  NONE: 'No quotation yet', DRAFT: 'Draft', SENT: 'Quotation sent', VIEWED: 'Viewed', REVISION_REQUESTED: 'Revision requested', REVISED: 'Revised (replaced)',
  ACCEPTED: 'Accepted', REJECTED: 'Rejected', WITHDRAWN: 'Withdrawn', EXPIRED: 'Expired',
};
export const quotationLabel = (s: string | null | undefined): string => QUOTATION_LABEL[String(s ?? 'NONE')] ?? 'Unknown';
export function quotationTone(s: string | null | undefined): ShopBizTone {
  switch (s) {
    case 'ACCEPTED': return 'good';
    case 'SENT': case 'VIEWED': case 'DRAFT': return 'info';
    case 'REVISION_REQUESTED': return 'warn';
    case 'REJECTED': case 'WITHDRAWN': case 'EXPIRED': return 'bad';
    default: return 'neutral';
  }
}

const PAYMENT_LABEL: Record<string, string> = {
  PAYMENT_NOT_CREATED: 'Payment not created', PAYMENT_REQUEST_CREATED: 'Payment requested', PAYMENT_INITIATED: 'Payment started', PAYMENT_PENDING: 'Payment pending',
  PAYMENT_AUTHORIZED: 'Being confirmed', PAYMENT_PAID_VERIFIED: 'Paid and verified', PAYMENT_FAILED: 'Payment failed', PAYMENT_CANCELLED: 'Payment cancelled',
  PAYMENT_EXPIRED: 'Payment expired', PAYMENT_REFUND_PENDING: 'Refund pending', PAYMENT_REFUNDED: 'Refunded',
};
export const paymentLabel = (s: string | null | undefined): string => PAYMENT_LABEL[String(s ?? 'PAYMENT_NOT_CREATED')] ?? 'Unknown';
export function paymentTone(s: string | null | undefined): ShopBizTone {
  switch (s) {
    case 'PAYMENT_PAID_VERIFIED': case 'PAYMENT_REFUNDED': return 'good';
    case 'PAYMENT_REQUEST_CREATED': case 'PAYMENT_INITIATED': case 'PAYMENT_PENDING': case 'PAYMENT_AUTHORIZED': case 'PAYMENT_REFUND_PENDING': return 'warn';
    case 'PAYMENT_FAILED': case 'PAYMENT_CANCELLED': case 'PAYMENT_EXPIRED': return 'bad';
    default: return 'neutral';
  }
}

const ORDER_LABEL: Record<string, string> = {
  SUBMITTED: 'Request sent', ACCEPTED: 'Request accepted', REVISION_REQUESTED: 'Quantity revision', APPROVED: 'Approved', PREPARING: 'Being packed',
  DISPATCHED: 'Dispatched', DELIVERED: 'Delivered', FULFILLED: 'Received', REJECTED: 'Rejected', CANCELLED: 'Cancelled',
};
export const orderLabel = (s: string | null | undefined): string => ORDER_LABEL[String(s ?? '')] ?? 'Unknown';
export function orderTone(s: string | null | undefined): ShopBizTone {
  switch (s) {
    case 'FULFILLED': case 'DELIVERED': return 'good';
    case 'APPROVED': case 'PREPARING': case 'DISPATCHED': case 'ACCEPTED': return 'info';
    case 'SUBMITTED': case 'REVISION_REQUESTED': return 'warn';
    case 'REJECTED': case 'CANCELLED': return 'bad';
    default: return 'neutral';
  }
}

// ---------------------------------------------------------------- quotation totals preview (the server recomputes and wins)
export interface QuotePreviewLine { packets: number; packetGrams: number; pricePerKg: number }
export interface QuotePreview { lines: Array<{ kg: number; amount: number }>; totalKg: number; subtotal: number; discount: number; taxAmount: number; delivery: number; finalPayable: number; problems: string[] }

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const r3 = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;
const num = (v: unknown): number => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };

export function previewQuotation(lines: QuotePreviewLine[], deliveryCharge: number | string, discount: number | string, taxPercent: number | string): QuotePreview {
  const problems: string[] = [];
  const out = lines.map((l) => {
    const kg = r3((Math.max(0, Math.floor(num(l.packets))) * Math.max(0, num(l.packetGrams))) / 1000);
    return { kg, amount: r2(kg * Math.max(0, num(l.pricePerKg))) };
  });
  const subtotal = r2(out.reduce((s, l) => s + l.amount, 0));
  const totalKg = r3(out.reduce((s, l) => s + l.kg, 0));
  const del = r2(Math.max(0, num(deliveryCharge)));
  const disc = r2(Math.max(0, num(discount)));
  const pct = Math.max(0, num(taxPercent));
  if (disc > subtotal) problems.push('Discount cannot exceed the items subtotal.');
  if (pct > 28) problems.push('Tax percentage must be between 0 and 28.');
  if (!(subtotal > 0)) problems.push('Add at least one line with packets and a price.');
  const taxable = Math.max(0, subtotal - disc);
  const taxAmount = r2((taxable * Math.min(pct, 28)) / 100);
  const finalPayable = r2(taxable + taxAmount + del);
  if (finalPayable < 1 && subtotal > 0) problems.push('The final payable amount must be at least Rs. 1.');
  return { lines: out, totalKg, subtotal, discount: disc, taxAmount, delivery: del, finalPayable, problems };
}

/** Rupees -> paise exactly as the server does (never a float multiplication surprise). */
export const toPaise = (inr: number): number => Math.round(r2(inr) * 100);

// ---------------------------------------------------------------- what each role may do
export const isOpenQuotation = (s: string | null | undefined): boolean => ['DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED'].includes(String(s));

export interface QuoteActions { canAccept: boolean; canReject: boolean; canRequestRevision: boolean; canWithdraw: boolean; canRevise: boolean; terminal: boolean }
export function quotationActions(role: ShopBizRole, status: string, opts: { expired?: boolean } = {}): QuoteActions {
  const live = status === 'SENT' || status === 'VIEWED';
  const shopOpen = role === 'shop_owner' && live && !opts.expired;
  return {
    canAccept: shopOpen,
    canReject: shopOpen || (role === 'shop_owner' && status === 'REVISION_REQUESTED'),
    canRequestRevision: shopOpen,
    canWithdraw: role === 'manufacturer' && ['SENT', 'VIEWED', 'REVISION_REQUESTED', 'DRAFT'].includes(status),
    canRevise: role === 'manufacturer' && ['SENT', 'VIEWED', 'REVISION_REQUESTED', 'DRAFT', 'EXPIRED', 'REJECTED', 'WITHDRAWN'].includes(status),
    terminal: ['ACCEPTED', 'REVISED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'].includes(status),
  };
}

/** "Pay Now" only for the shop owner, on an accepted quotation, while the payment request is still payable. */
export function canPayNow(role: ShopBizRole, quotationStatus: string, paymentStatus: string, orderStatus: string): boolean {
  return role === 'shop_owner' && quotationStatus === 'ACCEPTED' && orderStatus === 'APPROVED'
    && ['PAYMENT_REQUEST_CREATED', 'PAYMENT_INITIATED', 'PAYMENT_PENDING', 'PAYMENT_FAILED', 'PAYMENT_CANCELLED'].includes(paymentStatus);
}

/** Packing / dispatch are unlocked only by a VERIFIED payment (the database enforces the same rule). */
export function fulfilmentUnlocked(paymentStatus: string): boolean { return paymentStatus === 'PAYMENT_PAID_VERIFIED'; }

export const canRefund = (role: ShopBizRole, paymentStatus: string): boolean => role === 'manufacturer' && paymentStatus === 'PAYMENT_REFUND_PENDING';

/** Next fulfilment step the manufacturer may take (only after verified payment). */
export function nextFulfilmentStep(orderStatus: string, paymentStatus: string): 'PREPARING' | 'DISPATCHED' | null {
  if (!fulfilmentUnlocked(paymentStatus)) return null;
  if (orderStatus === 'APPROVED') return 'PREPARING';
  if (orderStatus === 'PREPARING') return 'DISPATCHED';
  return null;
}

/** One plain-language stage for the whole workflow (payment and fulfilment stay separate statuses; this is only a summary line). */
export type ShopBizStage = 'AWAITING_QUOTATION' | 'QUOTATION_SENT' | 'REVISION' | 'AWAITING_PAYMENT' | 'AWAITING_PACKING' | 'PACKING' | 'IN_TRANSIT' | 'COMPLETED' | 'CLOSED' | 'LEGACY';
export function deriveStage(r: Pick<ShopBizInboxRow, 'order_status' | 'quotation_status' | 'payment_status' | 'commerce_mode'>): ShopBizStage {
  if (r.commerce_mode === 'DIRECT') return 'LEGACY';
  if (['REJECTED', 'CANCELLED'].includes(r.order_status)) return 'CLOSED';
  if (['FULFILLED', 'DELIVERED'].includes(r.order_status)) return 'COMPLETED';
  if (r.order_status === 'DISPATCHED') return 'IN_TRANSIT';
  if (r.order_status === 'PREPARING') return 'PACKING';
  if (r.order_status === 'APPROVED') return r.payment_status === 'PAYMENT_PAID_VERIFIED' ? 'AWAITING_PACKING' : 'AWAITING_PAYMENT';
  if (r.quotation_status === 'REVISION_REQUESTED') return 'REVISION';
  if (['SENT', 'VIEWED'].includes(r.quotation_status)) return 'QUOTATION_SENT';
  return 'AWAITING_QUOTATION';
}
const STAGE_LABEL: Record<ShopBizStage, string> = {
  AWAITING_QUOTATION: 'Awaiting quotation', QUOTATION_SENT: 'Quotation sent', REVISION: 'Revision requested', AWAITING_PAYMENT: 'Awaiting payment',
  AWAITING_PACKING: 'Paid · awaiting packing', PACKING: 'Being packed', IN_TRANSIT: 'In transit', COMPLETED: 'Completed', CLOSED: 'Closed', LEGACY: 'Direct request',
};
export const stageLabel = (s: ShopBizStage): string => STAGE_LABEL[s];

// ---------------------------------------------------------------- dashboards
export interface ManufacturerDashboard { quotationsSent: number; awaitingResponse: number; accepted: number; paymentPending: number; verifiedPayments: number; awaitingPacking: number; awaitingDispatch: number; completed: number }
export interface ShopOwnerDashboard { received: number; awaitingAcceptance: number; revisionRequests: number; accepted: number; paymentsPending: number; verifiedPayments: number; awaitingDispatch: number; inTransit: number; receivedOrders: number }

const quoted = (rows: ShopBizInboxRow[]) => rows.filter((r) => r.commerce_mode === 'QUOTED');
const isSent = (r: ShopBizInboxRow) => !['NONE', 'DRAFT'].includes(r.quotation_status);
const payPending = (r: ShopBizInboxRow) => r.quotation_status === 'ACCEPTED' && ['PAYMENT_REQUEST_CREATED', 'PAYMENT_INITIATED', 'PAYMENT_PENDING', 'PAYMENT_AUTHORIZED', 'PAYMENT_FAILED', 'PAYMENT_CANCELLED'].includes(r.payment_status) && r.order_status === 'APPROVED';
const paidVerified = (r: ShopBizInboxRow) => r.payment_status === 'PAYMENT_PAID_VERIFIED';

export function manufacturerDashboard(rows: ShopBizInboxRow[]): ManufacturerDashboard {
  const q = quoted(rows);
  return {
    quotationsSent: q.filter(isSent).length,
    awaitingResponse: q.filter((r) => ['SENT', 'VIEWED'].includes(r.quotation_status)).length,
    accepted: q.filter((r) => r.quotation_status === 'ACCEPTED').length,
    paymentPending: q.filter(payPending).length,
    verifiedPayments: q.filter(paidVerified).length,
    awaitingPacking: q.filter((r) => paidVerified(r) && r.order_status === 'APPROVED').length,
    awaitingDispatch: q.filter((r) => paidVerified(r) && r.order_status === 'PREPARING').length,
    completed: q.filter((r) => ['FULFILLED', 'DELIVERED'].includes(r.order_status)).length,
  };
}

export function shopOwnerDashboard(rows: ShopBizInboxRow[]): ShopOwnerDashboard {
  const q = quoted(rows);
  return {
    received: q.filter(isSent).length,
    awaitingAcceptance: q.filter((r) => ['SENT', 'VIEWED'].includes(r.quotation_status)).length,
    revisionRequests: q.filter((r) => r.quotation_status === 'REVISION_REQUESTED').length,
    accepted: q.filter((r) => r.quotation_status === 'ACCEPTED').length,
    paymentsPending: q.filter(payPending).length,
    verifiedPayments: q.filter(paidVerified).length,
    awaitingDispatch: q.filter((r) => paidVerified(r) && ['APPROVED', 'PREPARING'].includes(r.order_status)).length,
    inTransit: q.filter((r) => r.order_status === 'DISPATCHED').length,
    receivedOrders: q.filter((r) => ['FULFILLED', 'DELIVERED'].includes(r.order_status)).length,
  };
}

export const MANUFACTURER_FILTERS = [
  { value: 'all', label: 'All' }, { value: 'pending_quotation', label: 'Pending quotations' }, { value: 'accepted', label: 'Accepted' },
  { value: 'pending_payment', label: 'Pending payments' }, { value: 'paid', label: 'Paid' }, { value: 'packing', label: 'Packing' },
  { value: 'dispatched', label: 'Dispatched' }, { value: 'delivered', label: 'Delivered' }, { value: 'cancelled', label: 'Cancelled' },
] as const;
export type ShopBizFilter = (typeof MANUFACTURER_FILTERS)[number]['value'];

export const SHOP_OWNER_FILTERS = [
  { value: 'all', label: 'All' }, { value: 'pending_quotation', label: 'Awaiting me' }, { value: 'accepted', label: 'Accepted' },
  { value: 'pending_payment', label: 'To pay' }, { value: 'paid', label: 'Paid' }, { value: 'packing', label: 'Packing' },
  { value: 'dispatched', label: 'In transit' }, { value: 'delivered', label: 'Received' }, { value: 'cancelled', label: 'Cancelled' },
] as const;

export function matchesFilter(r: ShopBizInboxRow, filter: ShopBizFilter, role: ShopBizRole): boolean {
  switch (filter) {
    case 'all': return true;
    case 'pending_quotation':
      return role === 'manufacturer' ? ['SUBMITTED', 'ACCEPTED', 'REVISION_REQUESTED'].includes(r.order_status) && (r.quotation_status === 'NONE' || ['DRAFT', 'REVISION_REQUESTED', 'EXPIRED', 'REJECTED', 'WITHDRAWN'].includes(r.quotation_status))
        : ['SENT', 'VIEWED'].includes(r.quotation_status);
    case 'accepted': return r.quotation_status === 'ACCEPTED';
    case 'pending_payment': return payPending(r);
    case 'paid': return paidVerified(r);
    case 'packing': return r.order_status === 'PREPARING' || (paidVerified(r) && r.order_status === 'APPROVED');
    case 'dispatched': return r.order_status === 'DISPATCHED';
    case 'delivered': return ['FULFILLED', 'DELIVERED'].includes(r.order_status);
    case 'cancelled': return ['REJECTED', 'CANCELLED'].includes(r.order_status);
    default: return true;
  }
}

export function searchRows(rows: ShopBizInboxRow[], query: string): ShopBizInboxRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) => [r.shop_name, r.shop_code, r.shop_owner_name, r.manufacturer_name, r.request_no, r.quote_no, r.shop_location, r.last_message_preview]
    .some((v) => String(v ?? '').toLowerCase().includes(q)));
}

export const totalUnread = (rows: ShopBizInboxRow[]): number => rows.reduce((s, r) => s + Math.max(0, Number(r.unread_count) || 0), 0);

export function formatRelativeTime(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const sec = Math.max(0, Math.floor((now - ts) / 1000));
  if (sec < 60) return 'Just now';
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h`;
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** Where a notification / list row should open for each role. */
export const conversationRoute = (role: ShopBizRole, id: string): string =>
  role === 'manufacturer' ? `/manufacturer/newShopChatConversation?id=${encodeURIComponent(id)}` : `/shop-owner/newShopBusinessChat?id=${encodeURIComponent(id)}`;

/** Delivery tick state for the sender's own messages. */
export function tickState(status: string | null | undefined): 'sent' | 'delivered' | 'read' { return status === 'read' ? 'read' : status === 'delivered' ? 'delivered' : 'sent'; }

/** Quotation card summary like "Avakaya 10 kg · 3 pack sizes". */
export function describeQuotationItems(items: Array<{ product_name: string; packet_grams: number; packets: number; quantity_kg: number }>): string {
  if (!items.length) return '';
  const kg = r3(items.reduce((s, i) => s + num(i.quantity_kg), 0));
  const names = Array.from(new Set(items.map((i) => i.product_name)));
  return `${names.join(', ')} · ${kg} kg · ${items.length} pack ${items.length === 1 ? 'size' : 'sizes'}`;
}

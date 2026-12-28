import { supabase } from '@/lib/supabase';
import { invokeSupabaseEdgeFunction } from './newSupabaseEdgeClient';
import type { ReplacementStatus, ReturnResolution } from './newReturnRules';

export interface ManufacturerReturn {
  id: string;
  orderId: string;
  orderNumber: string;
  fulfillmentId: string | null;
  productName: string;
  reason: string;
  notes: string;
  status: string;
  createdAt: string;
  image?: string;
  reviewNote: string | null;
  refundAmount: number | null;
  refundId: string | null;
  resolution: ReturnResolution | null;
  replacementStatus: ReplacementStatus | null;
  courier: string | null;
  tracking: string | null;
  /** false until the replacement database update is installed. */
  replacementAvailable: boolean;
}

export function mapReturnExtras(row: any) {
  return {
    reviewNote: row.review_note ?? null,
    refundId: row.refund_id ?? null,
    resolution: (row.resolution ?? null) as ReturnResolution | null,
    replacementStatus: (row.replacement_status ?? null) as ReplacementStatus | null,
    courier: row.replacement_courier ?? null,
    tracking: row.replacement_tracking ?? null,
  };
}

function client() {
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
}

/** Returns for the signed-in manufacturer (row level security also limits this; admins see every manufacturer's). */
export async function fetchManufacturerReturns(fulfillmentId?: string): Promise<ManufacturerReturn[]> {
  const db = client();
  let query = db.from('customer_returns').select('*').order('created_at', { ascending: false }).limit(300);
  if (fulfillmentId) query = query.eq('fulfillment_id', fulfillmentId);
  const { data: auth } = await db.auth.getUser();
  const { data: isAdmin } = await db.rpc('is_admin');
  if (!isAdmin) query = query.eq('manufacturer_id', auth.user?.id ?? '');
  const { data, error } = await query;
  if (error) throw new Error(error.message || 'Unable to load return requests.');
  const rows = data ?? [];
  if (!rows.length) return [];
  // Customer photos are private: the returns Edge Function signs them for the fulfilling manufacturer.
  const signed = await invokeSupabaseEdgeFunction<{ returns?: { id: string; image?: string }[] }>('new-customer-returns', { action: 'manufacturer_list' });
  const images = new Map((signed.ok ? signed.data?.returns ?? [] : []).map((r) => [r.id, r.image]));
  // Manufacturers cannot read customer_orders; their own fulfilment row carries the order number.
  const { data: fulfilments } = await db.from('new_manufacturer_order_fulfillments').select('order_id, order_number').in('order_id', rows.map((r: any) => r.order_id));
  const numbers = new Map((fulfilments ?? []).map((f: any) => [f.order_id, f.order_number]));
  return rows.map((r: any) => ({
    id: r.id,
    orderId: r.order_id,
    orderNumber: numbers.get(r.order_id) ?? r.order_id,
    fulfillmentId: r.fulfillment_id ?? null,
    productName: r.product_name,
    reason: r.reason,
    notes: r.notes ?? '',
    status: r.status,
    createdAt: r.created_at,
    image: images.get(r.id) ?? undefined,
    refundAmount: r.refund_amount ?? null,
    replacementAvailable: 'replacement_status' in r,
    ...mapReturnExtras(r),
  }));
}

/** Approve with refund, or reject. Goes through the Edge Function so a prepaid refund is requested from the provider. */
export async function reviewReturn(returnId: string, decision: 'APPROVED' | 'REJECTED', note: string): Promise<void> {
  const res = await invokeSupabaseEdgeFunction<{ ok: boolean; error?: string }>('new-customer-returns', { action: 'review', returnId, decision, note });
  if (!res.ok) throw new Error(res.error || 'Unable to save the decision.');
}

export async function approveReplacement(returnId: string, note: string): Promise<void> {
  const { error } = await client().rpc('new_approve_return_replacement', { p_return_id: returnId, p_note: note });
  if (error) throw new Error(error.message);
}

export async function updateReplacement(returnId: string, status: 'DISPATCHED' | 'DELIVERED', courier: string, tracking: string): Promise<void> {
  const { error } = await client().rpc('new_update_return_replacement', { p_return_id: returnId, p_status: status, p_courier: courier, p_tracking: tracking });
  if (error) throw new Error(error.message);
}

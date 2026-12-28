import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import type { ReturnRequest } from '@/types';
import {
  getActiveSupabaseAccessToken,
  invokeSupabaseEdgeFunction,
  isEdgeFunctionUnavailable,
} from './newSupabaseEdgeClient';
import { mapReturnExtras } from './newReturnWorkflowService';

export interface SubmitCustomerReturnPayload {
  orderId: string;
  orderNumber?: string;
  productId?: string;
  productName: string;
  reason: string;
  notes: string;
  image?: string | null;
}

export interface SubmitCustomerReturnResult {
  ok: boolean;
  returnRequest?: ReturnRequest;
  error?: string;
  duplicate?: boolean;
}

function mapCustomerReturnRow(row: any): ReturnRequest {
  return {
    id: String(row.id),
    orderId: String(row.order_id ?? ''),
    productName: String(row.product_name ?? 'Pickle Order Item'),
    reason: String(row.reason ?? ''),
    notes: String(row.notes ?? ''),
    status: String(row.status ?? 'PENDING') as ReturnRequest['status'],
    createdAt: String(row.created_at ?? new Date().toISOString()),
    image: row.image ? String(row.image) : undefined,
    ...mapReturnExtras(row),
  };
}

/**
 * Fetches the authenticated customer's persisted return & refund tickets via Supabase Edge Function,
 * with strict RLS-protected direct Supabase PostgreSQL fallback if the Edge Function is not yet deployed.
 */
export async function fetchCustomerReturnsApi(): Promise<ReturnRequest[]> {
  const token = await getActiveSupabaseAccessToken();
  if (!token) return [];

  const res = await invokeSupabaseEdgeFunction<{ ok: boolean; returns?: ReturnRequest[] }>(
    'new-customer-returns',
    { action: 'list' }
  );
  if (res.ok && Array.isArray(res.data?.returns)) {
    // Replacement progress is read straight from the customer's own rows (row level security).
    const { data: rows } = supabase ? await supabase.from('customer_returns').select('*') : { data: null };
    const extras = new Map((rows ?? []).map((row: any) => [row.id, mapReturnExtras(row)]));
    return res.data.returns.map((r) => ({ ...r, ...extras.get(r.id) }));
  }

  if (isEdgeFunctionUnavailable(res) && supabase && isSupabaseConfigured()) {
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id;
    if (!userId) return [];

    const { data, error } = await supabase
      .from('customer_returns')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(error.message || 'Unable to load return requests.');
    }
    return (data ?? []).map(mapCustomerReturnRow);
  }

  throw new Error(res.error || 'Unable to load return requests.');
}

/**
 * Submits a validated Return & Refund ticket linked to an order owned by the authenticated customer.
 * Enforces order ownership, delivered eligibility, and duplicate prevention via Supabase Edge Function
 * with strict RLS-protected direct Supabase fallback when the Edge Function is undeployed.
 */
export async function submitCustomerReturnApi(
  payload: SubmitCustomerReturnPayload
): Promise<SubmitCustomerReturnResult> {
  const token = await getActiveSupabaseAccessToken();
  if (!token) {
    return { ok: false, error: 'Please sign in to submit a return or refund ticket.' };
  }

  const orderId = String(payload.orderId ?? '').trim();
  const productName = String(payload.productName ?? '').trim();
  const reason = String(payload.reason ?? '').trim();
  const notes = String(payload.notes ?? '').trim();

  if (!orderId || !productName || !reason) {
    return { ok: false, error: 'Order, product, and return reason are required.' };
  }

  const res = await invokeSupabaseEdgeFunction<{
    ok: boolean;
    returnRequest?: ReturnRequest;
    duplicate?: boolean;
    error?: string;
  }>('new-customer-returns', {
    action: 'create',
    ...payload,
  });

  if (res.ok && res.data?.returnRequest) {
    return {
      ok: true,
      returnRequest: res.data.returnRequest,
    };
  }

  if (isEdgeFunctionUnavailable(res) && supabase && isSupabaseConfigured()) {
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id;
    if (!userId) {
      return { ok: false, error: 'Please sign in to submit a return or refund ticket.' };
    }

    // The same database function the Edge Function uses: it checks ownership, delivery, the return window and duplicates.
    const { data, error } = await supabase.rpc('new_create_return', {
      p_payload: { orderId, productId: payload.productId ?? null, productName, reason, notes },
    });
    const created = (data as { returnRequest?: ReturnRequest } | null)?.returnRequest;
    if (error || !created) {
      return { ok: false, duplicate: error?.code === '23505', error: error?.message || 'Unable to save return request.' };
    }
    return { ok: true, returnRequest: created };
  }

  return {
    ok: false,
    error: res.error || 'Unable to submit return request.',
    duplicate: res.status === 409 || Boolean(res.data?.duplicate),
  };
}

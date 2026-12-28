/** Read-only queries and pure summaries for the manufacturer Home, History and Reports screens. Row level security applies. */
import { supabase } from '@/lib/supabase';
import type { HistorySources } from './newManufacturerHistory';
import { summariseOrders, type OrderRow } from './newMfgReportRules';

async function session() {
  if (!supabase) throw new Error('Supabase is not configured');
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user?.id;
  if (!uid) throw new Error('Please sign in.');
  return { db: supabase, uid };
}

const ORDER_COLUMNS = 'id, order_id, order_number, fulfillment_status, item_count, total, rejection_reason, confirmed_at, rejected_at, delivered_at, cancelled_at, created_at';

/** Every order the manufacturer ever accepted, whatever stage it has reached since. */
export async function countAcceptedOrders(): Promise<number> {
  const { db, uid } = await session();
  const { count, error } = await db.from('new_manufacturer_order_fulfillments').select('id', { count: 'exact', head: true })
    .eq('manufacturer_id', uid).not('confirmed_at', 'is', null);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function fetchManufacturerOrderRows(): Promise<OrderRow[]> {
  const { db, uid } = await session();
  const all: OrderRow[] = [];
  // Paged: the API returns at most 1000 rows at a time.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('new_manufacturer_order_fulfillments').select(ORDER_COLUMNS)
      .eq('manufacturer_id', uid).order('created_at', { ascending: false }).range(from, from + 999);
    if (error) throw new Error(error.message);
    all.push(...((data ?? []) as OrderRow[]));
    if ((data?.length ?? 0) < 1000) return all;
  }
}

export async function fetchHistorySources(): Promise<{ sources: HistorySources; warning: string | null }> {
  const { db, uid } = await session();
  const newest = (table: string, columns = '*', by = 'created_at') => db.from(table).select(columns).order(by, { ascending: false }).limit(500);
  const queries = {
    customerOrders: db.from('new_manufacturer_order_fulfillments').select(ORDER_COLUMNS).eq('manufacturer_id', uid).order('created_at', { ascending: false }).limit(500),
    shopOrders: db.from('new_shop_requests').select('id, request_no, shop_name, status, total_amount, decision_reason, accepted_at, delivered_at, created_at').eq('manufacturer_user_id', uid).order('created_at', { ascending: false }).limit(500),
    requirements: newest('new_manufacturer_requirements'),
    purchaseOrders: newest('new_purchase_orders'),
    rawLedger: newest('new_raw_material_ledger'),
    batches: newest('new_production_batches'),
    preservation: newest('new_batch_preservation', '*, new_production_batches(batch_code, product_name)'),
    qc: newest('new_quality_inspections', '*, new_production_batches(batch_code, product_name)'),
    finishedStock: newest('new_finished_batch_stock'),
    paymentRequests: newest('new_supplier_payment_requests'),
    payments: newest('new_supplier_payment_history'),
    receipts: newest('new_material_receipts', '*', 'received_at'),
    recipes: newest('new_recipes'),
    packing: newest('new_batch_packing_history', '*, new_production_batches(batch_code, product_name)'),
    publications: newest('new_batch_publications', '*, new_production_batches(batch_code, product_name)', 'published_at'),
  };
  const keys = Object.keys(queries) as (keyof typeof queries)[];
  const results = await Promise.all(keys.map((k) => queries[k]));
  const sources: HistorySources = {};
  keys.forEach((k, i) => { sources[k] = (results[i].data ?? []) as any[]; });
  const failed = results.find((r) => r.error);
  return { sources, warning: failed?.error ? `Some history could not be loaded: ${failed.error.message}` : null };
}

export { summariseOrders };

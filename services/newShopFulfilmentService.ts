// Manufacturer <-> Shop Owner order fulfilment · client service. Every write is a SECURITY DEFINER RPC that checks auth.uid(); the tables are read-only for clients.
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { BUSINESS_CHAT_BUCKET, buildChatAttachmentStoragePath, sanitizeStorageFileName, validateChatAttachmentUpload } from '@/services/newBusinessChatRules';
import { friendlyError, newShopBusinessService } from '@/services/newShopBusinessService';
import type { PickedChatFile } from '@/services/newChatFilePicker';
import type { AllocLine, DeliveryMethod, ItemLine, StageEvent } from '@/services/newShopFulfilmentRules';

export interface FulfilOrderItem { id: string; product_id: string; product_name: string; packet_grams: number; requested: number; approved: number; short: number; item_status: string; held: number; allocated: number; packed: number }
export interface FulfilOrder {
  id: string; request_no: string; status: string; stage: string; shop_name: string; shop_number: string; shop_code: string | null; manufacturer_name: string | null; created_at: string; updated_at: string;
  has_discrepancy: boolean; conversation_id: string | null; quote_no: string | null; quotation_status: string | null; final_payable: number; expected_preparation_date: string | null; expected_dispatch_date: string | null;
  expected_delivery_date: string | null; payment_status: string; paid_at: string | null; dispatch_no: string | null; delivery_status: string | null; partner_name: string | null; tracking_number: string | null;
  dispatch_date: string | null; open_discrepancies: number; items: FulfilOrderItem[];
}
export interface FulfilItem extends ItemLine { product_id: string; product_name: string; batch_code: string; packets_requested: number; packets_dispatched: number | null; packets_received: number | null; price_per_kg: number; line_amount: number; short_reason: string | null; made_to_order: boolean }
export interface FulfilAllocation extends AllocLine { product_id: string; source: 'LISTING' | 'BATCH'; batch_id: string; batch_code: string; expiry_date: string; kg: number; recalled: boolean }
export interface FulfilBatch { id: string; product_id: string; product_name: string; needed_kg: number; batch_id: string | null; batch_code: string; status: string; batch_status: string | null; planned_kg: number | null; finished_kg: number | null; free_kg?: number | null }
export interface FulfilDispatch {
  id: string; dispatch_no: string; status: string; delivery_method: string; partner_name: string | null; tracking_number: string | null; dispatch_date: string; expected_delivery_date: string | null; notes: string | null; proof_path: string | null;
  proof_name: string | null; total_packets: number; total_kg: number; shortfall_packets: number; shortfall_amount: number; in_transit_at: string | null; delivered_at: string | null; received_at: string | null; receipt_note: string | null; created_at: string;
}
export interface FulfilDispatchLine { id: string; request_item_id: string; product_name: string; batch_code: string; expiry_date: string; packet_grams: number; packets_dispatched: number; packets_received: number | null; packets_damaged: number | null; packets_missing: number | null; remarks: string | null }
export interface FulfilPhoto { path: string; name: string }
export interface FulfilDiscrepancy { id: string; kind: 'MISSING' | 'DAMAGED'; packets: number; kg: number; amount: number; product_name: string; batch_code: string; packet_grams: number; remarks: string; images: FulfilPhoto[]; status: string; response: string | null; created_at: string }
export interface FulfilDetail {
  viewer_role: 'manufacturer' | 'shop_owner'; order: Record<string, any>; conversation_id: string | null; items: FulfilItem[]; quotation: Record<string, any> | null;
  payment: { id: string; status: string; amount_inr: number; paid_at: string | null; razorpay_payment_id: string | null; failure_reason: string | null } | null;
  allocations: FulfilAllocation[]; batches: FulfilBatch[]; dispatch: FulfilDispatch | null; dispatch_lines: FulfilDispatchLine[]; discrepancies: FulfilDiscrepancy[]; events: Array<StageEvent & { id: number; role: string | null }>;
}
export interface FulfilSource { source: 'LISTING' | 'JARS' | 'BATCH'; source_id: string; batch_id: string; batch_code: string; expiry_date: string | null; manufactured_on: string | null; available_kg: number; jar_grams: number | null; jars: number | null; label: string }
export interface OpenBatch { id: string; batch_code: string; status: string; planned_output_kg: number | null }

function client() {
  if (!supabase || !isSupabaseConfigured()) throw new Error('The app is not connected to the server. Check your internet connection.');
  return supabase;
}
async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client().rpc(fn, args);
  if (error) throw new Error(friendlyError(error.message, error.code));
  return data as T;
}
type StageResult = { ok: boolean; stage: string; duplicate?: boolean };

export const newShopFulfilmentService = {
  orders: async (role: 'manufacturer' | 'shop_owner'): Promise<FulfilOrder[]> => (await rpc<FulfilOrder[] | null>('new_fulfil_orders', { p_role: role }) ?? []).map((o) => ({ ...o, items: o.items ?? [] })),
  detail: (id: string): Promise<FulfilDetail> => rpc('new_fulfil_order_detail', { p_request_id: id }),

  // manufacturer: allocation and production
  sources: (id: string, productId: string): Promise<FulfilSource[]> => rpc('new_mfg_fulfil_sources', { p_request_id: id, p_product_id: productId }),
  /** The manufacturer's own unfinished batches of this pickle (row level security limits the rows). */
  async openBatches(productId: string): Promise<OpenBatch[]> {
    const { data, error } = await client().from('new_production_batches').select('id,batch_code,status,planned_output_kg').eq('product_id', productId).in('status', ['IN_PRODUCTION', 'MATURING', 'QC_PENDING', 'NEEDS_REVIEW']).order('created_at', { ascending: false }).limit(20);
    if (error) throw new Error(friendlyError(error.message, error.code));
    return (data ?? []) as OpenBatch[];
  },
  allocate: (id: string, itemId: string, s: Pick<FulfilSource, 'source' | 'source_id'>, packets: number, shelfLifeDays?: number | null): Promise<StageResult> =>
    rpc('new_mfg_fulfil_allocate', { p_request_id: id, p_item_id: itemId, p_source: s.source, p_source_id: s.source_id, p_packets: packets, p_shelf_life_days: shelfLifeDays ?? null }),
  useReserved: (id: string, allocationId?: string): Promise<StageResult> => rpc('new_mfg_fulfil_use_reserved', { p_request_id: id, p_allocation_id: allocationId ?? null }),
  release: (allocationId: string, reason?: string): Promise<StageResult> => rpc('new_mfg_fulfil_release', { p_allocation_id: allocationId, p_packets: null, p_reason: reason || null }),
  startProduction: (id: string, productId: string, batchId?: string): Promise<{ batchCode: string; neededKg: number; status: string }> => rpc('new_mfg_fulfil_start_production', { p_request_id: id, p_product_id: productId, p_batch_id: batchId ?? null }),
  setShort: (id: string, itemId: string, packets: number, reason?: string): Promise<StageResult> => rpc('new_mfg_fulfil_set_short', { p_request_id: id, p_item_id: itemId, p_packets: packets, p_reason: reason || null }),

  // manufacturer: packaging, dispatch, delivery
  pack: (id: string, lines: Array<{ allocationId: string; packets: number }>): Promise<StageResult & { totalPackets: number; totalKg: number }> => rpc('new_mfg_fulfil_pack', { p_request_id: id, p_lines: lines }),
  ready: (id: string, ready: boolean): Promise<StageResult> => rpc('new_mfg_fulfil_ready', { p_request_id: id, p_ready: ready }),
  dispatch: (id: string, v: { method: DeliveryMethod; partner: string; tracking: string; dispatchDate: string; expected: string; notes: string; proof?: FulfilPhoto | null }): Promise<{ dispatchNo: string }> =>
    rpc('new_mfg_fulfil_dispatch', { p_request_id: id, p: { method: v.method, partner: v.partner, tracking: v.tracking, dispatchDate: v.dispatchDate, expectedDeliveryDate: v.expected || null, notes: v.notes, proofPath: v.proof?.path ?? null, proofName: v.proof?.name ?? null } }),
  deliveryUpdate: (id: string, to: 'IN_TRANSIT' | 'DELIVERED', tracking?: string): Promise<StageResult> => rpc('new_mfg_fulfil_delivery_update', { p_request_id: id, p_to: to, p_tracking: tracking || null, p_expected: null }),
  respond: (discrepancyId: string, response: string) => rpc('new_mfg_fulfil_respond', { p_discrepancy_id: discrepancyId, p_response: response }),

  // shop owner: receipt
  receive: (id: string, lines: Array<{ lineId: string; received: number; damaged: number; remarks: string; images: FulfilPhoto[] }>, note?: string): Promise<{ duplicate: boolean; stage: string; discrepancy: boolean; addedPackets?: number; addedKg?: number }> =>
    rpc('new_shop_fulfil_receive', { p_request_id: id, p_lines: lines, p_note: note || null }),
  resolve: (discrepancyId: string): Promise<{ completed: boolean }> => rpc('new_shop_fulfil_resolve', { p_discrepancy_id: discrepancyId }),

  /** Stores a photo or PDF in the private folder of the order's conversation (only its two members can read it). */
  async uploadFile(conversationId: string, file: PickedChatFile): Promise<FulfilPhoto> {
    const v = validateChatAttachmentUpload({ bytes: file.bytes, fileName: file.fileName, mimeType: file.mimeType, expectedKind: file.kind });
    if (!v.ok || !v.kind || !v.normalizedExt || !v.normalizedMime) throw new Error(v.error || 'Unsupported file.');
    const path = buildChatAttachmentStoragePath({ conversationId, kind: v.kind, uniqueId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ext: v.normalizedExt });
    const { error } = await client().storage.from(BUSINESS_CHAT_BUCKET).upload(path, file.bytes, { contentType: v.normalizedMime, upsert: false });
    if (error) throw new Error(error.message || 'The file could not be uploaded.');
    return { path, name: sanitizeStorageFileName(file.fileName, v.normalizedExt) };
  },
  signedUrl: (path: string) => newShopBusinessService.signedUrl(path),
};

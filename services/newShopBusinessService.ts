// Manufacturer <-> Shop Owner business commerce · client service.
// Reads go through SELECT-only RLS or the read RPCs; EVERY write goes through a SECURITY DEFINER RPC that uses auth.uid().
// Payments: new-shop-payments Edge Function (server creates the Razorpay order, verifies the signature and the captured payment).
// Nothing here marks a payment paid: the browser's Razorpay callback is only forwarded to the server for verification.
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { invokeRazorpayEdgeFunction } from '@/services/newPaymentApiClient';
import { openRazorpayMobileCheckout } from '@/services/newRazorpayMobileSdk';
import { BUSINESS_CHAT_BUCKET, buildChatAttachmentStoragePath, sanitizeStorageFileName, validateChatAttachmentUpload } from '@/services/newBusinessChatRules';
import type { PickedChatFile } from '@/services/newChatFilePicker';
import type { ShopBizInboxRow, ShopBizRole } from '@/services/newShopBusinessRules';

export interface ShopBizMessage {
  id: string; conversation_id: string; sender_id: string; sender_role: 'manufacturer' | 'shop_owner' | 'system';
  message_type: 'text' | 'image' | 'pdf' | 'quotation' | 'payment_request' | 'system'; content: string;
  attachment_path: string | null; attachment_name: string | null; attachment_mime_type: string | null; attachment_size: number | null;
  quotation_id: string | null; payment_request_id: string | null; metadata: Record<string, any>;
  delivery_status: 'sent' | 'delivered' | 'read'; read_at: string | null; created_at: string;
  /** client only: optimistic / failed sends */
  localState?: 'sending' | 'failed';
}

export interface ShopBizQuotationItem {
  id: string; quotation_id: string; request_item_id: string; product_id: string; product_name: string; batch_code: string; batch_id: string | null;
  packet_grams: number; packets: number; unit_price_per_kg: number; quantity_kg: number; line_subtotal: number;
}
export interface ShopBizQuotation {
  id: string; quote_no: string; version_no: number; shop_request_id: string; conversation_id: string; status: string;
  subtotal: number; discount_amount: number; tax_percent: number; tax_amount: number; delivery_charge: number; final_payable: number; total_kg: number;
  expected_preparation_date?: string | null; allow_production?: boolean; expected_dispatch_date: string | null; expected_delivery_date: string | null; validity_days: number; valid_until: string | null; terms: string | null; notes: string | null;
  revision_note: string | null; reject_reason: string | null; withdraw_reason: string | null; supersedes_id: string | null;
  sent_at: string | null; viewed_at: string | null; accepted_at: string | null; created_at: string; items: ShopBizQuotationItem[];
}
export interface ShopBizPaymentRequest {
  id: string; quotation_id: string; quote_no: string; shop_request_id: string; request_no: string; conversation_id: string; shop_name: string; manufacturer_name: string;
  product_summary: string; total_kg: number; amount_inr: number; amount_paise: number; status: string; razorpay_mode: string; razorpay_order_id: string | null;
  razorpay_payment_id: string | null; signature_verified: boolean; payment_method: string | null; failure_reason: string | null; expires_at: string | null;
  paid_at: string | null; refund_razorpay_id: string | null; refunded_at: string | null; created_at: string; updated_at: string;
}
export interface ShopBizPaymentHistory { id: number; payment_request_id: string; payment_status: string; event_source: string; failure_reason: string | null; created_at: string; razorpay_payment_id: string | null; amount_inr: number }
export interface ShopBizRequestItem {
  id: string; product_name: string; batch_code: string; batch_id: string | null; packet_grams: number; packets_requested: number; packets_approved: number;
  packets_dispatched: number | null; packets_received: number | null; price_per_kg: number; line_amount: number; item_status: string; receipt_note: string | null; listing_id: string; product_id: string; made_to_order?: boolean;
}
export interface ShopBizEvent { id: number | null; event_type: string; actor_role: string | null; detail: Record<string, any> | null; created_at: string }
export interface ShopBizDetail {
  viewer_role: ShopBizRole;
  conversation: ShopBizInboxRow & Record<string, any>;
  request: Record<string, any>;
  items: ShopBizRequestItem[];
  quotations: ShopBizQuotation[];
  payment_requests: ShopBizPaymentRequest[];
  payment_history: ShopBizPaymentHistory[];
  events: ShopBizEvent[];
  shop: { shop_code: string; shop_number: string | null; city: string | null; state: string | null; address: string | null; phone: string | null; gst_number: string | null };
}

export interface QuoteLineInput { requestItemId: string; packets: number; pricePerKg: number }
export interface QuoteSaveInput {
  requestId: string; lines: QuoteLineInput[]; deliveryCharge: number; discount: number; taxPercent: number;
  expectedPreparation?: string | null; allowProduction?: boolean; expectedDispatch?: string | null; expectedDelivery?: string | null; validityDays: number; terms?: string; notes?: string; send: boolean;
}

function client() {
  if (!supabase || !isSupabaseConfigured()) throw new Error('The app is not connected to the server. Check your internet connection.');
  return supabase;
}
async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client().rpc(fn, args);
  if (error) throw new Error(friendlyError(error.message, error.code));
  return data as T;
}
/** Database errors are already written for people; only unexpected codes get a generic sentence. */
export function friendlyError(message?: string | null, code?: string | null): string {
  const m = String(message ?? '').trim();
  if (!m) return 'Something went wrong. Please try again.';
  if (code === 'PGRST202' || /could not find the function/i.test(m)) return 'Nothing was saved: the server has not been updated for this version of the app yet. Your entries are kept. Try again after the database update.';
  if (/failed to fetch|network request failed|networkerror/i.test(m)) return 'No internet connection. Please try again.';
  if (/JWT|not authenticated/i.test(m)) return 'Your session has expired. Please sign in again.';
  return m;
}

const MSG_PAGE = 100;

class NewShopBusinessService {
  // ---------------------------------------------------------------- lists and conversation
  async inbox(): Promise<ShopBizInboxRow[]> { return (await rpc<ShopBizInboxRow[]>('new_shopbiz_inbox')) ?? []; }
  async ensureConversation(requestId: string): Promise<string> { return rpc<string>('new_shopbiz_ensure_conversation', { p_request_id: requestId }); }
  async detail(conversationId: string): Promise<ShopBizDetail> { return rpc<ShopBizDetail>('new_shopbiz_conversation_detail', { p_conversation_id: conversationId }); }
  async markRead(conversationId: string): Promise<void> { await rpc('new_shopbiz_mark_read', { p_conversation_id: conversationId }); }

  async messages(conversationId: string): Promise<ShopBizMessage[]> {
    const { data, error } = await client().from('new_shopbiz_messages').select('*').eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(MSG_PAGE);
    if (error) throw new Error(friendlyError(error.message, error.code));
    return ((data ?? []) as ShopBizMessage[]).reverse();
  }

  async sendText(conversationId: string, text: string): Promise<void> {
    const t = text.trim();
    if (!t) throw new Error('Type a message first.');
    await rpc('new_shopbiz_send_message', { p_conversation_id: conversationId, p_text: t, p_type: 'text', p_attachment: null });
  }

  /** Uploads to business-chat-attachments/<conversationId>/images|documents/<file> (participant-only storage policy), then posts the message. */
  async sendAttachment(conversationId: string, file: PickedChatFile, caption?: string): Promise<void> {
    const v = validateChatAttachmentUpload({ bytes: file.bytes, fileName: file.fileName, mimeType: file.mimeType, expectedKind: file.kind });
    if (!v.ok || !v.kind || !v.normalizedExt || !v.normalizedMime) throw new Error(v.error || 'Unsupported file.');
    const safeName = sanitizeStorageFileName(file.fileName, v.normalizedExt);
    const path = buildChatAttachmentStoragePath({ conversationId, kind: v.kind, uniqueId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ext: v.normalizedExt });
    const { error: upErr } = await client().storage.from(BUSINESS_CHAT_BUCKET).upload(path, file.bytes, { contentType: v.normalizedMime, upsert: false });
    if (upErr) throw new Error(upErr.message || 'The file could not be uploaded.');
    await rpc('new_shopbiz_send_message', {
      p_conversation_id: conversationId, p_text: (caption ?? '').trim(), p_type: v.kind,
      p_attachment: { path, name: safeName, mimeType: v.normalizedMime, size: file.bytes.length },
    });
  }

  private urlCache = new Map<string, { url: string; exp: number }>();
  async signedUrl(path: string, downloadName?: string): Promise<string> {
    const key = `${path}|${downloadName ?? ''}`;
    const hit = this.urlCache.get(key);
    if (hit && hit.exp > Date.now()) return hit.url;
    const { data, error } = await client().storage.from(BUSINESS_CHAT_BUCKET).createSignedUrl(path, 3600, downloadName ? { download: downloadName } : undefined);
    if (error || !data?.signedUrl) throw new Error(error?.message || 'The file could not be opened.');
    this.urlCache.set(key, { url: data.signedUrl, exp: Date.now() + 45 * 60 * 1000 });
    return data.signedUrl;
  }

  // ---------------------------------------------------------------- quotations
  async saveQuotation(i: QuoteSaveInput): Promise<{ quotationId: string; status: string; quoteNo: string; version: number; finalPayable: number; duplicate?: boolean }> {
    return rpc('new_shopbiz_quote_save', {
      p_request_id: i.requestId, p_lines: i.lines, p_delivery_charge: i.deliveryCharge, p_discount: i.discount, p_tax_percent: i.taxPercent,
      p_expected_dispatch: i.expectedDispatch || null, p_expected_delivery: i.expectedDelivery || null, p_validity_days: i.validityDays,
      p_terms: i.terms?.trim() || null, p_notes: i.notes?.trim() || null, p_send: i.send, p_expected_preparation: i.expectedPreparation || null, p_allow_production: Boolean(i.allowProduction),
    });
  }
  withdrawQuotation(id: string, reason?: string) { return rpc('new_shopbiz_quote_withdraw', { p_quotation_id: id, p_reason: reason?.trim() || null }); }
  markQuotationViewed(id: string) { return rpc('new_shopbiz_quote_viewed', { p_quotation_id: id }); }
  requestRevision(id: string, note: string) { return rpc('new_shopbiz_quote_request_revision', { p_quotation_id: id, p_note: note }); }
  rejectQuotation(id: string, reason: string) { return rpc('new_shopbiz_quote_reject', { p_quotation_id: id, p_reason: reason }); }
  /** The database reserves stock and creates the payment request in one transaction; the UI shows "accepted" only after this resolves. */
  acceptQuotation(id: string): Promise<{ ok: boolean; duplicate?: boolean; code?: string; status?: string; paymentRequestId?: string; amount?: number }> { return rpc('new_shopbiz_quote_accept', { p_quotation_id: id }); }

  // ---------------------------------------------------------------- fulfilment (existing, audited RPCs; the database gate requires a verified payment)
  advance(requestId: string, status: 'PREPARING' | 'DISPATCHED', payload: Record<string, unknown> = {}) { return rpc('new_mfg_shop_request_advance', { p_request_id: requestId, p_to: status, p_payload: payload }); }
  cancelOrder(requestId: string, reason: string) { return rpc('new_mfg_shop_request_review', { p_request_id: requestId, p_decision: 'CANCEL', p_reason: reason, p_adjustments: null }); }
  rejectRequest(requestId: string, reason: string) { return rpc('new_mfg_shop_request_review', { p_request_id: requestId, p_decision: 'REJECT', p_reason: reason, p_adjustments: null }); }

  // ---------------------------------------------------------------- payments (Edge Function)
  async refund(paymentRequestId: string): Promise<{ ok: boolean; refunded?: boolean; message?: string; error?: string }> {
    const res = await invokeRazorpayEdgeFunction<any>('new-shop-payments', { action: 'refund', paymentRequestId });
    if (!res.ok) return { ok: false, error: res.error || 'The refund could not be processed.' };
    return { ok: true, refunded: Boolean(res.data?.refunded), message: res.data?.message };
  }
  async checkPaymentStatus(paymentRequestId: string): Promise<{ ok: boolean; paid?: boolean; status?: string; message?: string; error?: string }> {
    const res = await invokeRazorpayEdgeFunction<any>('new-shop-payments', { action: 'status', paymentRequestId });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, paid: res.data?.paymentStatus === 'PAYMENT_PAID_VERIFIED', status: res.data?.paymentStatus, message: res.data?.message };
  }

  /**
   * Pay Now: the server opens/reuses the single payment request and creates the Razorpay order from the locked quotation total;
   * Razorpay Checkout runs; the signed result is sent to the server, which verifies the signature AND fetches the captured payment.
   * `paid` is true ONLY when the server reports PAYMENT_PAID_VERIFIED.
   */
  async payNow(quotationId: string, prefill: { name?: string; email?: string; contact?: string } = {}): Promise<{ ok: boolean; paid?: boolean; cancelled?: boolean; pending?: boolean; alreadyPaid?: boolean; error?: string }> {
    const start = await invokeRazorpayEdgeFunction<any>('new-shop-payments', { action: 'pay_now', quotationId });
    if (start.data?.code === 'ALREADY_PAID') return { ok: true, paid: true, alreadyPaid: true };
    if (start.data?.code === 'PAYMENT_IN_PROGRESS') return { ok: false, pending: true, error: start.error };
    const co = start.data?.checkout;
    if (!start.ok || !start.data?.ok || !co?.keyId || !co?.razorpayOrderId) return { ok: false, error: start.error || 'The payment could not be started.' };
    const paymentRequestId = String(co.paymentRequestId);
    const result = await openRazorpayMobileCheckout({
      key: String(co.keyId), amount: Number(co.amountPaise), currency: 'INR', order_id: String(co.razorpayOrderId),
      name: 'MA INTI PACHALLU · Wholesale', description: String(co.description ?? `Quotation ${co.quoteNo}`),
      prefill: { name: prefill.name || co.shopName || undefined, email: prefill.email || undefined, contact: prefill.contact || undefined },
      theme: { color: '#148A3A' },
    });
    if (result.status === 'cancelled') {
      const rec = await invokeRazorpayEdgeFunction<any>('new-shop-payments', { action: 'mark_failed', paymentRequestId, cancelledOnly: true, reason: result.message }).catch(() => null);
      if (rec?.data?.reconciledToPaid) return { ok: true, paid: true };
      return { ok: false, cancelled: true, error: result.message || 'Payment cancelled. You were not charged.' };
    }
    if (result.status === 'failed') {
      const rec = await invokeRazorpayEdgeFunction<any>('new-shop-payments', { action: 'mark_failed', paymentRequestId, reason: result.message }).catch(() => null);
      if (rec?.data?.reconciledToPaid) return { ok: true, paid: true };
      return { ok: false, error: result.message || 'The payment failed. You can try again.' };
    }
    const verify = await invokeRazorpayEdgeFunction<any>('new-shop-payments', {
      action: 'verify', paymentRequestId, razorpay_order_id: result.razorpayOrderId, razorpay_payment_id: result.razorpayPaymentId, razorpay_signature: result.razorpaySignature,
    });
    if (verify.ok && verify.data?.paymentRequest?.status === 'PAYMENT_PAID_VERIFIED') return { ok: true, paid: true };
    if (verify.status === 202 || /confirmed when razorpay captures/i.test(String(verify.error ?? verify.data?.error ?? ''))) return { ok: false, pending: true, error: 'Your payment is being confirmed by the bank. This screen updates automatically.' };
    return { ok: false, error: verify.error || 'The payment could not be verified. You were not marked as paid; if money was debited, tap "Check payment status".' };
  }

  // ---------------------------------------------------------------- realtime
  /** Subscribes to every table that changes what a conversation screen shows. RLS decides which rows the user is told about. */
  subscribeConversation(conversationId: string, requestId: string | null, on: { message?: (m: ShopBizMessage) => void; refresh?: () => void }): () => void {
    if (!supabase) return () => undefined;
    const c = supabase;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const bump = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => on.refresh?.(), 200); };
    let ch = c.channel(`shopbiz-conv-${conversationId}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'new_shopbiz_messages', filter: `conversation_id=eq.${conversationId}` }, (p: any) => {
        if (p?.new?.id) on.message?.(p.new as ShopBizMessage);
      })
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'new_shopbiz_quotations', filter: `conversation_id=eq.${conversationId}` }, bump)
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'new_shopbiz_payment_requests', filter: `conversation_id=eq.${conversationId}` }, bump);
    if (requestId) ch = ch.on('postgres_changes' as any, { event: '*', schema: 'public', table: 'new_shop_requests', filter: `id=eq.${requestId}` }, bump);
    ch.subscribe();
    return () => { if (timer) clearTimeout(timer); void c.removeChannel(ch); };
  }

  subscribeInbox(onChange: () => void): () => void {
    if (!supabase) return () => undefined;
    const c = supabase;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const bump = () => { if (timer) clearTimeout(timer); timer = setTimeout(onChange, 300); };
    const ch = c.channel(`shopbiz-inbox-${Math.random().toString(36).slice(2, 8)}`);
    for (const table of ['new_shopbiz_conversations', 'new_shopbiz_quotations', 'new_shopbiz_payment_requests', 'new_shop_requests']) {
      ch.on('postgres_changes' as any, { event: '*', schema: 'public', table }, bump);
    }
    ch.subscribe();
    return () => { if (timer) clearTimeout(timer); void c.removeChannel(ch); };
  }
}

export const newShopBusinessService = new NewShopBusinessService();

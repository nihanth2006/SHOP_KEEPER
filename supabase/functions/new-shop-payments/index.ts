// PicklePro · new-shop-payments — Shop Owner → Manufacturer wholesale payments for ACCEPTED quotations (platform Razorpay account).
// Re-uses the shared Razorpay helpers of the supplier/manufacturer payments; all state lives in new_shopbiz_payment_* (service-role-only RPCs).
// One function, many actions (body.action):
//   data         party of the conversation: payment requests + history + Razorpay config state
//   pay_now      shop owner: opens/reuses the single payment request of an ACCEPTED quotation, creates the Razorpay order server-side
//                (amount = the locked quotation total read from the database, converted to paise) and returns the Checkout config
//   verify       shop owner: HMAC checkout signature + Razorpay Payments API fetch (order id, amount, currency, status 'captured') -> PAYMENT_PAID_VERIFIED
//   mark_failed  shop owner: records a failed attempt / dismissed checkout (reconciles with Razorpay first, so a captured payment is never lost)
//   status       party: reconciles with Razorpay (captured payment => PAYMENT_PAID_VERIFIED)
//   refund       manufacturer: refunds a PAYMENT_REFUND_PENDING payment through Razorpay (idempotent: looks for an existing refund first)
// The browser's "payment success" callback is NEVER trusted: only a verified signature + provider-confirmed captured payment marks a payment paid.
import {
  HttpError,
  callRpc,
  getAdminClient,
  handleError,
  json,
  preflight,
  readBody,
  requireUser,
} from '../_shared/newEdgeCommon.ts';
import { razorpayConfig, razorpayFetch, requireRazorpay, verifyCheckoutSignature } from '../_shared/newRazorpay.ts';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

function razorpayMode(): 'test' | 'live' | 'unconfigured' {
  const cfg = razorpayConfig();
  if (!cfg) return 'unconfigured';
  return cfg.keyId.startsWith('rzp_live_') ? 'live' : 'test';
}

function requireShopRazorpay() {
  if (!razorpayConfig()) {
    throw new HttpError(503, 'Online payment is not configured yet (Razorpay keys are missing). Please contact the manufacturer.', { code: 'RAZORPAY_NOT_CONFIGURED' });
  }
  return requireRazorpay();
}

function checkoutPayload(row: any, keyId: string) {
  return {
    keyId,
    razorpayOrderId: row.razorpay_order_id,
    amountPaise: Number(row.amount_paise),
    currency: 'INR',
    paymentRequestId: row.id,
    quoteNo: row.quote_no,
    requestNo: row.request_no,
    manufacturerName: row.manufacturer_name,
    shopName: row.shop_name,
    description: `Quotation ${row.quote_no} · ${row.product_summary ?? ''}`.slice(0, 255),
  };
}

async function loadAsParty(admin: SupabaseClient, id: string, userId: string) {
  if (!id) throw new HttpError(400, 'paymentRequestId is required.');
  const { data, error } = await admin.from('new_shopbiz_payment_requests').select('*').eq('id', id).maybeSingle();
  if (error) throw new HttpError(500, 'Unable to load payment request.');
  if (!data || ![data.manufacturer_user_id, data.shop_owner_id].includes(userId)) throw new HttpError(404, 'Payment request not found.');
  return data;
}

/** Looks at Razorpay for a captured payment on the request's order; marks it paid only on an exact order/amount/currency match. */
async function reconcile(admin: SupabaseClient, row: any, source: 'status_reconcile' | 'checkout_verify') {
  if (!razorpayConfig() || !row.razorpay_order_id) return { row, paid: row.status === 'PAYMENT_PAID_VERIFIED' };
  if (row.status === 'PAYMENT_PAID_VERIFIED') return { row, paid: true };
  const payments = await razorpayFetch<{ items?: any[] }>(`/orders/${encodeURIComponent(row.razorpay_order_id)}/payments`);
  const items = payments.items ?? [];
  const captured = items.find((p) => p?.status === 'captured' && Number(p.amount) === Number(row.amount_paise) && p.currency === 'INR');
  if (captured) {
    const paid = await callRpc(admin, 'new_shopbiz_payment_mark_paid', {
      p_payment_request_id: row.id,
      p_razorpay_order_id: row.razorpay_order_id,
      p_razorpay_payment_id: String(captured.id),
      p_amount_paise: Number(captured.amount),
      p_method: String(captured.method ?? ''),
      p_source: source,
    });
    return { row: paid, paid: paid?.status === 'PAYMENT_PAID_VERIFIED' };
  }
  const authorized = items.find((p) => p?.status === 'authorized' && Number(p.amount) === Number(row.amount_paise));
  if (authorized && row.status !== 'PAYMENT_AUTHORIZED') {
    const next = await callRpc(admin, 'new_shopbiz_payment_mark_state', {
      p_payment_request_id: row.id, p_status: 'PAYMENT_AUTHORIZED', p_reason: null, p_source: source, p_actor: null,
    });
    return { row: next, paid: false };
  }
  return { row, paid: false };
}

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
    const { user, userClient } = await requireUser(req);
    const body = await readBody(req);
    const action = String(body.action ?? '');
    const admin = getAdminClient();

    switch (action) {
      case 'data': {
        const conversationId = String(body.conversationId ?? '');
        if (!conversationId) throw new HttpError(400, 'conversationId is required.');
        // RLS (user client) proves the caller is a participant.
        const { data: conv } = await userClient.from('new_shopbiz_conversations').select('id').eq('id', conversationId).maybeSingle();
        if (!conv) throw new HttpError(404, 'Conversation not found.');
        const [{ data: reqs }, { data: hist }] = await Promise.all([
          userClient.from('new_shopbiz_payment_requests').select('*').eq('conversation_id', conversationId).order('created_at', { ascending: false }),
          userClient.from('new_shopbiz_payment_history').select('*').eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(200),
        ]);
        return json(200, { ok: true, paymentRequests: reqs ?? [], history: hist ?? [], razorpayConfigured: razorpayMode() !== 'unconfigured', razorpayMode: razorpayMode() });
      }

      case 'pay_now': {
        const quotationId = String(body.quotationId ?? '');
        if (!quotationId) throw new HttpError(400, 'quotationId is required.');
        const { keyId } = requireShopRazorpay();
        // payment_open only succeeds for the shop owner of an ACCEPTED quotation whose order is still awaiting payment.
        const opened = await callRpc<any>(admin, 'new_shopbiz_payment_open', { p_quotation_id: quotationId, p_shop_owner_id: user.id });
        let row = opened.row;
        if (opened.state === 'paid' || row.status === 'PAYMENT_PAID_VERIFIED') {
          return json(409, { ok: false, error: 'This payment has already been made.', code: 'ALREADY_PAID', paymentRequest: row });
        }
        if (row.razorpay_order_id) {
          // A payment may already have been captured on this order (app closed after paying): never charge twice.
          const rec = await reconcile(admin, row, 'status_reconcile');
          if (rec.paid) return json(409, { ok: false, error: 'This payment has already been made.', code: 'ALREADY_PAID', paymentRequest: rec.row });
          row = rec.row;
          if (row.status === 'PAYMENT_AUTHORIZED') {
            return json(409, { ok: false, error: 'Your payment is being confirmed by the bank. Please wait a moment.', code: 'PAYMENT_IN_PROGRESS', paymentRequest: row });
          }
          // Re-open a failed / cancelled attempt on the SAME Razorpay order (one order per payment request).
          row = await callRpc(admin, 'new_shopbiz_payment_attach_order', { p_payment_request_id: row.id, p_razorpay_order_id: row.razorpay_order_id, p_mode: razorpayMode() === 'live' ? 'live' : 'test' });
          return json(200, { ok: true, reused: true, paymentRequest: row, checkout: checkoutPayload(row, keyId) });
        }
        // The amount ALWAYS comes from the locked quotation total stored with the payment request (paise); the client amount is never read.
        const amountPaise = Number(row.amount_paise);
        if (!Number.isInteger(amountPaise) || amountPaise < 100) throw new HttpError(400, 'Invalid payment amount.');
        const order = await razorpayFetch<{ id: string; amount: number }>('/orders', {
          method: 'POST',
          body: {
            amount: amountPaise,
            currency: 'INR',
            receipt: `${row.quote_no}-${String(row.id).slice(5)}`.slice(0, 40),
            payment_capture: 1,
            notes: { scope: 'shop_b2b', payment_request_id: row.id, quotation_id: row.quotation_id, quote_no: row.quote_no, request_no: row.request_no },
          },
        });
        if (!order?.id || Number(order.amount) !== amountPaise) throw new HttpError(502, 'Razorpay returned an unexpected order.');
        // First order id wins: if two taps raced, the stored id is used and the unused Razorpay order simply expires unpaid.
        row = await callRpc(admin, 'new_shopbiz_payment_attach_order', { p_payment_request_id: row.id, p_razorpay_order_id: order.id, p_mode: razorpayMode() === 'live' ? 'live' : 'test' });
        return json(200, { ok: true, reused: false, paymentRequest: row, checkout: checkoutPayload(row, keyId) });
      }

      case 'verify': {
        const row = await loadAsParty(admin, String(body.paymentRequestId ?? ''), user.id);
        if (row.shop_owner_id !== user.id) throw new HttpError(403, 'Only the paying shop owner can verify this payment.');
        const { keySecret } = requireShopRazorpay();
        const orderId = String(body.razorpay_order_id ?? '');
        const paymentId = String(body.razorpay_payment_id ?? '');
        const signature = String(body.razorpay_signature ?? '');
        if (!row.razorpay_order_id || orderId !== row.razorpay_order_id) throw new HttpError(400, 'Razorpay order does not match this payment request.');
        if (!(await verifyCheckoutSignature(orderId, paymentId, signature, keySecret))) {
          throw new HttpError(400, 'Payment signature verification failed. The payment was NOT marked as paid.');
        }
        const payment = await razorpayFetch<any>(`/payments/${encodeURIComponent(paymentId)}`);
        if (payment?.order_id !== row.razorpay_order_id || Number(payment?.amount) !== Number(row.amount_paise) || payment?.currency !== 'INR') {
          throw new HttpError(400, 'Payment details do not match the payment request. The payment was NOT marked as paid.');
        }
        if (payment.status !== 'captured') {
          const status = payment.status === 'failed' ? 'PAYMENT_FAILED' : payment.status === 'authorized' ? 'PAYMENT_AUTHORIZED' : 'PAYMENT_PENDING';
          const next = await callRpc(admin, 'new_shopbiz_payment_mark_state', {
            p_payment_request_id: row.id, p_status: status,
            p_reason: status === 'PAYMENT_FAILED' ? String(payment.error_description ?? 'Payment failed') : null,
            p_source: 'checkout_verify', p_actor: user.id,
          });
          return json(202, { ok: false, error: `Payment is ${payment.status}; it will be confirmed when Razorpay captures it.`, paymentRequest: next });
        }
        const paid = await callRpc(admin, 'new_shopbiz_payment_mark_paid', {
          p_payment_request_id: row.id,
          p_razorpay_order_id: row.razorpay_order_id,
          p_razorpay_payment_id: paymentId,
          p_amount_paise: Number(payment.amount),
          p_method: String(payment.method ?? ''),
          p_source: 'checkout_verify',
        });
        return json(200, { ok: true, paymentRequest: paid });
      }

      case 'mark_failed': {
        const row = await loadAsParty(admin, String(body.paymentRequestId ?? ''), user.id);
        if (row.shop_owner_id !== user.id) throw new HttpError(403, 'Only the paying shop owner can record a payment failure.');
        const cancelledOnly = Boolean(body.cancelledOnly);
        const rec = await reconcile(admin, row, 'status_reconcile').catch(() => ({ row, paid: false }));
        if (rec.paid) return json(200, { ok: true, reconciledToPaid: true, paymentRequest: rec.row });
        const updated = await callRpc(admin, 'new_shopbiz_payment_mark_state', {
          p_payment_request_id: row.id,
          p_status: cancelledOnly ? 'PAYMENT_CANCELLED' : 'PAYMENT_FAILED',
          p_reason: String(body.reason ?? (cancelledOnly ? 'Checkout closed' : 'Payment failed')).slice(0, 300),
          p_source: 'checkout_verify',
          p_actor: user.id,
        });
        return json(200, { ok: true, reconciledToPaid: false, paymentRequest: updated });
      }

      case 'status': {
        const row = await loadAsParty(admin, String(body.paymentRequestId ?? ''), user.id);
        if (!razorpayConfig()) return json(200, { ok: true, reconciled: false, paymentStatus: row.status, paymentRequest: row, message: 'Razorpay is not configured; showing the stored status.' });
        const rec = await reconcile(admin, row, 'status_reconcile');
        return json(200, {
          ok: true,
          reconciled: rec.paid && row.status !== 'PAYMENT_PAID_VERIFIED',
          paymentStatus: rec.row.status,
          paymentRequest: rec.row,
          message: rec.paid ? 'Payment verified with Razorpay.' : 'No captured payment found yet.',
        });
      }

      case 'refund': {
        const id = String(body.paymentRequestId ?? '');
        if (!id) throw new HttpError(400, 'paymentRequestId is required.');
        requireShopRazorpay();
        // Only the owning manufacturer, only while the payment is PAYMENT_REFUND_PENDING and has a captured Razorpay payment.
        const row = await callRpc<any>(admin, 'new_shopbiz_payment_refund_prepare', { p_payment_request_id: id, p_actor: user.id });
        const paymentId = String(row.razorpay_payment_id);
        const existing = await razorpayFetch<{ items?: any[] }>(`/payments/${encodeURIComponent(paymentId)}/refunds?count=100`);
        let refund = (existing.items ?? []).find((r) => r?.notes?.shop_payment_id === row.id);
        if (!refund) {
          refund = await razorpayFetch(`/payments/${encodeURIComponent(paymentId)}/refund`, {
            method: 'POST',
            body: { amount: Number(row.amount_paise), speed: 'normal', receipt: `rf_${String(row.id).slice(5)}`.slice(0, 40), notes: { shop_payment_id: row.id, quote_no: row.quote_no } },
          });
        }
        if (refund?.status === 'processed') {
          const done = await callRpc(admin, 'new_shopbiz_payment_refund_done', { p_payment_request_id: row.id, p_razorpay_refund_id: String(refund.id), p_source: 'refund' });
          return json(200, { ok: true, refunded: true, paymentRequest: done });
        }
        if (refund?.status === 'failed') throw new HttpError(502, 'Razorpay reported the refund as failed. Please retry or refund from the Razorpay dashboard.');
        return json(202, { ok: true, refunded: false, message: 'The refund was created and is being processed by Razorpay. Tap Refund again later to confirm it.', paymentRequest: row });
      }

      default:
        throw new HttpError(400, 'Unknown action.');
    }
  } catch (err) {
    return handleError(err);
  }
});

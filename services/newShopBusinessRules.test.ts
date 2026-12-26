import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PAYMENT_STATUSES, QUOTATION_STATUSES, canPayNow, canRefund, conversationRoute, deriveStage, describeQuotationItems, formatRelativeTime, fulfilmentUnlocked,
  manufacturerDashboard, matchesFilter, nextFulfilmentStep, orderLabel, paymentLabel, paymentTone, previewQuotation, quotationActions, quotationLabel, quotationTone,
  searchRows, shopOwnerDashboard, stageLabel, tickState, toPaise, totalUnread, type ShopBizInboxRow,
} from './newShopBusinessRules';

const row = (o: Partial<ShopBizInboxRow> = {}): ShopBizInboxRow => ({
  id: 'shopconv-1', shop_request_id: 'r1', request_no: 'SR-1', manufacturer_user_id: 'm', shop_owner_id: 's', manufacturer_name: 'Lakshmi Pickles', manufacturer_verified: true,
  shop_name: 'Sri Stores', shop_code: 'SO-0001', shop_location: 'Hyderabad, Telangana', created_at: '2026-01-01T00:00:00Z', unread_count: 0, viewer_role: 'manufacturer',
  order_status: 'SUBMITTED', commerce_mode: 'QUOTED', quotation_status: 'NONE', payment_status: 'PAYMENT_NOT_CREATED', ...o,
});

test('every quotation and payment status has a label and a tone', () => {
  for (const s of QUOTATION_STATUSES) { assert.ok(quotationLabel(s).length > 0); assert.ok(quotationTone(s)); }
  for (const s of PAYMENT_STATUSES) { assert.ok(paymentLabel(s).length > 0); assert.ok(paymentTone(s)); }
  assert.equal(paymentTone('PAYMENT_PAID_VERIFIED'), 'good');
  assert.equal(paymentTone('PAYMENT_FAILED'), 'bad');
  assert.equal(orderLabel('PREPARING'), 'Being packed');
});

test('quotation totals preview: 10 kg of Amla at the wholesale price + delivery (spec example shape: 3000 + 100 = 3100)', () => {
  const p = previewQuotation([{ packets: 40, packetGrams: 50, pricePerKg: 300 }, { packets: 16, packetGrams: 250, pricePerKg: 300 }, { packets: 8, packetGrams: 500, pricePerKg: 300 }], 100, 0, 0);
  assert.equal(p.totalKg, 10);
  assert.equal(p.subtotal, 3000);
  assert.equal(p.finalPayable, 3100);
  assert.deepEqual(p.lines.map((l) => l.amount), [600, 1200, 1200]);
  assert.deepEqual(p.problems, []);
});

test('quotation totals: tax applies after discount; invalid discount / empty quote are flagged', () => {
  const t = previewQuotation([{ packets: 10, packetGrams: 500, pricePerKg: 300 }], 0, 0, 5);
  assert.equal(t.taxAmount, 75);
  assert.equal(t.finalPayable, 1575);
  const d = previewQuotation([{ packets: 10, packetGrams: 500, pricePerKg: 300 }], 50, 100, 5);
  assert.equal(d.taxAmount, 70); // (1500 - 100) * 5%
  assert.equal(d.finalPayable, 1520); // 1400 + 70 + 50
  assert.ok(previewQuotation([{ packets: 1, packetGrams: 50, pricePerKg: 100 }], 0, 999, 0).problems.some((x) => /Discount/.test(x)));
  assert.ok(previewQuotation([], 0, 0, 0).problems.length > 0);
  assert.equal(previewQuotation([{ packets: 3, packetGrams: 333, pricePerKg: 100.5 }], '', '', '').subtotal, 100.4); // kg rounded to 3 dp, money to 2
});

test('paise conversion is exact', () => {
  assert.equal(toPaise(3100), 310000);
  assert.equal(toPaise(1575.5), 157550);
  assert.equal(toPaise(0.29), 29);
});

test('quotation actions per role and status', () => {
  const shopSent = quotationActions('shop_owner', 'SENT');
  assert.ok(shopSent.canAccept && shopSent.canReject && shopSent.canRequestRevision && !shopSent.canWithdraw);
  assert.ok(!quotationActions('shop_owner', 'SENT', { expired: true }).canAccept);
  assert.ok(!quotationActions('shop_owner', 'ACCEPTED').canAccept);
  assert.ok(!quotationActions('shop_owner', 'DRAFT').canAccept);
  assert.ok(!quotationActions('shop_owner', 'REVISION_REQUESTED').canAccept);
  const mfg = quotationActions('manufacturer', 'REVISION_REQUESTED');
  assert.ok(mfg.canRevise && mfg.canWithdraw && !mfg.canAccept);
  assert.ok(!quotationActions('manufacturer', 'ACCEPTED').canWithdraw);
  assert.ok(quotationActions('manufacturer', 'ACCEPTED').terminal);
  assert.ok(quotationActions('manufacturer', 'EXPIRED').canRevise);
});

test('Pay Now only for the shop owner on an accepted quotation with a payable request', () => {
  assert.ok(canPayNow('shop_owner', 'ACCEPTED', 'PAYMENT_REQUEST_CREATED', 'APPROVED'));
  assert.ok(canPayNow('shop_owner', 'ACCEPTED', 'PAYMENT_FAILED', 'APPROVED'));
  assert.ok(!canPayNow('manufacturer', 'ACCEPTED', 'PAYMENT_REQUEST_CREATED', 'APPROVED'));
  assert.ok(!canPayNow('shop_owner', 'SENT', 'PAYMENT_REQUEST_CREATED', 'APPROVED'));
  assert.ok(!canPayNow('shop_owner', 'ACCEPTED', 'PAYMENT_PAID_VERIFIED', 'APPROVED'));
  assert.ok(!canPayNow('shop_owner', 'ACCEPTED', 'PAYMENT_AUTHORIZED', 'APPROVED'));
  assert.ok(!canPayNow('shop_owner', 'ACCEPTED', 'PAYMENT_REQUEST_CREATED', 'CANCELLED'));
});

test('packing and dispatch unlock only after VERIFIED payment; payment success never auto-advances the order', () => {
  assert.equal(nextFulfilmentStep('APPROVED', 'PAYMENT_REQUEST_CREATED'), null);
  assert.equal(nextFulfilmentStep('APPROVED', 'PAYMENT_AUTHORIZED'), null);
  assert.equal(nextFulfilmentStep('APPROVED', 'PAYMENT_PAID_VERIFIED'), 'PREPARING');
  assert.equal(nextFulfilmentStep('PREPARING', 'PAYMENT_PAID_VERIFIED'), 'DISPATCHED');
  assert.equal(nextFulfilmentStep('PREPARING', 'PAYMENT_FAILED'), null);
  assert.equal(nextFulfilmentStep('DISPATCHED', 'PAYMENT_PAID_VERIFIED'), null);
  assert.ok(fulfilmentUnlocked('PAYMENT_PAID_VERIFIED'));
  assert.ok(!fulfilmentUnlocked('PAYMENT_REFUND_PENDING'));
  assert.ok(canRefund('manufacturer', 'PAYMENT_REFUND_PENDING'));
  assert.ok(!canRefund('shop_owner', 'PAYMENT_REFUND_PENDING'));
});

test('workflow stage derives from order + quotation + payment, keeping them separate', () => {
  assert.equal(deriveStage(row()), 'AWAITING_QUOTATION');
  assert.equal(deriveStage(row({ quotation_status: 'SENT' })), 'QUOTATION_SENT');
  assert.equal(deriveStage(row({ quotation_status: 'REVISION_REQUESTED' })), 'REVISION');
  assert.equal(deriveStage(row({ order_status: 'APPROVED', quotation_status: 'ACCEPTED', payment_status: 'PAYMENT_REQUEST_CREATED' })), 'AWAITING_PAYMENT');
  assert.equal(deriveStage(row({ order_status: 'APPROVED', quotation_status: 'ACCEPTED', payment_status: 'PAYMENT_PAID_VERIFIED' })), 'AWAITING_PACKING');
  assert.equal(deriveStage(row({ order_status: 'PREPARING', quotation_status: 'ACCEPTED', payment_status: 'PAYMENT_PAID_VERIFIED' })), 'PACKING');
  assert.equal(deriveStage(row({ order_status: 'DISPATCHED' })), 'IN_TRANSIT');
  assert.equal(deriveStage(row({ order_status: 'FULFILLED' })), 'COMPLETED');
  assert.equal(deriveStage(row({ order_status: 'CANCELLED' })), 'CLOSED');
  assert.equal(deriveStage(row({ commerce_mode: 'DIRECT' })), 'LEGACY');
  assert.equal(stageLabel('AWAITING_PAYMENT'), 'Awaiting payment');
});

const sample: ShopBizInboxRow[] = [
  row({ id: 'a', order_status: 'SUBMITTED' }),
  row({ id: 'b', quotation_status: 'SENT' }),
  row({ id: 'c', quotation_status: 'VIEWED' }),
  row({ id: 'd', quotation_status: 'REVISION_REQUESTED' }),
  row({ id: 'e', order_status: 'APPROVED', quotation_status: 'ACCEPTED', payment_status: 'PAYMENT_REQUEST_CREATED' }),
  row({ id: 'f', order_status: 'APPROVED', quotation_status: 'ACCEPTED', payment_status: 'PAYMENT_PAID_VERIFIED' }),
  row({ id: 'g', order_status: 'PREPARING', quotation_status: 'ACCEPTED', payment_status: 'PAYMENT_PAID_VERIFIED' }),
  row({ id: 'h', order_status: 'DISPATCHED', quotation_status: 'ACCEPTED', payment_status: 'PAYMENT_PAID_VERIFIED' }),
  row({ id: 'i', order_status: 'FULFILLED', quotation_status: 'ACCEPTED', payment_status: 'PAYMENT_PAID_VERIFIED' }),
  row({ id: 'j', order_status: 'CANCELLED', quotation_status: 'WITHDRAWN' }),
  row({ id: 'k', commerce_mode: 'DIRECT', order_status: 'SUBMITTED' }),
];

test('manufacturer dashboard counts', () => {
  const d = manufacturerDashboard(sample);
  assert.deepEqual(d, { quotationsSent: 9, awaitingResponse: 2, accepted: 5, paymentPending: 1, verifiedPayments: 4, awaitingPacking: 1, awaitingDispatch: 1, completed: 1 });
});

test('shop owner dashboard counts', () => {
  const d = shopOwnerDashboard(sample);
  assert.deepEqual(d, { received: 9, awaitingAcceptance: 2, revisionRequests: 1, accepted: 5, paymentsPending: 1, verifiedPayments: 4, awaitingDispatch: 2, inTransit: 1, receivedOrders: 1 });
});

test('filters select exactly the matching conversations for each role', () => {
  const ids = (f: any, role: any) => sample.filter((r) => matchesFilter(r, f, role)).map((r) => r.id);
  assert.deepEqual(ids('pending_quotation', 'manufacturer'), ['a', 'd', 'k']);
  assert.deepEqual(ids('pending_quotation', 'shop_owner'), ['b', 'c']);
  assert.deepEqual(ids('accepted', 'manufacturer'), ['e', 'f', 'g', 'h', 'i']);
  assert.deepEqual(ids('pending_payment', 'shop_owner'), ['e']);
  assert.deepEqual(ids('paid', 'manufacturer'), ['f', 'g', 'h', 'i']);
  assert.deepEqual(ids('packing', 'manufacturer'), ['f', 'g']);
  assert.deepEqual(ids('dispatched', 'manufacturer'), ['h']);
  assert.deepEqual(ids('delivered', 'shop_owner'), ['i']);
  assert.deepEqual(ids('cancelled', 'manufacturer'), ['j']);
  assert.equal(ids('all', 'manufacturer').length, sample.length);
});

test('search, unread total, relative time, routes, ticks, descriptions', () => {
  assert.equal(searchRows(sample, 'so-0001').length, sample.length);
  assert.equal(searchRows(sample, 'nobody').length, 0);
  assert.equal(searchRows(sample, '  ').length, sample.length);
  assert.equal(totalUnread([row({ unread_count: 2 }), row({ unread_count: 3 }), row({ unread_count: -4 })]), 5);
  const now = Date.parse('2026-01-01T12:00:00Z');
  assert.equal(formatRelativeTime('2026-01-01T11:59:40Z', now), 'Just now');
  assert.equal(formatRelativeTime('2026-01-01T11:30:00Z', now), '30m');
  assert.equal(formatRelativeTime('2026-01-01T09:00:00Z', now), '3h');
  assert.equal(formatRelativeTime(null, now), '');
  assert.equal(conversationRoute('manufacturer', 'shopconv-1'), '/manufacturer/newShopChatConversation?id=shopconv-1');
  assert.equal(conversationRoute('shop_owner', 'shopconv-1'), '/shop-owner/newShopBusinessChat?id=shopconv-1');
  assert.equal(tickState('read'), 'read');
  assert.equal(tickState('delivered'), 'delivered');
  assert.equal(tickState(undefined), 'sent');
  assert.equal(describeQuotationItems([{ product_name: 'Avakaya', packet_grams: 50, packets: 40, quantity_kg: 2 }, { product_name: 'Avakaya', packet_grams: 250, packets: 16, quantity_kg: 4 }, { product_name: 'Avakaya', packet_grams: 500, packets: 8, quantity_kg: 4 }]), 'Avakaya · 10 kg · 3 pack sizes');
});

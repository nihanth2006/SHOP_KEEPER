import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MFG_SECTIONS, awaitsReceipt, buildTimeline, checkPacking, checkReceipt, coverage, describeEvent, dispatchProblem, fulfilLabel, inShopView, isIsoDate, kgOf, mfgSection, nextAction, packetsFromKg, putInBasket } from '@/services/newShopFulfilmentRules';

const row = (stage: string, status = 'APPROVED') => ({ stage, status, open_discrepancies: 0 });

test('every stage lands in exactly one manufacturer section, and the eight required sections exist in order', () => {
  assert.deepEqual(MFG_SECTIONS.slice(0, 8).map((s) => s.label), ['New Requests', 'Quotations', 'Paid Orders', 'Batch Allocation', 'Preparation & Packaging', 'Ready for Dispatch', 'Dispatched Orders', 'Completed Orders']);
  const map: Record<string, string> = { REQUESTED: 'new', QUOTED: 'quotations', QUOTATION_ACCEPTED: 'quotations', PAYMENT_PENDING: 'quotations', PAID: 'paid', PRODUCTION_IN_PROGRESS: 'allocation', PRODUCTION_COMPLETED: 'allocation', BATCH_ALLOCATED: 'packaging', PACKAGING_IN_PROGRESS: 'packaging', READY_FOR_DISPATCH: 'ready', DISPATCHED: 'dispatched', IN_TRANSIT: 'dispatched', RECEIVED: 'completed', COMPLETED: 'completed', CANCELLED: 'closed', REJECTED: 'closed' };
  for (const [stage, want] of Object.entries(map)) assert.equal(mfgSection(row(stage)), want, stage);
  assert.equal(mfgSection(row('PAID', 'PREPARING')), 'allocation');
});
test('unpaid stages are never shown as paid', () => {
  for (const s of ['REQUESTED', 'QUOTED', 'QUOTATION_ACCEPTED', 'PAYMENT_PENDING']) { assert.notEqual(mfgSection(row(s)), 'paid'); assert.ok(!/^Paid/.test(fulfilLabel(s))); }
});
test('delivered still waits for the receipt', () => {
  assert.equal(fulfilLabel('IN_TRANSIT', 'DELIVERED'), 'Delivered · awaiting receipt');
  assert.equal(fulfilLabel('IN_TRANSIT', 'IN_TRANSIT'), 'In transit');
  assert.ok(awaitsReceipt('DISPATCHED') && awaitsReceipt('IN_TRANSIT') && !awaitsReceipt('READY_FOR_DISPATCH') && !awaitsReceipt('COMPLETED'));
});
test('shop views: quotations, orders and deliveries', () => {
  assert.ok(inShopView({ ...row('QUOTED'), quote_no: 'SQ-1' }, 'quotations')); assert.ok(!inShopView({ ...row('REQUESTED'), quote_no: null }, 'quotations'));
  assert.ok(!inShopView(row('QUOTED'), 'orders')); assert.ok(inShopView(row('PAYMENT_PENDING'), 'orders'));
  assert.ok(inShopView(row('DISPATCHED'), 'deliveries')); assert.ok(!inShopView(row('PAID'), 'deliveries'));
});
test('next action names the person whose turn it is', () => {
  assert.equal(nextAction(row('PAID'), 'manufacturer'), 'Allocate a batch or start production'); assert.equal(nextAction(row('PAID'), 'shop_owner'), null);
  assert.match(nextAction(row('IN_TRANSIT'), 'shop_owner')!, /confirm the receipt/); assert.equal(nextAction(row('IN_TRANSIT'), 'manufacturer'), null);
});
test('timeline lists production only when it was used and takes its times from the history', () => {
  const ev = (to: string, at: string) => ({ type: 'STAGE', detail: { to }, at });
  const direct = buildTimeline('PACKAGING_IN_PROGRESS', [ev('REQUESTED', 'a'), ev('PAID', 'b'), ev('BATCH_ALLOCATED', 'c'), ev('PACKAGING_IN_PROGRESS', 'd')]);
  assert.ok(!direct.some((s) => s.key === 'production')); assert.equal(direct.find((s) => s.current)?.key, 'packing'); assert.equal(direct.find((s) => s.key === 'paid')?.at, 'b'); assert.equal(direct.find((s) => s.key === 'dispatched')?.at, null);
  const made = buildTimeline('COMPLETED', [ev('PRODUCTION_IN_PROGRESS', 'x'), ev('COMPLETED', 'z')]);
  assert.ok(made.every((s) => s.done)); assert.ok(made.some((s) => s.key === 'production'));
  assert.ok(buildTimeline('CANCELLED', []).every((s) => !s.done && !s.current));
});
test('coverage counts reserved, allocated, packed and open packets', () => {
  const item = { id: 'i', packet_grams: 500, packets_approved: 28, packets_short: 2, item_status: 'APPROVED' };
  const a = (id: string, packets: number, status: string, packed = 0) => ({ id, request_item_id: 'i', packets, packet_grams: 500, status, packed });
  assert.deepEqual(coverage(item, [a('1', 8, 'HELD'), a('2', 10, 'ALLOCATED', 4), { ...a('3', 9, 'ALLOCATED'), request_item_id: 'other' }]), { needed: 26, held: 8, allocated: 10, packed: 4, open: 8 });
});
test('packing: the 20 kg example is 40 x 250 g + 10 x 500 g + 5 x 1 kg = 55 packets', () => {
  const al = [[250, 40], [500, 10], [1000, 5]].map(([g, n]) => ({ id: String(g), request_item_id: String(g), packets: n, packet_grams: g, status: 'ALLOCATED', packed: 0 }));
  const all = checkPacking(al, { 250: '40', 500: '10', 1000: '5' });
  assert.deepEqual([all.ok, all.packets, all.kg, all.complete], [true, 55, 20, true]);
  assert.equal(checkPacking(al, { 250: '41', 500: '10', 1000: '5' }).ok, false);
  assert.equal(checkPacking(al, { 250: '-1' }).ok, false); assert.equal(checkPacking(al, { 250: '1.5' }).ok, false);
  const part = checkPacking(al, { 250: '40' }); assert.ok(part.ok && !part.complete);
  assert.equal(checkPacking([], {}).complete, false);
});
test('receipt: 45 sent, 44 good, 1 missing', () => {
  const lines = [{ id: 'l', packets_dispatched: 45, packet_grams: 1000 }];
  const r = checkReceipt(lines, { l: { received: '44', damaged: '', remarks: 'one was not in the box' } });
  assert.deepEqual([r.ok, r.accepted, r.lost, r.damaged, r.acceptedKg, r.missing.l], [true, 44, 1, 0, 44, 1]);
  assert.match(checkReceipt(lines, { l: { received: '44', damaged: '', remarks: '' } }).errors.l, /Describe/);
  assert.match(checkReceipt(lines, { l: { received: '44', damaged: '2', remarks: 'x y z' } }).errors.l, /Only 45/);
  assert.equal(checkReceipt(lines, {}).ok, false); assert.equal(checkReceipt(lines, { l: { received: '', damaged: '', remarks: '' } }).ok, false);
  assert.ok(checkReceipt(lines, { l: { received: '0', damaged: '45', remarks: 'all broken' } }).ok);
});
test('dispatch form and dates', () => {
  const v = { method: 'COURIER', partner: 'DTDC', dispatchDate: '2026-12-26', expected: '2026-12-29' };
  assert.equal(dispatchProblem(v), null); assert.match(dispatchProblem({ ...v, partner: '' })!, /courier/); assert.equal(dispatchProblem({ ...v, method: 'PICKUP', partner: '' }), null);
  assert.match(dispatchProblem({ ...v, expected: '2026-12-01' })!, /before/); assert.ok(!isIsoDate('2026-02-31')); assert.ok(isIsoDate('2026-02-28'));
});
test('weights and history wording', () => {
  assert.equal(kgOf(3, 50), 0.15); assert.equal(packetsFromKg(4, 500), 8); assert.equal(packetsFromKg(0.3, 100), 3); assert.equal(packetsFromKg(2.99, 1000), 2);
  assert.equal(describeEvent({ type: 'STAGE', detail: { to: 'PAID' }, at: '' }), 'Paid · awaiting preparation'); assert.equal(describeEvent({ type: 'SOMETHING', detail: null, at: '' }), null);
});
test('basket keeps one manufacturer, replaces a repeated pickle and drops empty selections', () => {
  const e = (listingId: string, manufacturerId: string, n: number) => ({ listingId, manufacturerId, manufacturerName: manufacturerId, productName: listingId, packets: [{ grams: 500, packets: n }, { grams: 250, packets: 0 }], madeToOrder: false });
  let b = putInBasket([], e('a', 'm1', 2)); b = putInBasket(b, e('b', 'm1', 3)); b = putInBasket(b, e('a', 'm1', 5));
  assert.deepEqual(b.map((x) => [x.listingId, x.packets]), [['a', [{ grams: 500, packets: 5 }]], ['b', [{ grams: 500, packets: 3 }]]]);
  assert.deepEqual(putInBasket(b, e('a', 'm1', 0)).map((x) => x.listingId), ['b']);
  assert.deepEqual(putInBasket(b, e('c', 'm2', 1)).map((x) => x.listingId), ['c']);
});

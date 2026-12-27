import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comboCartItem, comboFormProblem, comboPriceRows, comboTotals, refreshComboLines, validDate, withComboProblems, type ComboOffer } from './newComboRules';
import { repriceCart } from './newCartPriceSync';

const offer = (p: Partial<ComboOffer> = {}): ComboOffer => ({
  id: 'combo-a', title: 'Family', description: '', image: '', sizeLabel: 'Combo', offerPrice: 599, originalPrice: 699, savings: 100, discountPct: 14,
  totalJars: 3, totalGrams: 1000, maxSets: 4, available: true, valid: true, isActive: true, startsOn: null, endsOn: null, status: 'PUBLISHED', items: [], ...p,
});

test('totals count every jar and never report a negative saving', () => {
  assert.deepEqual(comboTotals([{ unitPrice: 200, quantity: 2 }, { unitPrice: 299, quantity: 1 }], 599), { original: 699, jars: 3, savings: 100, discountPct: 14 });
  assert.equal(comboTotals([{ unitPrice: 100, quantity: 1 }], 500).savings, 0);
});
test('the form is checked before it is sent', () => {
  const lines = [{ unitPrice: 200, quantity: 2 }];
  const f = { title: 'Family', price: '350', startsOn: '', endsOn: '' };
  assert.equal(comboFormProblem(f, lines), null);
  assert.match(comboFormProblem({ ...f, price: '400' }, lines)!, /lower than ₹400/);
  assert.match(comboFormProblem(f, [{ unitPrice: 200, quantity: 1 }])!, /two jars/);
  assert.match(comboFormProblem({ ...f, startsOn: '2027-02-01', endsOn: '2027-01-01' }, lines)!, /before the start/);
  assert.equal(validDate('2027-02-30'), false);
});
test('a combo is one cart line that follows the live combo price', () => {
  const cart = [comboCartItem(offer(), 2)];
  const r = repriceCart(cart, comboPriceRows([offer({ offerPrice: 649 })]));
  assert.equal(r.cart.length, 1);
  assert.equal(r.cart[0].unitPrice, 649);
  assert.equal(r.cart[0].quantity, 2);
});
test('an ended, sold-out or short combo blocks checkout; nothing is assumed before offers load', () => {
  const ok = { valid: true, unavailableItems: [], summaryMessage: null };
  const cart = [comboCartItem(offer(), 2)];
  assert.equal(withComboProblems(ok, cart, null).valid, true);
  assert.equal(withComboProblems(ok, cart, [offer()]).valid, true);
  assert.match(withComboProblems(ok, cart, []).summaryMessage!, /no longer available/);
  assert.match(withComboProblems(ok, cart, [offer({ available: false, maxSets: 0 })]).summaryMessage!, /Out of stock/);
  assert.match(withComboProblems(ok, cart, [offer({ maxSets: 1 })]).summaryMessage!, /Only 1/);
});
test('a renamed combo updates the cart line it is already on, without adding one', () => {
  const cart = [comboCartItem(offer(), 2)];
  const next = refreshComboLines(cart, [offer({ title: 'Family Feast' })]);
  assert.deepEqual([next.length, next[0].name, next[0].quantity], [1, 'Family Feast', 2]);
  assert.equal(refreshComboLines(cart, [offer()]), cart);
});

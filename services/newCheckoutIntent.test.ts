import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBuyNowItem, cartLinesToRestoreAfterBuyNow, changeBuyNowQuantity, parseCheckoutIntent, resolveCheckoutItems } from './newCheckoutIntent';
import type { CartItem } from '@/types';

const line = (id: string, size = '250g', qty = 1, price = 100): CartItem => ({ productId: id, name: id, maker: 'm', sizeLabel: size, unitPrice: price, quantity: qty, image: '' });
const cart = [line('A'), line('B'), line('C')];
const D = buildBuyNowItem({ productId: 'D', name: 'D', maker: 'm', image: '', sizeLabel: '250g', unitPrice: 120, quantity: 1 });

test('intent parsing: only the exact value buy_now selects Buy Now', () => {
  assert.equal(parseCheckoutIntent('buy_now'), 'buy_now');
  assert.equal(parseCheckoutIntent(['buy_now']), 'buy_now');
  for (const v of [undefined, null, '', 'cart', 'BUY_NOW', 'buynow', ['cart']] as any[]) assert.equal(parseCheckoutIntent(v), 'cart');
});
test('Buy Now with three saved cart items checks out ONLY the Buy Now product', () => {
  const items = resolveCheckoutItems('buy_now', cart, D);
  assert.deepEqual(items.map((i) => i.productId), ['D']);
});
test('Buy Now with an empty cart checks out only that product', () => {
  assert.deepEqual(resolveCheckoutItems('buy_now', [], D).map((i) => i.productId), ['D']);
});
test('Buy Now never falls back to the cart when no Buy Now item exists', () => {
  assert.deepEqual(resolveCheckoutItems('buy_now', cart, null), []);
});
test('cart checkout uses every saved cart item and ignores a stale Buy Now item', () => {
  assert.deepEqual(resolveCheckoutItems('cart', cart, D).map((i) => i.productId), ['A', 'B', 'C']);
  assert.deepEqual(resolveCheckoutItems(parseCheckoutIntent(undefined), [...cart, D], D).map((i) => i.productId), ['A', 'B', 'C', 'D']);
});
test('resolving items never mutates the saved cart', () => {
  const before = JSON.stringify(cart);
  resolveCheckoutItems('buy_now', cart, D); resolveCheckoutItems('cart', cart, D);
  assert.equal(JSON.stringify(cart), before);
});
test('Buy Now quantity: only that line changes, minimum 1, cart untouched', () => {
  const before = JSON.stringify(cart);
  const q3 = changeBuyNowQuantity(changeBuyNowQuantity(D, 1), 1);
  assert.equal(q3.quantity, 3); assert.equal(q3.productId, 'D'); assert.equal(q3.unitPrice, 120);
  assert.equal(changeBuyNowQuantity(D, -5).quantity, 1);
  assert.equal(JSON.stringify(cart), before);
});
test('buildBuyNowItem normalises quantity to a whole number >= 1', () => {
  const mk = (q: any) => buildBuyNowItem({ productId: 'X', name: 'X', maker: 'm', image: '', sizeLabel: '1kg', unitPrice: 1, quantity: q }).quantity;
  assert.equal(mk(0), 1); assert.equal(mk(-3), 1); assert.equal(mk(2.4), 2); assert.equal(mk('x'), 1); assert.equal(mk(4), 4);
});
test('after Buy Now only a saved line of the SAME product+size needs restoring (the database consumes matching lines)', () => {
  assert.deepEqual(cartLinesToRestoreAfterBuyNow(cart, D), []);
  const sameProductOtherSize = buildBuyNowItem({ productId: 'A', name: 'A', maker: 'm', image: '', sizeLabel: '1kg', unitPrice: 1, quantity: 1 });
  assert.deepEqual(cartLinesToRestoreAfterBuyNow(cart, sameProductOtherSize), []);
  const sameLine = buildBuyNowItem({ productId: 'B', name: 'B', maker: 'm', image: '', sizeLabel: '250g', unitPrice: 1, quantity: 2 });
  assert.deepEqual(cartLinesToRestoreAfterBuyNow(cart, sameLine).map((l) => l.productId), ['B']);
  assert.deepEqual(cartLinesToRestoreAfterBuyNow(cart, null), []);
});

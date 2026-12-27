import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney, priceWarning, sizeCost, suggestedPrice } from './newBatchPricingRules';
import { sheetLayout } from './newSheetLayoutRules';

test('each size carries its share of the batch cost by weight plus its own packing', () => {
  assert.deepEqual(sizeCost(3600, 20, 250, 12), { sharedPerJar: 45, packingPerJar: 12, costPerJar: 57 });
  assert.equal(sizeCost(3600, 20, 500, 18).costPerJar, 108);
  assert.equal(sizeCost(3600, 20, 1000, 25).costPerJar, 205);
  assert.equal(sizeCost(3600, 0, 250, 12).sharedPerJar, 0);
});
test('suggested price keeps the margin and below-cost prices are flagged', () => {
  assert.equal(suggestedPrice(57, 40), 95);
  assert.equal(suggestedPrice(0, 40), null);
  assert.equal(priceWarning(57, 50).belowCost, true);
  assert.equal(priceWarning(57, 95).margin, 40);
  assert.equal(parseMoney(''), 0);
  assert.equal(parseMoney('12,5'), 12.5);
  assert.equal(parseMoney('-1'), null);
});
test('the picker is a bottom sheet on phones and a dialog on wide screens, never wider than the app column', () => {
  assert.deepEqual(sheetLayout(360, 640), { dialog: false, width: 344, maxHeight: 563 });
  assert.equal(sheetLayout(700, 900).width, 444);
  assert.equal(sheetLayout(768, 1024).dialog, true);
  assert.equal(sheetLayout(1440, 900).width, 440);
});

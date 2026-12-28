import test from 'node:test';
import assert from 'node:assert/strict';
import { nextReplacementStep, productNameFromLabel, returnStatusLabel, uploadedReturnImage } from './newReturnRules';
import { findExistingReturnTicketForOrder } from './newReturnTicketNavigation';

test('the pack size is not part of the product name sent to the database', () => {
  assert.equal(productNameFromLabel('Andhra Avakaya · 500 g'), 'Andhra Avakaya');
  assert.equal(productNameFromLabel('Gongura Pickle'), 'Gongura Pickle');
});

test('only the customer\'s own uploaded photo is attached', () => {
  const ok = 'https://x.supabase.co/storage/v1/object/sign/customer-uploads/u1/returns/a.jpg?token=t';
  assert.equal(uploadedReturnImage(ok), ok);
  for (const bad of ['andhra-avakaya', 'blob:https://site/1', 'https://images.example.com/a.jpg', null]) assert.equal(uploadedReturnImage(bad), null);
});

test('replacement is complete only after delivery', () => {
  const base = { id: 'R', status: 'APPROVED', resolution: 'REPLACEMENT' as const };
  assert.equal(nextReplacementStep({ ...base, replacementStatus: 'PREPARING' }), 'DISPATCHED');
  assert.equal(nextReplacementStep({ ...base, replacementStatus: 'DISPATCHED' }), 'DELIVERED');
  assert.equal(nextReplacementStep({ ...base, status: 'COMPLETED', replacementStatus: 'DELIVERED' }), null);
  assert.equal(returnStatusLabel({ ...base, replacementStatus: 'DISPATCHED' }), 'Replacement dispatched');
  assert.equal(returnStatusLabel({ id: 'R', status: 'APPROVED' }), 'Approved · refund to be settled');
});

test('a return is found by product whatever pack size is shown, and a rejected one does not block a new one', () => {
  const order = { id: 'o1', orderNumber: 'MIP-1' };
  const ticket = { id: 'R1', orderId: 'o1', productName: 'Andhra Avakaya', reason: 'Damaged jar', notes: '', status: 'UNDER REVIEW' as const, createdAt: '' };
  assert.equal(findExistingReturnTicketForOrder([ticket], order, 'Andhra Avakaya · 500 g')?.id, 'R1');
  assert.equal(findExistingReturnTicketForOrder([{ ...ticket, status: 'REJECTED' }], order, 'Andhra Avakaya · 500 g'), undefined);
});

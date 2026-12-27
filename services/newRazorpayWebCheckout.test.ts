import assert from 'node:assert/strict';
import test from 'node:test';
import { openRazorpayMobileCheckout } from './newRazorpayMobileSdk';
import type { RazorpaySdkOptionsPayload } from './newRazorpayCheckoutContract';

const OPTIONS: RazorpaySdkOptionsPayload = {
  key: 'rzp_test_x', amount: 8100, currency: 'INR', order_id: 'order_1', name: 'n', description: 'd', prefill: {}, theme: { color: '#000' },
};
const FAILURE = { error: { code: 'BAD_REQUEST_ERROR', description: 'Please use another method' } };
const SUCCESS = { razorpay_payment_id: 'pay_2', razorpay_order_id: 'order_1', razorpay_signature: 'sig' };

/** Fake checkout.js: `script` plays Razorpay's events against the options and listeners the app registered. */
async function run(script: (o: any, fire: (event: string, payload: any) => void) => void) {
  const g = globalThis as any;
  const saved = { window: g.window, document: g.document };
  g.document = {};
  g.window = {
    Razorpay: class {
      private listeners: Record<string, (p: any) => void> = {};
      constructor(private o: any) {}
      on(event: string, cb: (p: any) => void) { this.listeners[event] = cb; }
      open() { script(this.o, (event, payload) => this.listeners[event]?.(payload)); }
    },
  };
  try {
    return await openRazorpayMobileCheckout(OPTIONS);
  } finally {
    g.window = saved.window;
    g.document = saved.document;
  }
}

test('a failed attempt followed by a successful retry in the same Checkout window returns the signed success', async () => {
  const result = await run((o, fire) => {
    fire('payment.failed', FAILURE);
    o.handler(SUCCESS);
  });
  assert.deepEqual(result, { status: 'success', razorpayPaymentId: 'pay_2', razorpayOrderId: 'order_1', razorpaySignature: 'sig' });
});

test('a failed attempt is reported as failed, with its reason, only when the window is closed', async () => {
  const result = await run((o, fire) => {
    fire('payment.failed', FAILURE);
    o.modal.ondismiss();
  });
  assert.equal(result.status, 'failed');
  assert.match((result as { message: string }).message, /another method/);
});

test('closing Checkout without any attempt is a cancellation', async () => {
  assert.equal((await run((o) => o.modal.ondismiss())).status, 'cancelled');
});

test('a success without a signature is never reported as success', async () => {
  assert.equal((await run((o) => o.handler({ razorpay_payment_id: 'pay_2' }))).status, 'failed');
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { addIsLocked, badgeShouldPop, canTweenNumber, cartGrew, freshIds, isAlertColour, isNearEnd, MOTION, pressScaleFor, splitNumberText, toastToneFor, tweenNumberText } from './newMotionRules';

const ROOT = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('timing', () => {
  it('keeps every interaction short: nothing decorative reaches half a second', () => {
    for (const k of ['press', 'release', 'colour', 'quick', 'base', 'reveal', 'page', 'count', 'fly'] as const) assert.ok(MOTION[k] < 450, k);
    assert.ok(MOTION.press <= 120);
  });
});

describe('press feedback', () => {
  it('moves every size by a similar small amount', () => {
    assert.equal(pressScaleFor(40, 40, 390, 844), 0.92);
    assert.equal(pressScaleFor(160, 48, 390, 844), 0.963);
    assert.equal(pressScaleFor(360, 90, 390, 844), 0.983);
  });
  it('never scales a backdrop, a full-screen area or an element without a size', () => {
    assert.equal(pressScaleFor(390, 844, 390, 844), 1);
    assert.equal(pressScaleFor(390, 500, 390, 844), 1);
    assert.equal(pressScaleFor(0, 40, 390, 844), 1);
  });
});

describe('numbers that count', () => {
  it('splits money, weights and plain numbers', () => {
    assert.deepEqual(splitNumberText('₹1,240.50'), { prefix: '₹', value: 1240.5, suffix: '', decimals: 2, grouped: true });
    assert.deepEqual(splitNumberText('12 kg'), { prefix: '', value: 12, suffix: ' kg', decimals: 0, grouped: false });
    assert.equal(splitNumberText('—'), null);
    assert.equal(splitNumberText('26 Dec 2026'), null);
  });
  it('ends on exactly the real text and stays between the two values on the way', () => {
    assert.equal(tweenNumberText('₹240', '₹1,480', 1), '₹1,480');
    assert.equal(tweenNumberText('₹240', '₹1,480', 0.5), '₹860');
    assert.equal(tweenNumberText('Rs. 10.00', 'Rs. 20.00', 0.25), 'Rs. 12.50');
    for (let p = 0; p <= 1; p += 0.05) {
      const v = splitNumberText(tweenNumberText('12 kg', '40 kg', p))!.value;
      assert.ok(v >= 12 && v <= 40);
    }
  });
  it('does not count between different kinds of figures', () => {
    assert.equal(canTweenNumber('—', '₹240'), false);
    assert.equal(canTweenNumber('900 g', '1 kg'), false);
    assert.equal(tweenNumberText('900 g', '1 kg', 0.3), '1 kg');
  });
});

describe('only new things animate', () => {
  it('treats the first load as history', () => assert.deepEqual(freshIds(null, ['a', 'b']), []));
  it('reports each arrival once', () => {
    const seen = new Set(['a', 'b']);
    assert.deepEqual(freshIds(seen, ['c', 'a', 'b']), ['c']);
    seen.add('c');
    assert.deepEqual(freshIds(seen, ['c', 'a', 'b']), []);
  });
  it('an opened but empty list still animates its first arrival', () => assert.deepEqual(freshIds(new Set(), ['a']), ['a']));
  it('older chat messages loaded above the known ones are not new', () => {
    assert.deepEqual(freshIds(new Set(['m5', 'm6']), ['m1', 'm2', 'm5', 'm6', 'm7'], true), ['m7']);
  });
  it('a badge pops only when it goes up', () => {
    assert.equal(badgeShouldPop(null, 4), false);
    assert.equal(badgeShouldPop(4, 5), true);
    assert.equal(badgeShouldPop(5, 4), false);
    assert.equal(badgeShouldPop(4, 4), false);
  });
});

describe('add to cart', () => {
  it('counts quick repeated taps once', () => {
    assert.equal(addIsLocked(0, 1000), false);
    assert.equal(addIsLocked(1000, 1200), true);
    assert.equal(addIsLocked(1000, 1000 + MOTION.addLock), false);
  });
  it('confirms only when the cart grew', () => {
    assert.equal(cartGrew(2, 3), true);
    assert.equal(cartGrew(2, 2), false);
  });
});

describe('message tone', () => {
  it('a failure never gets the success tone', () => {
    for (const m of [
      'Payment verification failed. Order was NOT marked paid.', 'Payment was not verified. The order is still unpaid.', 'Unable to send message. Tap retry to try again.',
      'Could not create the order.', 'Mango Pickle is currently Out of Stock and cannot be added to cart.', 'Only 3 released jar(s) available for Mango (250 g).',
      'Cannot exceed 4 released jar(s) in stock.', 'Attachment upload failed.', 'Saved, but the minimum order quantity was not stored: x', 'Invalid verification code', 'Storage capacity must be a positive number.',
      'new row violates row-level security policy',
    ]) assert.notEqual(toastToneFor(m), 'success', m);
    assert.equal(toastToneFor('Payment verification failed. Order was NOT marked paid.'), 'error');
  });
  it('a cancelled payment is information, not success and not an error', () => {
    assert.equal(toastToneFor('Payment cancelled. You were not charged.'), 'info');
    assert.equal(toastToneFor('Order #12 cancelled'), 'info');
  });
  it('finished work gets the success tone', () => {
    for (const m of ['Mango Pickle added to cart', 'Saved to wishlist', 'Payment verified by Razorpay for PO-1. The supplier can now dispatch.', 'Quotation accepted.', 'Stock updated for Chilli.', 'Welcome back, Asha', 'Delivery address updated', 'Purchase Order #1 created successfully!'])
      assert.equal(toastToneFor(m), 'success', m);
  });
  it('a request for input is information', () => {
    for (const m of ['Enter the ingredient name.', 'Please enter Address Line 1', 'Select a purchase order to receive.', 'Email verification pending — check your inbox and tap again'])
      assert.equal(toastToneFor(m), 'info', m);
  });
});

describe('form and chat helpers', () => {
  it('recognises an error border', () => {
    assert.equal(isAlertColour('#9A2A12'), true);
    assert.equal(isAlertColour('rgb(192, 57, 43)'), true);
    assert.equal(isAlertColour('#BFE3B2'), false);
    assert.equal(isAlertColour(undefined), false);
  });
  it('knows when the reader is at the newest message', () => {
    assert.equal(isNearEnd(900, 600, 1500), true);
    assert.equal(isNearEnd(100, 600, 1500), false);
  });
});

describe('guards', () => {
  it('the bottom navigation is outside the motion layer in every role layout', () => {
    for (const r of ['customer', 'supplier', 'shop-owner', 'manufacturer'])
      assert.match(read(`app/${r}/_layout.tsx`), /<NewMotionStill><NewRoleNavigationOverlay role="[a-z_]+" \/><\/NewMotionStill>/, r);
  });
  it('the bottom navigation files import nothing from the motion layer', () => {
    for (const f of ['newFloatingExpandableNavigation', 'newRoleNavigationOverlay']) assert.doesNotMatch(read(`components/navigation/${f}.tsx`), /motion/i);
  });
  it('a dialog card that only stops taps gives no press feedback', () => {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.tsx') ? [path.join(d, e.name)] : []));
    const bad = [...walk(path.join(ROOT, 'app')), ...walk(path.join(ROOT, 'components'))].filter((f) => /<Pressable(?:(?!<\/?[A-Z])[\s\S])*?onPress=\{\(e\) => e\.stopPropagation\(\)\}/.test(fs.readFileSync(f, 'utf8')));
    assert.deepEqual(bad.map((f) => path.relative(ROOT, f)), []);
  });
});

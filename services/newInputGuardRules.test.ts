import { describe, expect, test } from 'bun:test';
import { guardedMaxLength, guardInput } from './newInputGuardRules';

describe('input guard', () => {
  test('number fields refuse letters and exponents, keep partial decimals', () => {
    const p = { keyboardType: 'numeric' };
    for (const ok of ['', '12', '12.', '.5', '1,200', '-']) expect(guardInput(p, ok)).toBe(ok);
    for (const bad of ['1e5', '12a', '1.2.3', 'Infinity']) expect(guardInput(p, bad)).toBeNull();
  });
  test('phone fields', () => {
    expect(guardInput({ keyboardType: 'phone-pad' }, '+91 98765-43210')).toBe('+91 98765-43210');
    expect(guardInput({ keyboardType: 'phone-pad' }, '98a')).toBeNull();
  });
  test('text keeps Indian scripts, punctuation and new lines', () => {
    const s = 'మామిడి — "extra" <hot>\n₹250';
    expect(guardInput({ multiline: true }, s)).toBe(s);
    expect(guardInput({}, 'a\u0007b')).toBe('ab');
  });
  test('length defaults, explicit limits win, passwords are never cut', () => {
    expect(guardedMaxLength({})).toBe(300);
    expect(guardedMaxLength({ multiline: true })).toBe(2000);
    expect(guardedMaxLength({ keyboardType: 'email-address' })).toBe(254);
    expect(guardedMaxLength({ maxLength: 4000, multiline: true })).toBe(4000);
    expect(guardedMaxLength({ secureTextEntry: true })).toBeUndefined();
  });
});

/**
 * Baseline rules applied to every text field by the shared TextInput wrapper.
 * Forms still validate meaning (required, ranges, formats) when they submit.
 */
import { LIMITS, stripUnsafeChars } from './newValidationRules';

export type InputGuardProps = {
  keyboardType?: string;
  inputMode?: string;
  multiline?: boolean;
  secureTextEntry?: boolean;
  maxLength?: number;
  autoComplete?: string;
};

type Kind = 'number' | 'phone' | 'email' | 'password' | 'multiline' | 'text';

function kindOf(p: InputGuardProps): Kind {
  const kb = p.keyboardType ?? p.inputMode ?? '';
  if (p.secureTextEntry || /password/.test(p.autoComplete ?? '')) return 'password';
  if (/^(numeric|number-pad|decimal-pad|decimal)$/.test(kb)) return 'number';
  if (kb === 'phone-pad' || kb === 'tel') return 'phone';
  if (kb === 'email-address' || kb === 'email') return 'email';
  return p.multiline ? 'multiline' : 'text';
}

/** Undefined means no cap: passwords are never cut short silently, their validator reports the length. */
export function guardedMaxLength(p: InputGuardProps): number | undefined {
  if (p.maxLength !== undefined) return p.maxLength;
  const byKind: Record<Kind, number | undefined> = {
    number: LIMITS.number,
    phone: LIMITS.phone,
    email: LIMITS.email,
    password: undefined,
    multiline: LIMITS.longText,
    text: 300,
  };
  return byKind[kindOf(p)];
}

/** The text to pass on, or null to refuse the edit and keep what was there. */
export function guardInput(p: InputGuardProps, next: string): string | null {
  const kind = kindOf(p);
  if (kind === 'password') return next;
  const text = stripUnsafeChars(next);
  // Refused rather than stripped, so "1e5" can never silently become "15".
  if (kind === 'number') return /^-?[\d,]*\.?\d*$/.test(text) ? text : null;
  if (kind === 'phone') return /^\+?[\d\s()-]*$/.test(text) ? text : null;
  return text;
}

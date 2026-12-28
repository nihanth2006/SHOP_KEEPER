/**
 * Shared input rules for every role. Pure functions: each validator returns an
 * error message, or null when the value is acceptable. Format checks only; a
 * well-formed GSTIN/PAN/FSSAI number is not proof that it is genuine.
 */

export const LIMITS = {
  name: 120,
  shortText: 200,
  longText: 2000,
  chat: 4000,
  search: 100,
  email: 254,
  phone: 16,
  number: 15,
  passwordMin: 8,
  passwordMaxBytes: 72,
} as const;

// C0 controls (except tab/newline/CR), DEL, C1 controls and bidi overrides.
// ZWJ/ZWNJ are kept: Indian scripts need them.
const UNSAFE_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

export function stripUnsafeChars(value: string): string {
  return value.replace(UNSAFE_CHARS, '');
}

export function cleanText(value: string): string {
  return stripUnsafeChars(value ?? '').trim();
}

const HTML_TAG = /<\/?[a-z!][^>]*>/i;

export function validateRequired(value: string, label = 'This field'): string | null {
  return cleanText(value) ? null : `${label} is required.`;
}

export function validateText(
  value: string,
  opts: { label?: string; required?: boolean; min?: number; max?: number } = {}
): string | null {
  const { label = 'This field', required = true, min = 1, max = LIMITS.shortText } = opts;
  const text = cleanText(value);
  if (!text) return required ? `${label} is required.` : null;
  if (text.length < min) return `${label} must be at least ${min} characters.`;
  if (text.length > max) return `${label} must be ${max} characters or fewer.`;
  if (HTML_TAG.test(text)) return `${label} cannot contain HTML or script tags.`;
  return null;
}

/** Person, business, product or category name. Any script, initials and punctuation are allowed. */
export function validateName(value: string, label = 'Name', required = true): string | null {
  const err = validateText(value, { label, required, min: 2, max: LIMITS.name });
  if (err || !cleanText(value)) return err;
  return /\p{L}/u.test(value) ? null : `${label} must contain letters.`;
}

export function normalizeEmail(value: string): string {
  return cleanText(value).toLowerCase();
}

const EMAIL = /^[^\s@<>()[\],;:\\"]+@[a-z0-9\u00a1-\uffff](?:[a-z0-9\u00a1-\uffff-]*[a-z0-9\u00a1-\uffff])?(?:\.[a-z0-9\u00a1-\uffff](?:[a-z0-9\u00a1-\uffff-]*[a-z0-9\u00a1-\uffff])?)+$/i;

export function validateEmail(value: string, required = true): string | null {
  const email = normalizeEmail(value);
  if (!email) return required ? 'Email address is required.' : null;
  if (email.length > LIMITS.email) return 'Email address is too long.';
  return EMAIL.test(email) && !email.includes('..') ? null : 'Enter a valid email address.';
}

/** Indian mobile to its 10 digits (accepts +91, 91 or 0 prefixes, spaces and hyphens). Null if invalid. */
export function normalizeIndianMobile(value: string): string | null {
  const raw = cleanText(value).replace(/[\s()-]/g, '');
  const match = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(raw);
  return match ? match[1] : null;
}

export function validateMobile(value: string, required = true): string | null {
  if (!cleanText(value)) return required ? 'Mobile number is required.' : null;
  return normalizeIndianMobile(value) ? null : 'Enter a valid 10-digit Indian mobile number.';
}

export function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** For setting a new password. Sign-in only checks that something was typed. */
export function validateNewPassword(value: string): string | null {
  if (!value) return 'Password is required.';
  if (!value.trim()) return 'Password cannot be only spaces.';
  if (value.length < LIMITS.passwordMin) return `Password must be at least ${LIMITS.passwordMin} characters.`;
  if (utf8Length(value) > LIMITS.passwordMaxBytes) return 'Password is too long (72 characters at most).';
  return null;
}

export function validatePasswordConfirmation(password: string, confirm: string): string | null {
  if (!confirm) return 'Confirm your password.';
  return password === confirm ? null : 'Passwords do not match.';
}

export function validatePin(value: string, required = true): string | null {
  const pin = cleanText(value);
  if (!pin) return required ? 'PIN code is required.' : null;
  return /^[1-9]\d{5}$/.test(pin) ? null : 'Enter a valid 6-digit Indian PIN code.';
}

function validatePattern(value: string, pattern: RegExp, message: string, label: string, required: boolean): string | null {
  const code = cleanText(value).toUpperCase();
  if (!code) return required ? `${label} is required.` : null;
  return pattern.test(code) ? null : message;
}

export const validateGstin = (v: string, required = true) =>
  validatePattern(v, /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Enter a valid 15-character GSTIN.', 'GSTIN', required);

export const validatePan = (v: string, required = true) =>
  validatePattern(v, /^[A-Z]{5}\d{4}[A-Z]$/, 'Enter a valid 10-character PAN.', 'PAN', required);

export const validateFssai = (v: string, required = true) =>
  validatePattern(v, /^\d{14}$/, 'Enter a valid 14-digit FSSAI number.', 'FSSAI number', required);

export const validateIfsc = (v: string, required = true) =>
  validatePattern(v, /^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid 11-character IFSC code.', 'IFSC code', required);

/** Strict number parsing: no "1e5", "12abc", "Infinity" or empty strings. */
export function parseStrictNumber(value: string | number): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = cleanText(value).replace(/,/g, '');
  if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function validateNumber(
  value: string | number,
  opts: {
    label?: string;
    required?: boolean;
    min?: number;
    max?: number;
    positive?: boolean;
    integer?: boolean;
    decimals?: number;
  } = {}
): string | null {
  const { label = 'Value', required = true, min, max = 1e9, positive, integer, decimals } = opts;
  if (typeof value === 'string' && !cleanText(value)) return required ? `${label} is required.` : null;
  const n = parseStrictNumber(value);
  if (n === null) return `${label} must be a number.`;
  if (positive && n <= 0) return `${label} must be greater than zero.`;
  if (integer && !Number.isInteger(n)) return `${label} must be a whole number.`;
  const floor = min ?? 0;
  if (n < floor) return floor === 0 ? `${label} cannot be negative.` : `${label} must be at least ${floor}.`;
  if (n > max) return `${label} cannot be more than ${max}.`;
  if (decimals !== undefined && Math.abs(Math.round(n * 10 ** decimals) - n * 10 ** decimals) > 1e-6) {
    return `${label} can have at most ${decimals} decimal places.`;
  }
  return null;
}

/** Rupees with paise. */
export const validatePrice = (v: string | number, label = 'Price', required = true) =>
  validateNumber(v, { label, required, positive: true, decimals: 2, max: 10_000_000 });

/** A charge or cost that may be zero. */
export const validateCharge = (v: string | number, label = 'Charge', required = true) =>
  validateNumber(v, { label, required, decimals: 2, max: 10_000_000 });

/** Packets, jars, units: whole numbers above zero. */
export const validateCount = (v: string | number, label = 'Quantity', max = 100_000) =>
  validateNumber(v, { label, positive: true, integer: true, max });

export const validateWeight = (v: string | number, label = 'Weight') =>
  validateNumber(v, { label, positive: true, decimals: 3, max: 1_000_000 });

export const validatePercent = (v: string | number, label = 'Percentage', required = true) =>
  validateNumber(v, { label, required, max: 100, decimals: 2 });

/** YYYY-MM-DD that exists on the calendar. Returns the UTC time value, or null. */
export function parseIsoDate(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanText(value));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const check = new Date(t);
  return check.getUTCFullYear() === y && check.getUTCMonth() === mo - 1 && check.getUTCDate() === d ? t : null;
}

export function validateDate(value: string, label = 'Date', required = true): string | null {
  if (!cleanText(value)) return required ? `${label} is required.` : null;
  return parseIsoDate(value) === null ? `${label} must be a real date (YYYY-MM-DD).` : null;
}

/** `end` may not be earlier than `start`. */
export function validateDateOrder(start: string, end: string, startLabel: string, endLabel: string): string | null {
  const s = parseIsoDate(start);
  const e = parseIsoDate(end);
  if (s === null || e === null) return null;
  return e < s ? `${endLabel} cannot be before ${startLabel}.` : null;
}

export const UPLOAD_TYPES = {
  image: ['image/jpeg', 'image/png', 'image/webp'],
  document: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
} as const;

const EXTENSIONS: Record<string, string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'application/pdf': ['pdf'],
};

/** The real type, read from the first bytes. */
export function sniffMime(bytes: Uint8Array): string | null {
  const starts = (sig: number[], at = 0) => sig.every((b, i) => bytes[at + i] === b);
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (starts([0x25, 0x50, 0x44, 0x46])) return 'application/pdf';
  return null;
}

export function validateUpload(file: {
  name?: string | null;
  mimeType?: string | null;
  size?: number | null;
  bytes?: Uint8Array | null;
  allowed: readonly string[];
  maxMb: number;
}): string | null {
  const size = file.bytes?.length ?? file.size;
  if (size !== undefined && size !== null) {
    if (size <= 0) return 'The file is empty.';
    if (size > file.maxMb * 1024 * 1024) return `The file must be ${file.maxMb} MB or smaller.`;
  }
  const typeError = `Choose a ${file.allowed.includes('application/pdf') ? 'JPG, PNG, WebP or PDF' : 'JPG, PNG or WebP'} file.`;
  const declared = (file.mimeType ?? '').toLowerCase().replace('image/jpg', 'image/jpeg');
  const actual = file.bytes ? sniffMime(file.bytes) : declared;
  if (!actual || !file.allowed.includes(actual)) return typeError;
  if (file.bytes && declared && declared !== actual) return 'The file contents do not match its type.';
  const ext = /\.([a-z0-9]+)$/i.exec(file.name ?? '')?.[1]?.toLowerCase();
  if (ext && !EXTENSIONS[actual]?.includes(ext)) return typeError;
  return null;
}

/** A storage object name with no path parts or odd characters. */
export function safeFileName(name: string): string {
  const base = cleanText(name).split(/[\\/]/).pop() ?? '';
  const safe = base.replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^\.+/, '').slice(-100);
  return safe || 'file';
}

/** First failing check, in order. */
export function firstError(...results: (string | null)[]): string | null {
  return results.find((r) => r !== null) ?? null;
}

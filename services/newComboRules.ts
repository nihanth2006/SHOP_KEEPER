// Combo offers: shared types and the arithmetic the screens show. The server (new_combo_offers_live / new_mfg_combo_upsert) is the authority.
import type { CartItem } from '@/types';
import type { CartAvailabilityValidationResult } from '@/services/newOutOfStockRules';

export interface ComboItem { productId: string; name: string; image: string; sizeLabel: string; quantity: number; unitPrice: number; grams: number; available: number }
export type ComboStatus = 'PUBLISHED' | 'HIDDEN' | 'SCHEDULED' | 'EXPIRED';
export interface ComboOffer {
  id: string; title: string; description: string; image: string; ownImage?: string; sizeLabel: string; offerPrice: number; originalPrice: number; savings: number;
  discountPct: number; totalJars: number; totalGrams: number; maxSets: number; available: boolean; valid: boolean; isActive: boolean;
  startsOn: string | null; endsOn: string | null; status: ComboStatus; items: ComboItem[];
}
export const COMBO_CART_MAKER = 'PicklePro Combo Offers';
export const MAX_SETS_PER_LINE = 20;

export const isComboId = (id: string) => id.startsWith('combo-');

export function comboCartItem(o: ComboOffer, quantity = 1): CartItem {
  return { productId: o.id, name: o.title, maker: COMBO_CART_MAKER, sizeLabel: o.sizeLabel, unitPrice: o.offerPrice, quantity, image: o.image };
}
/** A renamed or re-pictured combo shows its current name and image on the line already in the cart (price is handled by re-pricing). */
export function refreshComboLines(cart: CartItem[], offers: ComboOffer[]): CartItem[] {
  let changed = false;
  const next = cart.map((line) => {
    const o = offers.find((x) => x.id === line.productId);
    if (!o || (o.title === line.name && o.image === line.image)) return line;
    changed = true;
    return { ...line, name: o.title, image: o.image };
  });
  return changed ? next : cart;
}

/** Lets the existing cart re-pricing treat a combo like a product with one size. */
export const comboPriceRows = (offers: ComboOffer[]) => offers.map((o) => ({ id: o.id, sizes: [{ label: o.sizeLabel, grams: o.totalGrams, price: o.offerPrice }] }));

export const comboItemLine = (i: Pick<ComboItem, 'name' | 'sizeLabel' | 'quantity'>) => `${i.name} – ${i.sizeLabel}${i.quantity > 1 ? ` × ${i.quantity}` : ''}`;

export function comboTotals(lines: Array<{ unitPrice: number; quantity: number }>, offerPrice: number) {
  const original = lines.reduce((t, l) => t + l.unitPrice * l.quantity, 0);
  const jars = lines.reduce((t, l) => t + l.quantity, 0);
  const savings = offerPrice > 0 ? Math.max(0, original - offerPrice) : 0;
  return { original, jars, savings, discountPct: original > 0 && savings > 0 ? Math.round((savings / original) * 100) : 0 };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (s: string) => DATE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export function validDate(s: string): boolean { try { return realDate(s); } catch { return false; } }

/** First problem with a combo form, or null when it can be sent to the server. */
export function comboFormProblem(f: { title: string; price: string; startsOn: string; endsOn: string }, lines: Array<{ unitPrice: number; quantity: number }>): string | null {
  if (f.title.trim().length < 3) return 'Give the combo a name (at least 3 characters).';
  if (lines.length === 0 || lines.reduce((t, l) => t + l.quantity, 0) < 2) return 'Add at least two jars.';
  if (!/^\d+$/.test(f.price) || Number(f.price) <= 0) return 'Enter the combo selling price in whole rupees.';
  const { original } = comboTotals(lines, Number(f.price));
  if (Number(f.price) >= original) return `The combo price must be lower than ₹${original}, the price of the jars bought separately.`;
  if (f.startsOn && !validDate(f.startsOn)) return 'Write the start date as YYYY-MM-DD.';
  if (f.endsOn && !validDate(f.endsOn)) return 'Write the end date as YYYY-MM-DD.';
  if (f.startsOn && f.endsOn && f.endsOn < f.startsOn) return 'The end date is before the start date.';
  return null;
}

/** Why a combo line cannot be bought right now, or null. */
export function comboLineProblem(line: { productId: string; quantity: number }, offers: ComboOffer[]): string | null {
  const o = offers.find((x) => x.id === line.productId);
  if (!o) return 'This combo offer is no longer available';
  if (!o.available) return 'Out of stock';
  return line.quantity > o.maxSets ? `Only ${o.maxSets} of this combo available` : null;
}

/** Adds combo problems to the product availability result. Skipped until the offers have been loaded. */
export function withComboProblems(result: CartAvailabilityValidationResult, cart: CartItem[], offers: ComboOffer[] | null): CartAvailabilityValidationResult {
  if (!offers) return result;
  const extra = cart.filter((c) => isComboId(c.productId) && !result.unavailableItems.some((u) => u.productId === c.productId))
    .flatMap((c) => { const reason = comboLineProblem(c, offers); return reason ? [{ productId: c.productId, name: c.name, sizeLabel: c.sizeLabel, reason }] : []; });
  if (extra.length === 0) return result;
  const unavailableItems = [...result.unavailableItems, ...extra];
  return { valid: false, unavailableItems, summaryMessage: `${extra[0].name}: ${extra[0].reason}. Remove it or lower its quantity to proceed.` };
}

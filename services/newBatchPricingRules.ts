// Preview arithmetic for batch pricing. new_batch_pricing_save is the authority; this mirrors its rule so the screen can show figures while typing.
import { marginOf, sellingPrice } from '@/services/newPricingMath';

export const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** A money field: blank is 0, anything that is not a non-negative number is null. */
export function parseMoney(raw: string | undefined): number | null {
  const t = (raw ?? '').trim().replace(',', '.');
  if (t === '') return 0;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

export interface SizeCost { sharedPerJar: number; packingPerJar: number; costPerJar: number }
/** Shared batch cost is spread by weight over the produced kg; packing is per jar. */
export function sizeCost(sharedTotal: number, producedKg: number, grams: number, packingPerJar: number): SizeCost {
  const sharedPerJar = producedKg > 0 ? round2(((sharedTotal / producedKg) * grams) / 1000) : 0;
  return { sharedPerJar, packingPerJar: round2(packingPerJar), costPerJar: round2(sharedPerJar + packingPerJar) };
}

/** Whole rupees, rounded up so the chosen margin is never undershot. */
export function suggestedPrice(costPerJar: number, marginPct: number): number | null {
  const p = sellingPrice(costPerJar, marginPct);
  return p == null ? null : Math.ceil(round2(p));
}

export function priceWarning(costPerJar: number, price: number): { margin: number | null; belowCost: boolean } {
  return { margin: marginOf(costPerJar, price), belowCost: price > 0 && costPerJar > 0 && price < costPerJar };
}

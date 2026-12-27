import { supabase } from '@/lib/supabase';

export interface PricingSize { grams: number; label: string; currentPrice: number; jars: number; suggestedPackingPerJar: number | null }
export interface SavedPricing {
  savedAt: string; matchesPackaging: boolean; enteredMaterial: number; targetMargin: number | null;
  expenses: Array<{ name: string; amount: number }>; sizes: Array<{ grams: number; price: number; packingPerJar: number }>;
}
export interface BatchPricing {
  batchId: string; batchCode: string; productId: string; productName: string; producedKg: number; finishedKg: number; packed: boolean; published: boolean;
  recordedMaterialCost: number; unpricedLots: number; suggestedExpenses: Array<{ name: string; amount: number }>; sizes: PricingSize[]; saved: SavedPricing | null;
}
export interface SavePricingInput {
  batchId: string; sizes: Array<{ grams: number; price: number; packingPerJar: number }>; otherMaterial: number;
  expenses: Array<{ name: string; amount: number }>; targetMargin: number | null; allowBelowCost: boolean;
}

export class PricingError extends Error { constructor(message: string, public hint?: string) { super(message); } }
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new PricingError('Backend is not configured.');
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    if (error.code === 'PGRST202') throw new PricingError('The server has not been updated for batch pricing yet. Nothing was saved.');
    throw new PricingError(error.message, error.hint);
  }
  return data as T;
}
export const fetchBatchPricing = (batchId: string) => rpc<BatchPricing>('new_batch_pricing_get', { p_batch_id: batchId });
export const saveBatchPricing = (i: SavePricingInput) => rpc<{ ok: boolean; duplicate: boolean }>('new_batch_pricing_save', {
  p_batch_id: i.batchId, p_sizes: i.sizes, p_other_material: i.otherMaterial, p_expenses: i.expenses, p_target_margin: i.targetMargin, p_allow_below_cost: i.allowBelowCost,
});

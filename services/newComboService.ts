import { supabase } from '@/lib/supabase';
import type { ComboOffer } from '@/services/newComboRules';

export class ComboError extends Error {}
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new ComboError('Backend is not configured.');
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new ComboError(error.code === 'PGRST202' ? 'Combo offers are not available on the server yet. Nothing was changed.' : error.message);
  return data as T;
}
/** Published offers inside their dates, with current jar prices and stock. */
export const fetchLiveCombos = () => rpc<ComboOffer[]>('new_combo_offers_live').then((r) => r ?? []);
/** The signed-in manufacturer's own offers, published or not. */
export const fetchMyComboOffers = () => rpc<ComboOffer[]>('new_mfg_combo_list').then((r) => r ?? []);
export interface ComboInput {
  id: string | null; title: string; description: string; offerPrice: number; items: Array<{ productId: string; sizeLabel: string; quantity: number }>;
  image: string | null; startsOn: string | null; endsOn: string | null; publish: boolean;
}
export const saveComboOffer = (c: ComboInput) => rpc<{ id: string; duplicate: boolean }>('new_mfg_combo_upsert', {
  p_combo_id: c.id, p_title: c.title, p_description: c.description, p_offer_price: c.offerPrice, p_items: c.items,
  p_image: c.image, p_starts_on: c.startsOn, p_ends_on: c.endsOn, p_publish: c.publish,
});
export const setComboPublished = (id: string, publish: boolean) => rpc<void>('new_mfg_combo_set_active', { p_combo_id: id, p_active: publish });

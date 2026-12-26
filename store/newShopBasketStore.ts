import { create } from 'zustand';
import { supabase } from '@/lib/supabase';
import { putInBasket, type BasketEntry } from '@/services/newShopFulfilmentRules';

/** The shop owner's request in the making. Memory only: nothing is reserved or sent until the request is submitted. */
interface BasketState { entries: BasketEntry[]; put: (e: BasketEntry) => void; remove: (listingId: string) => void; clear: () => void }
export const useShopBasket = create<BasketState>()((set) => ({
  entries: [],
  put: (e) => set((s) => ({ entries: putInBasket(s.entries, e) })),
  remove: (listingId) => set((s) => ({ entries: s.entries.filter((x) => x.listingId !== listingId) })),
  clear: () => set({ entries: [] }),
}));
// Another person signing in on this device must not find the previous basket.
supabase?.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') useShopBasket.getState().clear(); });

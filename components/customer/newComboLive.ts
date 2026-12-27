import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useAppStore } from '@/store/useAppStore';

/**
 * Keeps the offers current while a combo screen is open: on focus, when a published offer changes, and every 30 seconds
 * (an offer that is unpublished stops being readable, so its removal is not announced).
 */
export function useLiveCombos() {
  const load = useAppStore((s) => s.loadComboOffers);
  useFocusEffect(useCallback(() => {
    void load();
    const timer = setInterval(() => { void load(); }, 30000);
    const channel = supabase?.channel(`combos-${Date.now()}`).on('postgres_changes' as any, { event: '*', schema: 'public', table: 'new_combo_offers' }, () => { void load(); }).subscribe();
    return () => { clearInterval(timer); if (channel) void supabase?.removeChannel(channel); };
  }, [load]));
}

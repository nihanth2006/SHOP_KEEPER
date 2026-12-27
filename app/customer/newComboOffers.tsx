import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Fonts } from '@/constants/theme';
import { TopBar } from '@/components/common/TopBar';
import { Button } from '@/components/common/Button';
import { NewCustomerThemeCanvas } from '@/components/common/newCustomerThemeCanvas';
import { ComboOfferTile } from '@/components/cards/ComboOfferTile';
import { useLiveCombos } from '@/components/customer/newComboLive';
import { useAppStore } from '@/store/useAppStore';

/** Combo offers only: its own page, separate from the Explore catalogue. */
export default function NewComboOffersScreen() {
  const router = useRouter();
  const offers = useAppStore((s) => s.comboOffers);
  const error = useAppStore((s) => s.comboOffersError);
  const load = useAppStore((s) => s.loadComboOffers);
  const [refreshing, setRefreshing] = useState(false);
  useLiveCombos();

  return (
    <NewCustomerThemeCanvas variant="shopping" style={{ flex: 1 }}>
      <TopBar title="Combo Offers" showBack />
      <ScrollView contentContainerStyle={st.scroll} testID="combo-offers-screen"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <Text style={st.lead}>Jars bundled together at one price.</Text>
        {error ? <View style={st.note}><Text style={st.noteText}>{error}</Text><Button title="Try again" compact onPress={() => void load()} /></View> : null}
        {!offers && !error ? <Text style={st.noteText}>Loading combo offers…</Text> : null}
        {offers && offers.length === 0 ? <View style={st.note}><Text style={st.noteTitle}>No combo offers right now</Text><Text style={st.noteText}>New combos appear here as soon as they are published.</Text></View> : null}
        {(offers ?? []).map((o) => (
          <ComboOfferTile key={o.id} offer={o} onOpen={() => router.push({ pathname: '/customer/newComboDetail', params: { id: o.id } } as any)} />
        ))}
      </ScrollView>
    </NewCustomerThemeCanvas>
  );
}

const st = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 60, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' },
  lead: { fontFamily: Fonts.sansMedium, fontSize: 13, color: '#4F6A57' },
  note: { gap: 8, padding: 16, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D5EBCB' },
  noteTitle: { fontFamily: Fonts.serif, fontSize: 17, color: '#173B22' },
  noteText: { fontFamily: Fonts.sans, fontSize: 12.5, color: '#4F6A57', lineHeight: 18 },
});

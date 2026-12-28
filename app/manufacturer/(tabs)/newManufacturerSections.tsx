import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import NewReveal from '@/components/motion/newReveal';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '@/constants/theme';
import { TopBar } from '@/components/common/TopBar';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { fetchManufacturerSections, type ManufacturerSectionsOverview } from '@/services/newManufacturerSectionsService';
import { buildStages, firstStageWithWork, stageView, type StageView } from '@/services/newMfgStages';
import { supabase } from '@/lib/supabase';
import { useAppStore } from '@/store/useAppStore';

/** The four-stage manufacturer workflow (Procurement, Production, QC & Packaging, Finished Goods). Every number is read from Supabase; the screen refreshes itself when the underlying tables change. */
export default function NewManufacturerSectionsScreen() {
  const router = useRouter();
  const manufacturerProfile = useAppStore((s) => s.manufacturerProfile);
  const [overview, setOverview] = useState<ManufacturerSectionsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try { setOverview(await fetchManufacturerSections()); } finally { setLoading(false); setRefreshing(false); }
  }, []);
  useFocusEffect(useCallback(() => { void load(false); }, [load]));

  // Live refresh when the manufacturer's batches, purchase orders or publications change.
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const bump = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { void load(false); }, 400); };
    const ch = client.channel(`mfg-sections-${Date.now()}`)
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'new_production_batches' }, bump)
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'new_purchase_orders' }, bump)
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'new_shipments' }, bump)
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'new_batch_publications' }, bump)
      .subscribe();
    return () => { if (timer) clearTimeout(timer); void client.removeChannel(ch); };
  }, [load]);

  const sections = overview?.sections ?? [];
  const stages = buildStages(sections);
  const next = firstStageWithWork(stages);
  const [open, setOpen] = useState<Record<string, boolean>>({ procurement: true });
  const orgTitle = manufacturerProfile?.companyName || 'Your business';
  const initials = orgTitle.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || 'M';

  return (
    <View style={styles.root} testID="manufacturer-workflow-screen">
      <TopBar showBack avatarText={initials} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={EMERALD} colors={[EMERALD]} />}
      >
        <View style={styles.hero}>
          <Text style={styles.kicker}>WORKFLOW</Text>
          <Text style={styles.title}>Procurement to customer stock</Text>
          <Text style={styles.sub}>Each stage is connected by real data: accepted goods become raw stock, batches consume stock, approved quantity is packed, and you push packed jars to customers.</Text>
        </View>

        {overview?.source === 'unavailable' ? (
          <View style={styles.warn}><Ionicons name="cloud-offline-outline" size={18} color="#075B25" /><Text style={styles.warnText}>Live figures are unavailable right now. Pull down to retry; no counts are shown until they load.</Text></View>
        ) : null}

        {next ? (
          <Pressable onPress={() => setOpen((o) => ({ ...o, [next.id]: true }))} style={({ pressed }) => [styles.nextCard, pressed && styles.pressed]} testID="next-action-card">
            <Ionicons name="arrow-forward-circle" size={26} color="#FFFFFF" />
            <View style={{ flex: 1 }}>
              <Text style={styles.nextKicker}>WAITING FOR YOU</Text>
              <Text style={styles.nextTitle}>Stage {next.number}: {next.title}</Text>
              <Text style={styles.nextSub}>{next.steps.filter((x) => x.needsAction).map((x) => `${x.count} ${x.countLabel}`).join(' · ')}</Text>
            </View>
          </Pressable>
        ) : null}

        {!loading ? (
          <View style={styles.stepper} testID="workflow-stepper">
            {stages.map((st, i) => {
              const view = stageView(stages, st);
              return (
                <View key={st.id} style={styles.stepperItem}>
                  {i > 0 ? <View style={[styles.stepperLine, (view === 'done' || view === 'current') && styles.stepperLineOn]} /> : null}
                  <View style={[styles.node, NODE[view]]}>
                    {view === 'done' ? <Ionicons name="checkmark" size={15} color="#FFFFFF" /> : <Text style={[styles.nodeText, (view === 'current' || view === 'waiting') && styles.onDark]}>{st.number}</Text>}
                  </View>
                  <Text style={[styles.stepperLabel, view === 'current' && styles.stepperLabelOn]} numberOfLines={3}>{st.title}</Text>
                </View>
              );
            })}
          </View>
        ) : null}

        {loading ? <ActivityIndicator color={EMERALD} style={{ marginTop: 24 }} /> : (
          <View style={styles.grid}>
            {stages.map((st) => {
              const isOpen = !!open[st.id];
              const view = stageView(stages, st);
              const dark = view === 'current';
              return (
                <View key={st.id} style={[styles.stage, STAGE[view]]} testID={`stage-${st.id}`}>
                  <Pressable onPress={() => setOpen((o) => ({ ...o, [st.id]: !isOpen }))} style={[styles.stageHead, dark && styles.stageHeadCurrent]} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} accessibilityLabel={`Stage ${st.number}: ${st.title}, ${BADGE[view]}`}>
                    <View style={[styles.numWrap, NODE[view]]}>
                      {view === 'done' ? <Ionicons name="checkmark" size={18} color="#FFFFFF" /> : <Text style={[styles.num, (dark || view === 'waiting') && styles.onDark]}>{st.number}</Text>}
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.badge, dark && styles.badgeCurrent]} testID={`stage-state-${st.id}`}>{BADGE[view]}</Text>
                      <View style={styles.titleRow}><Ionicons name={st.icon as any} size={16} color={dark ? '#FFFFFF' : EMERALD} /><Text style={[styles.cardTitle, dark && styles.onDark, view === 'upcoming' && styles.subdued]} numberOfLines={2}>{st.title}</Text></View>
                      <Text style={[styles.cardDesc, dark && styles.onDarkSoft]}>{st.blurb}</Text>
                      {st.pending > 0 ? <Text style={[styles.cardCount, styles.cardCountAction, dark && styles.onDark]}>{st.pending} waiting for you</Text> : null}
                    </View>
                    <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={dark ? '#FFFFFF' : T.mutedText} />
                  </Pressable>
                  <NewReveal open={isOpen}>{isOpen ? (
                    <View style={styles.steps}>
                      {st.steps.map((step) => (
                        <Pressable key={step.key} onPress={() => router.push(step.route as any)} testID={`step-${st.id}-${step.key}`} style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
                          <Ionicons name={step.icon as any} size={17} color={EMERALD} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.stepTitle}>{step.title}</Text>
                            <Text style={styles.cardDesc}>{step.hint}</Text>
                            {step.count != null ? <Text style={[styles.cardCount, step.needsAction && styles.cardCountAction]}>{step.count} {step.countLabel}</Text> : null}
                          </View>
                          <Ionicons name="chevron-forward" size={16} color={T.mutedText} />
                        </Pressable>
                      ))}
                    </View>
                  ) : null}</NewReveal>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const EMERALD = '#075B25';
const IVORY = '#F1FBEA';
const FRESH = '#087B2E';
const DEEP = '#173B22';

const BADGE: Record<StageView, string> = { current: 'CURRENT STAGE', done: 'DONE FOR NOW', waiting: 'ALSO WAITING', upcoming: 'UPCOMING', idle: 'NOTHING WAITING' };
/** Number circles and card outlines per stage state. */
const NODE = {
  current: { backgroundColor: DEEP, borderColor: '#BFE3B2' },
  done: { backgroundColor: FRESH, borderColor: FRESH },
  waiting: { backgroundColor: EMERALD, borderColor: EMERALD },
  upcoming: { backgroundColor: '#FFFFFF', borderColor: '#C9D8C6' },
  idle: { backgroundColor: '#DDF5D0', borderColor: '#DDF5D0' },
} as const;
const STAGE = {
  current: { borderColor: DEEP, borderWidth: 2 },
  done: { borderColor: '#BFE3B2', backgroundColor: IVORY },
  waiting: { borderColor: FRESH, borderWidth: 1.5 },
  upcoming: { borderColor: '#E3EBE0' },
  idle: { borderColor: '#BFE3B2' },
} as const;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: IVORY },
  scroll: { width: '100%', maxWidth: 980, alignSelf: 'center', paddingHorizontal: 14, paddingTop: 12, paddingBottom: 118, gap: 12 },
  hero: { backgroundColor: DEEP, borderRadius: 22, padding: 18, gap: 6 },
  kicker: { fontFamily: Fonts.sansBold, fontSize: 10, letterSpacing: 1.1, color: '#E8F7DE' },
  title: { fontFamily: Fonts.serif, fontSize: 24, color: '#FFFFFF' },
  sub: { fontFamily: Fonts.sans, fontSize: 12.5, lineHeight: 18, color: '#F1FBEA' },
  warn: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: '#DDF5D0', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#087B2E' },
  warnText: { flex: 1, fontFamily: Fonts.sansMedium, fontSize: 12, color: '#075B25' },
  nextCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: FRESH, borderRadius: 18, padding: 14 },
  nextKicker: { fontFamily: Fonts.sansBold, fontSize: 10, letterSpacing: 1, color: '#DDF5D0' },
  nextTitle: { fontFamily: Fonts.sansBold, fontSize: 15, color: '#FFFFFF' },
  nextSub: { fontFamily: Fonts.sans, fontSize: 12, color: '#DDF5D0' },
  grid: { gap: 12 },
  stepper: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#DDF5D0', borderRadius: 18, paddingVertical: 12, paddingHorizontal: 6 },
  stepperItem: { flex: 1, alignItems: 'center', gap: 4 },
  stepperLine: { position: 'absolute', top: 15, right: '50%', marginRight: 16, left: '-50%', marginLeft: 16, height: 3, borderRadius: 2, backgroundColor: '#C9D8C6' },
  stepperLineOn: { backgroundColor: FRESH },
  node: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  nodeText: { fontFamily: Fonts.sansBold, fontSize: 13, color: '#4F6A57' },
  stepperLabel: { fontFamily: Fonts.sansMedium, fontSize: 10, lineHeight: 13, textAlign: 'center', color: '#4F6A57' },
  stepperLabelOn: { fontFamily: Fonts.sansBold, color: DEEP },
  numWrap: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  num: { fontFamily: Fonts.sansBold, fontSize: 14, color: EMERALD },
  badge: { fontFamily: Fonts.sansBold, fontSize: 9.5, letterSpacing: 0.9, color: FRESH },
  badgeCurrent: { color: '#BFE3B2' },
  onDark: { color: '#FFFFFF' },
  onDarkSoft: { color: '#DDF5D0' },
  subdued: { color: '#4F6A57' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { flex: 1, fontFamily: Fonts.sansBold, fontSize: 14, color: T.deepGreen },
  cardDesc: { fontFamily: Fonts.sans, fontSize: 11.5, color: T.mutedText, lineHeight: 16 },
  cardCount: { fontFamily: Fonts.sansMedium, fontSize: 12, color: T.mutedText },
  cardCountAction: { color: EMERALD, fontFamily: Fonts.sansBold },
  stage: { backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, overflow: 'hidden', shadowColor: '#173B22', shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  stageHead: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  stageHeadCurrent: { backgroundColor: DEEP },
  steps: { borderTopWidth: 1, borderTopColor: '#E7E1D2', paddingHorizontal: 10, paddingVertical: 6 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 4 },
  stepTitle: { fontFamily: Fonts.sansBold, fontSize: 13.5, color: T.deepGreen },
  pressed: { opacity: 0.82 },
});

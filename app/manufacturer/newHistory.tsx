import React, { useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Button } from '@/components/common/Button';
import { Fonts } from '@/constants/theme';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { Card, Chips, Empty, ErrorBox, Field, Loading, MfgPage, Pill, Row, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { buildManufacturerHistory, filterHistory, filterHistoryByOutcome, HISTORY_CATEGORIES, type HistoryCategory, type HistoryItem, type HistoryOutcome } from '@/services/newManufacturerHistory';
import { fetchHistorySources } from '@/services/newMfgHistoryReports';
import { dayKey, inRange } from '@/services/newMfgReportRules';

const PERIODS = [{ value: 'all', label: 'All time' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '365', label: '1 year' }] as const;
const OUTCOMES: { value: 'ALL' | HistoryOutcome; label: string }[] = [{ value: 'ALL', label: 'Any status' }, { value: 'ACCEPTED', label: 'Accepted' }, { value: 'REJECTED', label: 'Rejected' }, { value: 'COMPLETED', label: 'Completed' }];
const SORTS = [{ value: 'new', label: 'Newest first' }, { value: 'old', label: 'Oldest first' }] as const;
const HIDDEN = /(^id$|_id$|^idempotency|phone|address|^new_production_batches$|path|url)/;
const PAGE = 40;

const words = (key: string) => key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
function details(raw: Record<string, unknown>): [string, string][] {
  return Object.entries(raw)
    .filter(([k, v]) => !HIDDEN.test(k) && v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => [words(k), /_at$/.test(k) ? new Date(String(v)).toLocaleString('en-IN') : String(v)]);
}

export default function NewManufacturerHistoryScreen() {
  const router = useRouter();
  const state = useAsyncData(fetchHistorySources);
  const [category, setCategory] = useState<'ALL' | HistoryCategory>('ALL');
  const [outcome, setOutcome] = useState<'ALL' | HistoryOutcome>('ALL');
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['value']>('all');
  const [sort, setSort] = useState<(typeof SORTS)[number]['value']>('new');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);

  const all = useMemo(() => (state.data ? buildManufacturerHistory(state.data.sources) : []), [state.data]);
  const rows = useMemo(() => {
    const from = period === 'all' ? null : dayKey(new Date(Date.now() - (Number(period) - 1) * 86400000));
    const q = search.trim().toLowerCase();
    const list = filterHistoryByOutcome(filterHistory(all, category), outcome)
      .filter((i) => inRange(i.date, from, null) && (!q || `${i.title} ${i.subtitle}`.toLowerCase().includes(q)));
    return sort === 'new' ? list : [...list].reverse();
  }, [all, category, outcome, period, search, sort]);

  const visible = rows.slice(0, shown);
  const orderLink = (i: HistoryItem) => (i.category === 'CUSTOMER_ORDERS'
    ? () => router.push(`/manufacturer/newCustomerOrderDetails?orderId=${encodeURIComponent(i.raw.order_id)}&fulfillmentId=${encodeURIComponent(i.raw.id)}` as any)
    : null);

  return (
    <MfgPage title="History" state={state} testID="mfg-history-screen">
      <Field label="Search" value={search} onChange={setSearch} />
      <Chips options={HISTORY_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))} value={category} onChange={(v) => { setCategory(v); setShown(PAGE); }} />
      <Chips options={OUTCOMES} value={outcome} onChange={setOutcome} />
      <Chips options={PERIODS} value={period} onChange={setPeriod} />
      <Chips options={SORTS} value={sort} onChange={setSort} />

      {state.error ? <ErrorBox message={state.error} onRetry={() => state.reload(true)} /> : null}
      {state.data?.warning ? <ErrorBox message={state.data.warning} onRetry={() => state.reload(true)} /> : null}
      {state.loading && !state.data ? <Loading text="Loading history…" /> : null}
      {state.data && !rows.length ? (
        <Empty icon="archive-outline" title={all.length ? 'Nothing matches these filters' : 'No history yet'} text={all.length ? 'Try another category, status or period.' : 'Orders, procurement and batches appear here as you work.'} />
      ) : null}

      {visible.length ? <Text style={st.count}>{rows.length} record{rows.length === 1 ? '' : 's'}</Text> : null}
      {visible.map((i, index) => {
        const day = dayKey(i.date);
        const header = index === 0 || dayKey(visible[index - 1].date) !== day;
        const isOpen = open === i.id;
        const toOrder = orderLink(i);
        return (
          <View key={i.id} style={{ gap: 8 }}>
            {header ? <Text style={st.day}>{new Date(i.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</Text> : null}
            <View style={st.line}>
              <View style={st.dot} />
              <View style={{ flex: 1 }}>
                <Card>
                  <Pressable onPress={() => setOpen(isOpen ? null : i.id)} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} style={{ gap: 4 }} testID={`history-${i.category}`}>
                    <View style={st.top}>
                      <Text style={st.category}>{HISTORY_CATEGORIES.find((c) => c.key === i.category)?.label}</Text>
                      <Pill label={String(i.status || 'RECORDED').toUpperCase()} />
                    </View>
                    <Text style={st.title}>{i.title}</Text>
                    <View style={st.top}>
                      <Text style={st.sub}>{i.subtitle}</Text>
                      <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={16} color={T.mutedText} />
                    </View>
                  </Pressable>
                  {isOpen ? (
                    <View style={st.details}>
                      {details(i.raw).map(([k, v]) => <Row key={k} label={k} value={v} />)}
                      {toOrder ? <Button title="Open order" compact onPress={toOrder} /> : null}
                    </View>
                  ) : null}
                </Card>
              </View>
            </View>
          </View>
        );
      })}
      {rows.length > shown ? <Button title="Show more" variant="secondary" fullWidth onPress={() => setShown(shown + PAGE)} /> : null}
    </MfgPage>
  );
}

const st = StyleSheet.create({
  count: { fontFamily: Fonts.sansBold, fontSize: 12, color: T.mutedText },
  day: { fontFamily: Fonts.sansBold, fontSize: 13, color: T.deepGreen, marginTop: 6 },
  line: { flexDirection: 'row', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: T.forestGreen, marginTop: 18 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  category: { fontFamily: Fonts.sansBold, fontSize: 10.5, color: T.forestGreen, letterSpacing: 0.6 },
  title: { fontFamily: Fonts.sansBold, fontSize: 14, color: T.deepGreen },
  sub: { flex: 1, fontFamily: Fonts.sans, fontSize: 12, color: T.mutedText },
  details: { borderTopWidth: 1, borderTopColor: '#E3F0DC', paddingTop: 8, marginTop: 8, gap: 4 },
});

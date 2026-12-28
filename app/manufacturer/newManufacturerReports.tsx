import React, { useCallback, useRef, useState } from 'react';
import { Share, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Button } from '@/components/common/Button';
import { Fonts } from '@/constants/theme';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { Card, Chips, Empty, ErrorBox, Field, Grid, Loading, MfgPage, Row, SectionTitle, Stat, money, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { newMfgBackend } from '@/services/newMfgBackendService';
import { newAnalytics } from '@/services/newAnalyticsService';
import { fetchManufacturerOrderRows, summariseOrders } from '@/services/newMfgHistoryReports';
import { dayKey, isDateKey } from '@/services/newMfgReportRules';
import { newRowsToCsv, newSummaryToCsv } from '@/services/newReportExport';

const PRESETS = [{ value: '1', label: 'Today' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: 'year', label: 'This year' }, { value: 'custom', label: 'Custom' }] as const;
type Preset = (typeof PRESETS)[number]['value'];

function presetRange(preset: Preset): [string, string] {
  const today = dayKey(new Date());
  if (preset === 'year') return [`${new Date().getFullYear()}-01-01`, today];
  return [dayKey(new Date(Date.now() - (Number(preset) - 1) * 86400000)), today];
}

const num = (v: unknown) => Number(v) || 0;

function Bars({ data, format = String }: { data: { label: string; value: number }[]; format?: (v: number) => string }) {
  if (!data.some((d) => d.value > 0)) return <Text style={st.muted}>No data in this period.</Text>;
  const max = Math.max(...data.map((d) => d.value));
  return (
    <View style={{ gap: 8 }}>
      {data.map((d) => (
        <View key={d.label} style={{ gap: 3 }}>
          <View style={st.barHead}><Text style={st.barLabel}>{d.label}</Text><Text style={st.barValue}>{format(d.value)}</Text></View>
          <View style={st.track}><View style={[st.fill, { width: `${Math.max(2, (d.value / max) * 100)}%` }]} /></View>
        </View>
      ))}
    </View>
  );
}

async function loadReport(from: string, to: string) {
  const [orders, report, sales] = await Promise.allSettled([fetchManufacturerOrderRows(), newMfgBackend.report(from, to), newAnalytics.manufacturer(from, to)]);
  if (orders.status === 'rejected' && report.status === 'rejected' && sales.status === 'rejected') throw new Error(orders.reason?.message ?? 'Could not load the reports.');
  const value = <V,>(r: PromiseSettledResult<V>) => (r.status === 'fulfilled' ? r.value : null);
  const problem = [orders, report, sales].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
  return {
    orders: orders.status === 'fulfilled' ? summariseOrders(orders.value, from, to) : null,
    report: value(report) as any,
    sales: value(sales) as any,
    warning: problem ? `Some reports are unavailable: ${problem.reason?.message ?? 'load failed'}` : null,
    range: `${from} to ${to}`,
  };
}

export default function NewManufacturerReportsScreen() {
  const [preset, setPreset] = useState<Preset>('30');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState<[string, string]>(() => presetRange('30'));
  const latest = useRef(applied);
  latest.current = applied;
  // If the range changes while loading, load again so an older answer never replaces a newer one.
  const loader = useCallback(async () => {
    for (;;) {
      const range = latest.current;
      const result = await loadReport(range[0], range[1]);
      if (range === latest.current) return result;
    }
  }, []);
  const state = useAsyncData(loader, [applied]);
  const d = state.data?.range === `${applied[0]} to ${applied[1]}` ? state.data : null;
  const o = d?.orders;
  const r = d?.report;
  const sales = d?.sales;
  const customValid = isDateKey(from) && isDateKey(to) && from <= to;

  const pick = (p: Preset) => { setPreset(p); if (p !== 'custom') setApplied(presetRange(p)); };

  const exportCsv = async () => {
    if (!d) return;
    const parts: string[] = [`Report,${d.range}`];
    if (o) parts.push(newSummaryToCsv({ customerOrders: { total: o.total, accepted: o.accepted, rejected: o.rejected, cancelled: o.cancelled, waiting: o.waiting, delivered: o.delivered } }));
    if (r) parts.push(newSummaryToCsv({ purchasing: r.purchasing, receiving: r.receiving, production: r.production, quality: r.quality, sales: r.sales, outlets: r.outlets, stock: r.stock }));
    if (Array.isArray(sales?.productSales)) parts.push(newRowsToCsv(sales.productSales));
    try { await Share.share({ message: parts.join('\r\n'), title: `Manufacturer report ${d.range}` }); } catch { /* user dismissed */ }
  };

  return (
    <MfgPage title="Reports" state={state} testID="mfg-reports-screen">
      <Chips options={PRESETS} value={preset} onChange={pick} />
      {preset === 'custom' ? (
        <Card>
          <Field label="From (YYYY-MM-DD)" value={from} onChange={setFrom} />
          <Field label="To (YYYY-MM-DD)" value={to} onChange={setTo} />
          <Button title="Show report" compact disabled={!customValid} onPress={() => setApplied([from, to])} />
        </Card>
      ) : null}
      <Text style={st.muted}>{applied[0]} to {applied[1]}</Text>

      {state.error ? <ErrorBox message={state.error} onRetry={() => state.reload(true)} /> : null}
      {d?.warning ? <ErrorBox message={d.warning} onRetry={() => state.reload(true)} /> : null}
      {!d && !state.error ? <Loading text="Preparing reports…" /> : null}

      {o ? (
        <>
          <SectionTitle>Customer orders</SectionTitle>
          {o.total ? (
            <>
              <Grid>
                <Stat icon="receipt-outline" label="Total orders" value={o.total} testID="report-orders-total" />
                <Stat icon="checkmark-circle-outline" label="Accepted" value={o.accepted} tone="good" testID="report-orders-accepted" />
                <Stat icon="close-circle-outline" label="Rejected" value={o.rejected} testID="report-orders-rejected" />
                <Stat icon="home-outline" label="Delivered" value={o.delivered} />
              </Grid>
              <Card>
                <Row label="Waiting for your decision" value={o.waiting} />
                <Row label="Cancelled by customer or system" value={o.cancelled} />
              </Card>
              <Card><Text style={st.heading}>Orders by date</Text><Bars data={o.timeline} /></Card>
            </>
          ) : <Empty icon="receipt-outline" title="No customer orders in this period" />}
        </>
      ) : null}

      {sales ? (
        <>
          <SectionTitle>Sales</SectionTitle>
          <Card>
            <Row label="Revenue (excl. rejected and cancelled)" value={money(num(sales.revenue?.total))} bold />
            <Text style={st.heading}>By product</Text>
            <Bars data={(sales.productSales ?? []).slice(0, 8).map((p: any) => ({ label: `${p.productName ?? p.productId} · ${p.units} units`, value: num(p.revenue) }))} format={money} />
            <Text style={st.heading}>By month</Text>
            <Bars data={(sales.revenue?.monthly ?? []).map((m: any) => ({ label: m.month, value: num(m.revenue) }))} format={money} />
          </Card>
        </>
      ) : null}

      {r ? (
        <>
          <SectionTitle>Supplier procurement</SectionTitle>
          <Card>
            <Row label="Purchase orders" value={num(r.purchasing.poCount)} />
            <Row label="Ordered value" value={money(num(r.purchasing.orderedValue))} />
            <Row label="Paid (verified payments)" value={money(num(r.purchasing.paidValue))} />
            <Row label="Goods receipts" value={num(r.receiving.receipts)} />
            <Row label="Accepted / rejected quantity" value={`${num(r.receiving.accepted)} / ${num(r.receiving.rejected)}`} />
            <Text style={st.heading}>By supplier</Text>
            <Bars data={(r.purchasing.bySupplier ?? []).map((s: any) => ({ label: `${s.supplier} (${s.orders})`, value: num(s.value) }))} format={money} />
          </Card>

          <SectionTitle>Production and batches</SectionTitle>
          <Card>
            <Row label="Batches" value={num(r.production.batches)} />
            <Bars data={[{ label: 'Planned kg', value: num(r.production.plannedKg) }, { label: 'Produced kg', value: num(r.production.producedKg) }, { label: 'Wastage kg', value: num(r.production.wastageKg) }]} />
            <Row label="Quality approved / rejected / needs review" value={`${num(r.quality.approved)} / ${num(r.quality.rejected)} / ${num(r.quality.needsReview)}`} />
            <Row label="Sellable jars now" value={num(r.stock.sellableJars)} />
            <Row label="Expired or recalled jars" value={num(r.stock.expiredOrRecalledJars)} />
          </Card>

          <SectionTitle>Shop outlets and verified notebook sales</SectionTitle>
          <Card>
            <Row label="Outlet orders / jars" value={`${num(r.outlets.orders)} / ${num(r.outlets.jars)}`} />
            <Row label="Outlet value" value={money(num(r.outlets.value))} />
            <Row label="Verified sales records" value={num(r.sales.verifiedRecords)} />
            <Row label="Verified revenue" value={money(num(r.sales.verifiedRevenue))} />
          </Card>
        </>
      ) : null}

      {d && (o || r || sales) ? <Button title="Share as CSV" variant="secondary" fullWidth onPress={exportCsv} /> : null}
    </MfgPage>
  );
}

const st = StyleSheet.create({
  muted: { fontFamily: Fonts.sans, fontSize: 12, color: T.mutedText },
  heading: { fontFamily: Fonts.sansBold, fontSize: 13, color: T.deepGreen, marginTop: 6 },
  barHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  barLabel: { flex: 1, fontFamily: Fonts.sans, fontSize: 12, color: T.deepGreen },
  barValue: { fontFamily: Fonts.sansBold, fontSize: 12, color: T.deepGreen },
  track: { height: 9, borderRadius: 5, backgroundColor: '#E3F0DC', overflow: 'hidden' },
  fill: { height: 9, borderRadius: 5, backgroundColor: T.forestGreen },
});

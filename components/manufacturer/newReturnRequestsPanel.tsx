import React, { useState } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Button } from '@/components/common/Button';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Fonts } from '@/constants/theme';
import { ManufacturerDesignTokens as T } from '@/components/manufacturer/newManufacturerThemeTokens';
import { Card, Empty, ErrorBox, Field, Loading, Row, useAsyncData } from '@/components/manufacturer/newMfgUi';
import { nextReplacementStep, returnStatusLabel, returnStatusTone } from '@/services/newReturnRules';
import { approveReplacement, fetchManufacturerReturns, reviewReturn, updateReplacement, type ManufacturerReturn } from '@/services/newReturnWorkflowService';
import { useAppStore } from '@/store/useAppStore';

function ReturnCard({ r, onChanged }: { r: ManufacturerReturn; onChanged: () => Promise<unknown> | void }) {
  const showToast = useAppStore((s) => s.showToast);
  const [note, setNote] = useState('');
  const [courier, setCourier] = useState('');
  const [tracking, setTracking] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      showToast(done, 'success');
      await onChanged();
    } catch (e: any) {
      showToast(e?.message ?? 'Could not update the return.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const reject = () => {
    if (note.trim().length < 3) return showToast('Give a reason for rejecting this return.', 'error');
    void run(() => reviewReturn(r.id, 'REJECTED', note.trim()), 'Return rejected.');
  };
  const step = nextReplacementStep(r);
  return (
    <Card>
      <View style={st.top} testID={`mfg-return-${r.id}`}>
        <Text style={st.title}>{r.productName}</Text>
        <StatusBadge label={returnStatusLabel(r)} tone={returnStatusTone(r)} />
      </View>
      <Row label="Return" value={r.id} />
      <Row label="Order" value={r.orderNumber} />
      <Row label="Reason" value={r.reason} />
      {r.notes ? <Text style={st.text}>{r.notes}</Text> : null}
      {r.image ? <Image source={{ uri: r.image }} style={st.photo} contentFit="cover" accessibilityLabel="Customer photo" /> : null}
      {r.reviewNote ? <Row label="Your note" value={r.reviewNote} /> : null}
      {r.courier ? <Row label="Replacement courier" value={[r.courier, r.tracking].filter(Boolean).join(' · ')} /> : null}
      {r.status === 'UNDER REVIEW' ? (
        <>
          <Field label="Note to customer (required to reject)" value={note} onChange={setNote} multiline />
          {r.replacementAvailable ? (
            <Button title="Approve replacement" loading={busy} disabled={busy} onPress={() => run(() => approveReplacement(r.id, note.trim()), 'Replacement approved.')} testID={`mfg-return-replace-${r.id}`} />
          ) : null}
          <Button title="Approve refund" variant="secondary" disabled={busy} onPress={() => run(() => reviewReturn(r.id, 'APPROVED', note.trim()), 'Return approved.')} testID={`mfg-return-refund-${r.id}`} />
          <Button title="Reject" variant="danger" disabled={busy} onPress={reject} testID={`mfg-return-reject-${r.id}`} />
        </>
      ) : null}
      {step === 'DISPATCHED' ? (
        <>
          <Field label="Courier or delivery person" value={courier} onChange={setCourier} />
          <Field label="Tracking number (optional)" value={tracking} onChange={setTracking} />
          <Button title="Mark replacement dispatched" loading={busy} disabled={busy || courier.trim().length < 2} onPress={() => run(() => updateReplacement(r.id, 'DISPATCHED', courier.trim(), tracking.trim()), 'Replacement dispatched.')} testID={`mfg-return-dispatch-${r.id}`} />
        </>
      ) : null}
      {step === 'DELIVERED' ? (
        <Button title="Mark replacement delivered" loading={busy} disabled={busy} onPress={() => run(() => updateReplacement(r.id, 'DELIVERED', '', ''), 'Replacement delivered.')} testID={`mfg-return-deliver-${r.id}`} />
      ) : null}
    </Card>
  );
}

/** Return and replacement requests for this manufacturer. With a fulfilment id it shows only that order's requests. */
export default function NewReturnRequestsPanel({ fulfillmentId }: { fulfillmentId?: string }) {
  const state = useAsyncData(() => fetchManufacturerReturns(fulfillmentId));
  const rows = state.data ?? [];
  if (state.error) return <ErrorBox message={state.error} onRetry={() => state.reload(true)} />;
  if (state.loading && !state.data) return fulfillmentId ? null : <Loading />;
  if (!rows.length) return fulfillmentId ? null : <Empty icon="return-down-back-outline" title="No return requests" text="Requests from customers appear here." />;
  return (
    <View style={{ gap: 12 }} testID="mfg-return-requests">
      {fulfillmentId ? <Text style={st.title}>Return requests for this order</Text> : null}
      {rows.map((r) => <ReturnCard key={r.id} r={r} onChanged={() => state.reload(false)} />)}
    </View>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { flex: 1, fontFamily: Fonts.sansBold, fontSize: 14, color: T.deepGreen },
  text: { fontFamily: Fonts.sans, fontSize: 12.5, color: T.mutedText },
  photo: { width: '100%', height: 160, borderRadius: 12 },
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { isDateKey, summariseOrders } from './newMfgReportRules';

const row = (status: string, created: string, confirmed: string | null = null) => ({ id: status + created, fulfillment_status: status, created_at: `${created}T12:00:00`, confirmed_at: confirmed });

test('accepted counts every confirmed order, not only those still in CONFIRMED', () => {
  const s = summariseOrders([row('DELIVERED', '2026-12-01', 'x'), row('CONFIRMED', '2026-12-02', 'x'), row('REJECTED', '2026-12-02'), row('NEW_ORDER', '2026-12-03')], null, null);
  assert.deepEqual([s.total, s.accepted, s.rejected, s.waiting, s.delivered], [4, 2, 1, 1, 1]);
  assert.deepEqual(s.timeline.map((t) => t.value), [1, 2, 1]);
});

test('the date range is inclusive and long ranges group by month', () => {
  const rows = Array.from({ length: 40 }, (_, i) => row('DELIVERED', new Date(2026, 9, 1 + i).toLocaleDateString('en-CA'), 'x'));
  assert.equal(summariseOrders(rows, '2026-10-01', '2026-10-02').total, 2);
  assert.deepEqual(summariseOrders(rows, null, null).timeline, [{ label: '2026-10', value: 31 }, { label: '2026-11', value: 9 }]);
  assert.equal(isDateKey('2026-02-30'), false);
  assert.equal(isDateKey('2026-02-28'), true);
});

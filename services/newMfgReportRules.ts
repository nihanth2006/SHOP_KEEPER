/** Pure date and summary rules for manufacturer History and Reports. */
export interface OrderRow {
  id: string;
  order_id?: string;
  order_number?: string;
  fulfillment_status: string;
  item_count?: number;
  total?: number | string;
  confirmed_at?: string | null;
  created_at: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Calendar day in the device's time zone (YYYY-MM-DD). */
export const dayKey = (value: string | Date) => {
  const d = new Date(value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const inRange = (value: string, from: string | null, to: string | null) => {
  const k = dayKey(value);
  return (!from || k >= from) && (!to || k <= to);
};
/** A real calendar date written YYYY-MM-DD. */
export const isDateKey = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && dayKey(`${v}T12:00:00`) === v;

/** Accepted means the manufacturer confirmed it, even if it was later delivered or returned. */
export function summariseOrders(rows: ReadonlyArray<OrderRow>, from: string | null, to: string | null) {
  const list = rows.filter((r) => inRange(r.created_at, from, to));
  const count = (s: string) => list.filter((r) => r.fulfillment_status === s).length;
  const byDay = new Map<string, number>();
  for (const r of list) byDay.set(dayKey(r.created_at), (byDay.get(dayKey(r.created_at)) ?? 0) + 1);
  const days = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
  // More than a month of separate days is unreadable as bars, so group by month.
  const byMonth = new Map<string, number>();
  for (const [day, n] of days) byMonth.set(day.slice(0, 7), (byMonth.get(day.slice(0, 7)) ?? 0) + n);
  return {
    total: list.length,
    accepted: list.filter((r) => Boolean(r.confirmed_at)).length,
    rejected: count('REJECTED'),
    cancelled: count('CANCELLED'),
    waiting: count('NEW_ORDER'),
    delivered: count('DELIVERED'),
    timeline: (days.length > 31 ? [...byMonth.entries()] : days).map(([label, value]) => ({ label, value })),
  };
}

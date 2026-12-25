/**
 * Turns monthly billing into the three things a BDM needs to know about a shop:
 * how much it matters (tier), what it is doing now (state), and what is at stake.
 *
 * Billing is what the shop bought from us, not what it sold. There is no retail
 * sell-through feed, so every figure here is purchases.
 */

export interface BillingRow {
  outlet_id: string;
  month: string; // YYYY-MM
  units: number;
  value: number; // rupees
}

/** A = the outlets that make the first 60% of value, B = the next 30%, C = the rest that bill, N = no billing. */
export type Tier = 'A' | 'B' | 'C' | 'N';
export type OutletState = 'growing' | 'steady' | 'declining' | 'quiet' | 'never';

export const TIER_A_SHARE = 0.6;
export const TIER_B_SHARE = 0.9;

export interface OutletMetrics {
  /** Months in the window, oldest first. Same for every outlet. */
  months: string[];
  units: number[];
  values: number[];
  totalUnits: number;
  totalValue: number;
  tier: Tier;
  state: OutletState;
  /** Units in the latest month. */
  current: number;
  /** Units in the month before. */
  previous: number;
  /** Average monthly value over the last three months this outlet billed. */
  monthlyValue: number;
  /** Value lost between the previous and latest month, never negative. */
  valueDrop: number;
}

export interface MetricsSet {
  months: string[];
  byOutlet: Map<string, OutletMetrics>;
}

export function classifyState(units: number[]): OutletState {
  const total = units.reduce((a, b) => a + b, 0);
  if (total === 0) return 'never';
  const cur = units[units.length - 1] ?? 0;
  const prev = units[units.length - 2] ?? 0;
  const earlier = units.slice(0, -1).reduce((a, b) => a + b, 0);
  if (cur === 0) return earlier > 0 ? 'quiet' : 'never';
  if (prev === 0) return 'growing';
  if (cur < prev * 0.8) return 'declining';
  if (cur > prev * 1.2) return 'growing';
  return 'steady';
}

export function buildMetrics(rows: BillingRow[], outletIds: string[], windowSize = 6): MetricsSet {
  const months = [...new Set(rows.map((r) => r.month))].sort().slice(-windowSize);
  const idx = new Map(months.map((m, i) => [m, i]));
  const raw = new Map<string, { units: number[]; values: number[] }>();
  for (const id of outletIds) raw.set(id, { units: months.map(() => 0), values: months.map(() => 0) });
  for (const r of rows) {
    const i = idx.get(r.month);
    const slot = raw.get(r.outlet_id);
    if (i === undefined || !slot) continue;
    slot.units[i]! += Math.max(0, r.units);
    slot.values[i]! += Math.max(0, r.value);
  }

  const totals = outletIds.map((id) => ({ id, value: raw.get(id)!.values.reduce((a, b) => a + b, 0) }));
  const grand = totals.reduce((a, t) => a + t.value, 0);
  const tiers = new Map<string, Tier>();
  let cum = 0;
  for (const t of [...totals].sort((a, b) => b.value - a.value || a.id.localeCompare(b.id))) {
    if (t.value <= 0) tiers.set(t.id, 'N');
    else {
      tiers.set(t.id, cum < grand * TIER_A_SHARE ? 'A' : cum < grand * TIER_B_SHARE ? 'B' : 'C');
      cum += t.value;
    }
  }

  const byOutlet = new Map<string, OutletMetrics>();
  for (const id of outletIds) {
    const { units, values } = raw.get(id)!;
    const billed = values.filter((v) => v > 0).slice(-3);
    const n = units.length;
    byOutlet.set(id, {
      months,
      units,
      values,
      totalUnits: units.reduce((a, b) => a + b, 0),
      totalValue: values.reduce((a, b) => a + b, 0),
      tier: tiers.get(id) ?? 'N',
      state: classifyState(units),
      current: units[n - 1] ?? 0,
      previous: units[n - 2] ?? 0,
      monthlyValue: billed.length ? Math.round(billed.reduce((a, b) => a + b, 0) / billed.length) : 0,
      valueDrop: Math.max(0, (values[n - 2] ?? 0) - (values[n - 1] ?? 0)),
    });
  }
  return { months, byOutlet };
}

/**
 * Which shops should this BDM see this week, and why?
 *
 * The ranking is money at stake times how overdue the shop is. Every
 * suggestion carries a one-line reason, because a BDM follows a list they can
 * understand and ignores one they cannot.
 */
import { daysBetween } from './dates.js';
import type { OutletMetrics, Tier } from './metrics.js';

/** Target gap between visits, in days. */
export const CADENCE_DAYS: Record<Tier, number> = { A: 10, B: 21, C: 35, N: 60 };

export interface SuggestionInput {
  id: string;
  name: string;
  status: string;
  metrics: OutletMetrics;
  /** Latest visit of any kind, 'YYYY-MM-DD'. */
  lastSeen: string | null;
  /** Earliest due date among open follow-ups. */
  followUpDue: string | null;
  followUpText: string | null;
}

export interface Suggestion {
  outletId: string;
  score: number;
  reason: string;
  kind: 'follow_up' | 'quiet' | 'declining' | 'maintain' | 'develop';
}

const lakh = (n: number) => (n >= 100_000 ? `₹${(n / 100_000).toFixed(1)}L` : `₹${Math.round(n / 1000)}k`);

/** Shops that bill nothing and are not worth planning around unless something else points to them. */
const DEVELOP_STAKE = 15_000;

export function scoreOutlet(s: SuggestionInput, today: string): Suggestion | null {
  const m = s.metrics;
  const since = s.lastSeen ? daysBetween(s.lastSeen, today) : 999;
  const overdue = Math.min(2, since / CADENCE_DAYS[m.tier]);

  if (s.followUpDue) {
    const late = daysBetween(s.followUpDue, today);
    return {
      outletId: s.id,
      // Always above any money-based score; the more overdue, the higher.
      score: 1e9 + Math.max(0, late) * 1000 + m.monthlyValue / 1e4,
      reason: `Follow up: ${s.followUpText ?? 'promised on last visit'}`,
      kind: 'follow_up',
    };
  }

  const lastLabel = s.lastSeen ? `last seen ${since} days ago` : 'never visited';
  switch (m.state) {
    case 'quiet':
      return {
        outletId: s.id,
        score: m.monthlyValue * (0.6 + 0.4 * overdue),
        reason: `Stopped ordering. Was ${lakh(m.monthlyValue)} a month, ${lastLabel}`,
        kind: 'quiet',
      };
    case 'declining':
      return {
        outletId: s.id,
        score: m.valueDrop * (0.6 + 0.4 * overdue) * 1.2,
        reason: `Down ${m.previous - m.current} unit${m.previous - m.current === 1 ? '' : 's'} on last month, ${lastLabel}`,
        kind: 'declining',
      };
    case 'growing':
    case 'steady':
      return {
        outletId: s.id,
        score: m.monthlyValue * 0.3 * overdue,
        reason: `${m.tier === 'A' ? 'Top account' : 'Regular account'}, ${lastLabel}`,
        kind: 'maintain',
      };
    case 'never':
      return {
        outletId: s.id,
        score: DEVELOP_STAKE * Math.min(1, since / CADENCE_DAYS.N),
        reason: `No orders in six months, ${lastLabel}`,
        kind: 'develop',
      };
  }
}

export function rankSuggestions(inputs: SuggestionInput[], today: string, limit: number): Suggestion[] {
  return inputs
    .filter((i) => i.status !== 'Hold')
    .map((i) => scoreOutlet(i, today))
    .filter((s): s is Suggestion => s !== null && s.score > 0)
    .sort((a, b) => b.score - a.score || a.outletId.localeCompare(b.outletId))
    .slice(0, limit);
}

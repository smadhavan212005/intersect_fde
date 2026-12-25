/**
 * What the old visit log can and cannot tell us.
 *
 * Every number here is computed from the imported log, so it can be re-run when
 * the data changes and checked against the CSV. Nothing here accuses a BDM: a
 * flag means "this entry cannot be relied on", and the reasons are listed.
 */
import type { Db } from '../../../database/index.js';
import { distanceM } from '../domain/geo.js';
import { getMetrics } from './outlets.js';
import type { AuditFinding, AuditResponse, Tier, TierRow, TwinPair } from '../../../shared/types.js';

interface LegacyRow {
  id: string;
  bdm_id: string;
  outlet_id: string;
  visit_date: string;
  check_in: string | null;
  duration_mins: number | null;
  purpose: string;
  remarks: string | null;
  owner_bdm: string;
  status: string;
  lat: number | null;
  lon: number | null;
}

/** Assumed ceiling for travel between shops in a town, in km/h. Deliberately generous. */
const TOWN_SPEED_KMH = 40;
export const BUSY_DAY_VISITS = 12;

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function buildAudit(db: Db): AuditResponse {
  const rows = db
    .prepare(
      `SELECT l.id, l.bdm_id, l.outlet_id, l.visit_date, l.check_in, l.duration_mins, l.purpose, l.remarks,
              o.bdm_id AS owner_bdm, o.status, o.lat, o.lon
       FROM legacy_visits l JOIN outlets o ON o.id = l.outlet_id ORDER BY l.visit_date, l.check_in`,
    )
    .all() as LegacyRow[];
  const names = new Map((db.prepare("SELECT id, name FROM users WHERE role = 'bdm'").all() as { id: string; name: string }[]).map((u) => [u.id, u.name]));
  const metrics = getMetrics(db);
  const total = rows.length;

  const flags = new Map<string, Set<string>>();
  const flag = (id: string, why: string) => {
    if (!flags.has(id)) flags.set(id, new Set());
    flags.get(id)!.add(why);
  };

  let sundays = 0;
  let oddHours = 0;
  let withTime = 0;
  let closedWithTime = 0;
  let closedTotal = 0;
  let crossTerritory = 0;
  let noDuration = 0;
  let noPurpose = 0;
  let holdOrInactive = 0;
  const remarkSet = new Set<string>();
  let remarkCount = 0;

  const seen = new Set<string>();
  let duplicates = 0;
  const byDay = new Map<string, LegacyRow[]>();

  for (const r of rows) {
    if (new Date(`${r.visit_date}T00:00:00Z`).getUTCDay() === 0) {
      sundays++;
      flag(r.id, 'sunday');
    }
    if (r.check_in) {
      withTime++;
      const h = Number(r.check_in.slice(0, 2));
      if (h < 7 || h >= 20) {
        oddHours++;
        flag(r.id, 'odd_hours');
      }
    }
    if (r.remarks) {
      remarkCount++;
      remarkSet.add(r.remarks);
    }
    if (r.remarks === 'shop closed') {
      closedTotal++;
      if (r.duration_mins) {
        closedWithTime++;
        flag(r.id, 'closed_with_time');
      }
    }
    if (r.owner_bdm !== r.bdm_id) crossTerritory++;
    if (r.duration_mins == null) noDuration++;
    if (r.purpose === 'Not recorded') noPurpose++;
    if (r.status === 'Hold' || r.status === 'Inactive') holdOrInactive++;

    const key = `${r.bdm_id}|${r.outlet_id}|${r.visit_date}`;
    if (seen.has(key)) {
      duplicates++;
      flag(r.id, 'duplicate');
    }
    seen.add(key);
    const dayKey = `${r.bdm_id}|${r.visit_date}`;
    if (!byDay.has(dayKey)) byDay.set(dayKey, []);
    byDay.get(dayKey)!.push(r);
  }

  let busyDays = 0;
  let pairs = 0;
  let impossible = 0;
  for (const list of byDay.values()) {
    if (list.length > BUSY_DAY_VISITS) busyDays++;
    const timed = list.filter((r) => r.check_in && r.lat != null).sort((a, b) => minutes(a.check_in!) - minutes(b.check_in!));
    for (let i = 1; i < timed.length; i++) {
      const a = timed[i - 1]!;
      const b = timed[i]!;
      const km = distanceM(a.lat!, a.lon!, b.lat!, b.lon!) / 1000;
      if (km < 0.2) continue;
      pairs++;
      const gap = minutes(b.check_in!) - minutes(a.check_in!) - (a.duration_mins ?? 0);
      if (gap + 1 < (km / TOWN_SPEED_KMH) * 60) {
        impossible++;
        flag(b.id, 'travel');
      }
    }
  }

  const tiers: Tier[] = ['A', 'B', 'C', 'N'];
  const grand = [...metrics.byOutlet.values()].reduce((n, m) => n + m.totalValue, 0) || 1;
  const tierRows: TierRow[] = tiers.map((tier) => {
    const outlets = [...metrics.byOutlet.entries()].filter(([, m]) => m.tier === tier);
    const ids = new Set(outlets.map(([id]) => id));
    const visits = rows.filter((r) => ids.has(r.outlet_id)).length;
    return {
      tier,
      outlets: outlets.length,
      valueShare: outlets.reduce((n, [, m]) => n + m.totalValue, 0) / grand,
      visits,
      visitShare: total ? visits / total : 0,
      visitsPerOutlet: outlets.length ? visits / outlets.length : 0,
    };
  });
  const low = tierRows.filter((t) => t.tier === 'C' || t.tier === 'N');
  const lowVisits = low.reduce((n, t) => n + t.visits, 0);
  const lowValue = low.reduce((n, t) => n + t.valueShare, 0);
  const noBilling = tierRows.find((t) => t.tier === 'N')!;
  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

  const findings: AuditFinding[] = [
    {
      id: 'effort_vs_value',
      title: 'Visit time does not follow the money',
      detail: `${pct(lowVisits, total)}% of visits went to shops that together make ${Math.round(lowValue * 100)}% of billing. Top accounts (tier A) averaged ${tierRows[0]!.visitsPerOutlet.toFixed(1)} visits each; shops that have not bought in six months averaged ${noBilling.visitsPerOutlet.toFixed(1)}.`,
      count: lowVisits,
      of: total,
      severity: 'high',
    },
    {
      id: 'no_billing',
      title: 'Visits to shops with no billing in six months',
      detail: `${noBilling.outlets} shops have not billed since the start of the window. They took ${noBilling.visits} visits.`,
      count: noBilling.visits,
      of: total,
      severity: 'high',
    },
    {
      id: 'travel',
      title: 'Back-to-back visits too far apart to have happened',
      detail: `Consecutive visits by the same BDM on the same day where, even at ${TOWN_SPEED_KMH} km/h in a straight line, the gap between check-ins was too short to travel between the two shops.`,
      count: impossible,
      of: pairs,
      severity: 'high',
    },
    {
      id: 'duplicates',
      title: 'Same shop logged twice on the same day',
      detail: 'The same BDM, the same shop, the same date, entered again.',
      count: duplicates,
      of: total,
      severity: 'medium',
    },
    {
      id: 'closed_with_time',
      title: 'Shop closed, yet minutes were logged',
      detail: `Of ${closedTotal} visits noted "shop closed", this many still carry a duration.`,
      count: closedWithTime,
      of: closedTotal,
      severity: 'medium',
    },
    {
      id: 'template_remarks',
      title: 'Remarks are copy and paste',
      detail: `Only ${remarkSet.size} different remark texts across ${remarkCount.toLocaleString('en-IN')} entries that have a remark. A free-text box that produces eight sentences is not recording conversations.`,
      count: remarkCount,
      of: total,
      severity: 'medium',
    },
    {
      id: 'hold_inactive',
      title: 'Visits to shops on Hold or Inactive',
      detail: 'May be legitimate (collection, win-back) but the log does not say so.',
      count: holdOrInactive,
      of: total,
      severity: 'medium',
    },
    {
      id: 'odd_hours',
      title: 'Check-ins before 7am or after 8pm',
      detail: 'Shops are not open at these hours.',
      count: oddHours,
      of: withTime,
      severity: 'medium',
    },
    {
      id: 'busy_days',
      title: `BDM-days with more than ${BUSY_DAY_VISITS} visits`,
      detail: 'Counts days, not visits. More than twelve counters in a day is not realistic with travel.',
      count: busyDays,
      of: byDay.size,
      severity: 'low',
    },
    {
      id: 'sundays',
      title: 'Visits logged on Sundays',
      detail: 'Possibly real for some outlets. Worth asking.',
      count: sundays,
      of: total,
      severity: 'low',
    },
    {
      id: 'cross_territory',
      title: 'Visits to a shop outside the BDM’s territory',
      detail: 'Could be cover for a colleague. There is no way to tell.',
      count: crossTerritory,
      of: total,
      severity: 'low',
    },
    {
      id: 'missing_fields',
      title: 'Entries with no duration',
      detail: `${noPurpose} entries also have no purpose.`,
      count: noDuration,
      of: total,
      severity: 'low',
    },
  ];

  const twins = twinPairs(db);
  const twinSplit = twins.filter((t) => (t.a.units > 0) !== (t.b.units > 0));
  findings.splice(3, 0, {
    id: 'twin_records',
    title: 'The same shop entered twice in the outlet list',
    detail: `${twins.length} pairs of records have the same owner at the same spot. In ${twinSplit.length} of them only one record bills, so visits logged against the other cannot show a result. This is why you cannot tell which outlet a BDM was standing in: often it is the same counter.`,
    count: twins.length,
    of: db.prepare('SELECT COUNT(*) AS n FROM outlets').pluck().get() as number,
    severity: 'high',
  });

  const perBdm = [...names.entries()].map(([bdmId, name]) => {
    const mine = rows.filter((r) => r.bdm_id === bdmId);
    const flagged = mine.filter((r) => flags.has(r.id)).length;
    return { bdmId, name, visits: mine.length, flagged, flaggedShare: mine.length ? flagged / mine.length : 0 };
  });

  return {
    twins,
    period: { from: rows[0]?.visit_date ?? '', to: rows[rows.length - 1]?.visit_date ?? '' },
    totalVisits: total,
    tiers: tierRows,
    findings,
    perBdm,
  };
}

function twinPairs(db: Db): TwinPair[] {
  const rows = db
    .prepare(
      `SELECT o.id, o.name, o.town, o.owner_name, o.twins_json,
         COALESCE((SELECT SUM(units) FROM billing b WHERE b.outlet_id = o.id), 0) AS units,
         (SELECT COUNT(*) FROM legacy_visits l WHERE l.outlet_id = o.id) AS visits
       FROM outlets o WHERE o.twins_json != '[]'`,
    )
    .all() as { id: string; name: string; town: string; owner_name: string | null; twins_json: string; units: number; visits: number }[];
  const by = new Map(rows.map((r) => [r.id, r]));
  const seen = new Set<string>();
  const out: TwinPair[] = [];
  for (const r of rows) {
    for (const t of JSON.parse(r.twins_json) as { id: string; distanceM: number }[]) {
      const key = [r.id, t.id].sort().join('|');
      const other = by.get(t.id);
      if (seen.has(key) || !other) continue;
      seen.add(key);
      const [a, b] = r.units >= other.units ? [r, other] : [other, r];
      const side = (x: typeof r) => ({ id: x.id, name: x.name, units: x.units, loggedVisits: x.visits });
      out.push({ town: r.town, owner: r.owner_name, a: side(a), b: side(b), distanceM: t.distanceM });
    }
  }
  return out.sort((x, y) => x.town.localeCompare(y.town));
}

import type { Db } from '../../../database/index.js';
import { buildMetrics, type BillingRow, type MetricsSet } from '../domain/metrics.js';
import { checklistFor } from '../../../shared/checklists.js';
import type { Verification } from '../domain/verification.js';
import type { CommitmentRow, ConversationEntry, MonthPoint, Neighbour, OutletDetail, OutletRow, OutletStatus } from '../../../shared/types.js';
import { notFound } from '../errors.js';
import { nextSlot } from './slots.js';

const cache = new WeakMap<Db, MetricsSet>();

/** Billing is read rarely and changes only on import, so the derived metrics are cached per database. */
export function getMetrics(db: Db): MetricsSet {
  let m = cache.get(db);
  if (!m) {
    const rows = db.prepare('SELECT outlet_id, month, units, value FROM billing').all() as BillingRow[];
    const ids = (db.prepare('SELECT id FROM outlets').all() as { id: string }[]).map((r) => r.id);
    m = buildMetrics(rows, ids);
    cache.set(db, m);
  }
  return m;
}

export function invalidateMetrics(db: Db): void {
  cache.delete(db);
}

interface OutletRecord {
  id: string;
  name: string;
  type: string;
  town: string;
  bdm_id: string;
  owner_name: string | null;
  phone: string | null;
  credit_days: number | null;
  lat: number | null;
  lon: number | null;
  status: OutletStatus;
  counter_code: string;
  neighbours_json: string;
  twins_json: string;
  beat_seen: string | null;
  legacy_seen: string | null;
  open_follow: number;
}

const SELECT_OUTLETS = `
  SELECT o.*,
    (SELECT MAX(visit_date) FROM visits v WHERE v.outlet_id = o.id AND v.status = 'met') AS beat_seen,
    (SELECT MAX(visit_date) FROM legacy_visits l WHERE l.outlet_id = o.id) AS legacy_seen,
    (SELECT COUNT(*) FROM commitments c WHERE c.outlet_id = o.id AND c.status = 'open') AS open_follow
  FROM outlets o`;

export function toRow(r: OutletRecord, metrics: MetricsSet): OutletRow {
  const m = metrics.byOutlet.get(r.id);
  const beat = r.beat_seen;
  const legacy = r.legacy_seen;
  const lastSeen = beat && (!legacy || beat >= legacy) ? beat : legacy;
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    town: r.town,
    status: r.status,
    tier: m?.tier ?? 'N',
    state: m?.state ?? 'never',
    ownerName: r.owner_name,
    phone: r.phone,
    creditDays: r.credit_days,
    units: m?.current ?? 0,
    prevUnits: m?.previous ?? 0,
    monthlyValue: m?.monthlyValue ?? 0,
    lastSeen: lastSeen ?? null,
    lastSeenSource: lastSeen ? (lastSeen === beat ? 'beat' : 'old_log') : null,
    crowded: r.neighbours_json !== '[]',
    hasPin: r.lat != null && r.lon != null,
    openFollowUps: r.open_follow,
  };
}

export function listOutlets(db: Db, where: { bdmId?: string; ids?: string[] } = {}): OutletRow[] {
  const metrics = getMetrics(db);
  let sql = SELECT_OUTLETS;
  const params: unknown[] = [];
  if (where.bdmId) {
    sql += ' WHERE o.bdm_id = ?';
    params.push(where.bdmId);
  } else if (where.ids) {
    if (!where.ids.length) return [];
    sql += ` WHERE o.id IN (${where.ids.map(() => '?').join(',')})`;
    params.push(...where.ids);
  }
  const rows = db.prepare(sql).all(...params) as OutletRecord[];
  return rows.map((r) => toRow(r, metrics));
}

export function getOutletRecord(db: Db, id: string): OutletRecord {
  const r = db.prepare(`${SELECT_OUTLETS} WHERE o.id = ?`).get(id) as OutletRecord | undefined;
  if (!r) throw notFound('Shop not found');
  return r;
}

export function commitmentRows(db: Db, where: string, params: unknown[], today: string): CommitmentRow[] {
  const rows = db
    .prepare(
      `SELECT c.id, c.outlet_id, o.name AS outlet_name, c.kind, c.text, c.due_date, c.status
       FROM commitments c JOIN outlets o ON o.id = c.outlet_id
       WHERE ${where} ORDER BY c.due_date, c.id`,
    )
    .all(...params) as { id: number; outlet_id: string; outlet_name: string; kind: CommitmentRow['kind']; text: string; due_date: string; status: CommitmentRow['status'] }[];
  return rows.map((r) => ({
    id: r.id,
    outletId: r.outlet_id,
    outletName: r.outlet_name,
    kind: r.kind,
    text: r.text,
    dueDate: r.due_date,
    status: r.status,
    overdue: r.status === 'open' && r.due_date < today,
  }));
}

function money(n: number): string {
  return `₹${n.toLocaleString('en-IN')}`;
}

export function getOutletDetail(db: Db, id: string, today: string): OutletDetail {
  const rec = getOutletRecord(db, id);
  const metrics = getMetrics(db);
  const row = toRow(rec, metrics);
  const m = metrics.byOutlet.get(id)!;
  const months: MonthPoint[] = m.months.map((month, i) => ({ month, units: m.units[i] ?? 0, value: m.values[i] ?? 0 }));

  const nameOf = (refs: { id: string; distanceM: number }[]): Neighbour[] => {
    const rows = refs.length ? listOutlets(db, { ids: refs.map((n) => n.id) }) : [];
    return refs.map((n) => ({ id: n.id, name: rows.find((x) => x.id === n.id)?.name ?? n.id, distanceM: n.distanceM }));
  };
  const neighbours = nameOf(JSON.parse(rec.neighbours_json));
  const twins = nameOf(JSON.parse(rec.twins_json));

  const beat = db
    .prepare(
      `SELECT visit_date, status, verification, steps_json, collected, order_units, not_met_reason, note, shop_confirmation
       FROM visits WHERE outlet_id = ? AND status != 'open' ORDER BY checked_in_at DESC LIMIT 6`,
    )
    .all(id) as { visit_date: string; status: string; verification: Verification; steps_json: string | null; collected: number | null; order_units: number | null; not_met_reason: string | null; note: string | null; shop_confirmation: 'pending' | 'yes' | 'no' | null }[];
  const legacy = db
    .prepare('SELECT visit_date, purpose, remarks, duration_mins FROM legacy_visits WHERE outlet_id = ? ORDER BY visit_date DESC LIMIT 4')
    .all(id) as { visit_date: string; purpose: string; remarks: string | null; duration_mins: number | null }[];

  const recent: ConversationEntry[] = [
    ...beat.map((v): ConversationEntry => {
      const parts: string[] = [];
      if (v.status === 'not_met') parts.push('Could not meet the owner');
      if (v.collected) parts.push(`collected ${money(v.collected)}`);
      if (v.order_units) parts.push(`${v.order_units} unit${v.order_units === 1 ? '' : 's'} ordered`);
      return {
        date: v.visit_date,
        source: 'beat',
        headline: parts.length ? parts.join(', ') : 'Visit recorded',
        detail: v.note ?? undefined,
        verification: v.verification,
        shopConfirmation: v.shop_confirmation,
      };
    }),
    ...legacy.map((l): ConversationEntry => ({
      date: l.visit_date,
      source: 'old_log',
      headline: l.purpose === 'Not recorded' ? 'Visit (old log)' : `${l.purpose} (old log)`,
      detail: l.remarks ?? undefined,
    })),
  ]
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 6);

  const open = db.prepare("SELECT id FROM visits WHERE outlet_id = ? AND status = 'open' LIMIT 1").get(id) as { id: string } | undefined;

  return {
    ...row,
    lat: rec.lat,
    lon: rec.lon,
    months,
    neighbours,
    twins,
    recent,
    commitments: commitmentRows(db, "c.outlet_id = ? AND c.status = 'open'", [id], today),
    checklist: checklistFor(rec.type),
    openVisitId: open?.id ?? null,
    slot: nextSlot(db, id, today),
  };
}

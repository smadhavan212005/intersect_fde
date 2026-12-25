import { parse } from 'csv-parse/sync';
import QRCode from 'qrcode';
import type { Db } from '../../../database/index.js';
import { recomputeNeighbours } from '../services/outlet-geo.js';
import { daysBetween } from '../domain/dates.js';
import { CADENCE_DAYS } from '../domain/suggestions.js';
import { hashPin, randomPin } from '../domain/pin.js';
import { inTamilNaduBounds } from '../domain/geo.js';
import type { Verification } from '../domain/verification.js';
import { evidenceOf } from '../../../shared/trust.js';
import { badRequest, notFound } from '../errors.js';
import { BLOCKER_LABELS } from '../../../shared/checklists.js';
import { commitmentRows, getMetrics, invalidateMetrics, listOutlets } from './outlets.js';
import type { ImportResult, NeglectedOutlet, OverviewResponse, PinSuggestion, ShopConfirmation, TeamRow, VisitSteps } from '../../../shared/types.js';

interface RangeVisit {
  bdm_id: string;
  outlet_id: string;
  status: 'open' | 'met' | 'not_met';
  verification: Verification;
  collected: number | null;
  order_units: number | null;
  steps_json: string | null;
  is_demo: number;
  shop_confirmation: ShopConfirmation | null;
}

export function overview(db: Db, from: string, to: string, today: string): OverviewResponse {
  const metrics = getMetrics(db);
  const visits = db
    .prepare('SELECT bdm_id, outlet_id, status, verification, collected, order_units, steps_json, is_demo, shop_confirmation FROM visits WHERE visit_date BETWEEN ? AND ?')
    .all(from, to) as RangeVisit[];
  const done = visits.filter((v) => v.status !== 'open');
  const trust = (v: RangeVisit) => evidenceOf(v.verification, v.shop_confirmation);
  const strong = done.filter((v) => trust(v) === 'strong').length;
  const weak = done.filter((v) => trust(v) === 'weak').length;

  const bdms = db.prepare("SELECT id, name, territory, phone FROM users WHERE role = 'bdm' ORDER BY name").all() as { id: string; name: string; territory: string; phone: string | null }[];
  const outletCounts = new Map((db.prepare('SELECT bdm_id, COUNT(*) AS n FROM outlets GROUP BY bdm_id').all() as { bdm_id: string; n: number }[]).map((r) => [r.bdm_id, r.n]));
  const planned = new Map((db.prepare('SELECT bdm_id, COUNT(*) AS n FROM plan_stops WHERE date BETWEEN ? AND ? GROUP BY bdm_id').all(from, to) as { bdm_id: string; n: number }[]).map((r) => [r.bdm_id, r.n]));
  const lastActive = new Map((db.prepare('SELECT bdm_id, MAX(checked_in_at) AS t FROM visits GROUP BY bdm_id').all() as { bdm_id: string; t: string }[]).map((r) => [r.bdm_id, r.t]));

  const team: TeamRow[] = bdms.map((b) => {
    const mine = done.filter((v) => v.bdm_id === b.id);
    return {
      id: b.id,
      name: b.name,
      territory: b.territory,
      phone: b.phone,
      outlets: outletCounts.get(b.id) ?? 0,
      week: {
        planned: planned.get(b.id) ?? 0,
        done: mine.length,
        verified: mine.filter((v) => trust(v) === 'strong').length,
        weak: mine.filter((v) => trust(v) === 'weak').length,
        topTierVisits: mine.filter((v) => metrics.byOutlet.get(v.outlet_id)?.tier === 'A').length,
        collected: mine.reduce((n, v) => n + (v.collected ?? 0), 0),
        orderUnits: mine.reduce((n, v) => n + (v.order_units ?? 0), 0),
      },
      lastActive: lastActive.get(b.id) ?? null,
    };
  });

  const counts = new Map<string, number>();
  for (const v of done) {
    if (v.status !== 'met' || !v.steps_json) continue;
    const steps = JSON.parse(v.steps_json) as VisitSteps;
    for (const id of steps.blockers.reasons) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const blockers = [...counts.entries()]
    .map(([id, count]) => ({ id, label: BLOCKER_LABELS[id] ?? id, count }))
    .sort((a, b) => b.count - a.count);

  const commits = commitmentRows(db, "c.status = 'open'", [], today);
  return {
    from,
    to,
    totals: {
      visits: done.length,
      met: done.filter((v) => v.status === 'met').length,
      verifiedShare: done.length ? strong / done.length : 0,
      weakShare: done.length ? weak / done.length : 0,
      shopConfirmed: done.filter((v) => v.shop_confirmation === 'yes').length,
      shopDisputed: done.filter((v) => v.shop_confirmation === 'no').length,
      awaitingShop: done.filter((v) => v.shop_confirmation === 'pending').length,
      topTierVisits: done.filter((v) => metrics.byOutlet.get(v.outlet_id)?.tier === 'A').length,
      collected: done.reduce((n, v) => n + (v.collected ?? 0), 0),
      orderUnits: done.reduce((n, v) => n + (v.order_units ?? 0), 0),
      openCommitments: commits.length,
      overdueCommitments: commits.filter((c) => c.overdue).length,
    },
    team,
    blockers,
    hasDemoData: visits.some((v) => v.is_demo) || !!db.prepare('SELECT 1 FROM visits WHERE is_demo = 1 LIMIT 1').get(),
  };
}

/** Valuable shops that are quiet, falling, or past their target gap between visits. */
export function neglected(db: Db, today: string, limit = 15): NeglectedOutlet[] {
  const bdmName = new Map((db.prepare("SELECT id, name FROM users WHERE role = 'bdm'").all() as { id: string; name: string }[]).map((u) => [u.id, u.name]));
  const owner = new Map((db.prepare('SELECT id, bdm_id FROM outlets').all() as { id: string; bdm_id: string }[]).map((o) => [o.id, o.bdm_id]));
  const rows = listOutlets(db)
    .filter((o) => (o.tier === 'A' || o.tier === 'B') && o.status !== 'Hold')
    .map((o) => {
      const days = o.lastSeen ? daysBetween(o.lastSeen, today) : null;
      const overdue = days === null || days > CADENCE_DAYS[o.tier] * 1.5;
      const atRisk = o.state === 'quiet' || o.state === 'declining';
      return { o, days, rank: (atRisk ? 2 : 0) + (overdue ? 1 : 0) };
    })
    .filter((r) => r.rank > 0)
    .sort((a, b) => b.rank - a.rank || b.o.monthlyValue - a.o.monthlyValue)
    .slice(0, limit);
  return rows.map((r) => ({ outlet: r.o, bdmName: bdmName.get(owner.get(r.o.id)!) ?? '', daysSince: r.days }));
}

/* ---------- shop pins ---------- */

export function pinSuggestion(db: Db, outletId: string): PinSuggestion {
  const o = db.prepare('SELECT id, lat, lon FROM outlets WHERE id = ?').get(outletId) as { id: string; lat: number | null; lon: number | null } | undefined;
  if (!o) throw notFound('Shop not found');
  const reads = db
    .prepare(
      `SELECT gps_lat AS lat, gps_lon AS lon FROM visits
       WHERE outlet_id = ? AND code_matched = 1 AND gps_lat IS NOT NULL AND gps_accuracy_m <= 50 AND is_demo = 0
       ORDER BY checked_in_at DESC LIMIT 5`,
    )
    .all(outletId) as { lat: number; lon: number }[];
  const current = o.lat != null && o.lon != null ? { lat: o.lat, lon: o.lon } : null;
  if (!reads.length) return { outletId, current, suggested: null };
  const lat = reads.reduce((n, r) => n + r.lat, 0) / reads.length;
  const lon = reads.reduce((n, r) => n + r.lon, 0) / reads.length;
  return { outletId, current, suggested: { lat, lon, basis: `${reads.length} visit${reads.length === 1 ? '' : 's'} confirmed with the counter code` } };
}

export function setPin(db: Db, outletId: string, lat: number, lon: number): void {
  if (!inTamilNaduBounds(lat, lon)) throw badRequest('That location is outside Tamil Nadu');
  const r = db.prepare('UPDATE outlets SET lat = ?, lon = ? WHERE id = ?').run(lat, lon, outletId);
  if (!r.changes) throw notFound('Shop not found');
  recomputeNeighbours(db);
}

/* ---------- users ---------- */

/** Sets a shop's PIN, for when the owner forgets it. Returns the new PIN once. */
export function resetStorePin(db: Db, outletId: string, pin?: string): string {
  const next = pin ?? randomPin(4);
  const r = db.prepare('UPDATE outlets SET pin_hash = ?, pin_set_at = ? WHERE id = ?').run(hashPin(next), new Date().toISOString(), outletId);
  if (!r.changes) throw notFound('Shop not found');
  return next;
}

export function resetPin(db: Db, userId: string, pin?: string): string {
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) throw notFound('User not found');
  const next = pin ?? randomPin(4);
  db.prepare('UPDATE users SET pin_hash = ?, pin_set_at = ? WHERE id = ?').run(hashPin(next), new Date().toISOString(), userId);
  return next;
}

/* ---------- billing import ---------- */

/**
 * Accepts the same layout as billing-monthly.csv: Outlet Code, Month, Units, Value.
 * Existing months are replaced, so a corrected file can be re-uploaded safely.
 * The whole file is validated before anything is written.
 */
export function importBilling(db: Db, csv: string): ImportResult {
  let records: Record<string, string>[];
  try {
    records = parse(csv, { columns: true, skip_empty_lines: true, bom: true, trim: true }) as Record<string, string>[];
  } catch {
    throw badRequest('That does not look like a CSV file');
  }
  if (!records.length) throw badRequest('The file has no rows');
  const need = ['Outlet Code', 'Month', 'Units', 'Value'];
  const missing = need.filter((c) => !(c in records[0]!));
  if (missing.length) throw badRequest(`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`);

  const known = new Set((db.prepare('SELECT id FROM outlets').all() as { id: string }[]).map((r) => r.id));
  const clean: { id: string; month: string; units: number; value: number }[] = [];
  let skipped = 0;
  const errors: string[] = [];
  records.forEach((r, i) => {
    const units = Number(r['Units']);
    const value = Number(r['Value']);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(r['Month'] ?? '')) errors.push(`Row ${i + 2}: month must look like 2026-08`);
    else if (!Number.isInteger(units) || !Number.isInteger(value) || units < 0 || value < 0) errors.push(`Row ${i + 2}: units and value must be whole numbers, zero or more`);
    else if (!known.has(r['Outlet Code']!)) skipped++;
    else clean.push({ id: r['Outlet Code']!, month: r['Month']!, units, value });
  });
  if (errors.length) throw badRequest(`${errors.slice(0, 5).join('. ')}${errors.length > 5 ? `. And ${errors.length - 5} more.` : ''}`);
  if (!clean.length) throw badRequest('None of the outlet codes in that file are known');

  db.transaction(() => {
    const up = db.prepare('INSERT INTO billing (outlet_id, month, units, value) VALUES (?,?,?,?) ON CONFLICT(outlet_id, month) DO UPDATE SET units = excluded.units, value = excluded.value');
    for (const r of clean) up.run(r.id, r.month, r.units, r.value);
  })();
  invalidateMetrics(db);
  return { rows: clean.length, months: [...new Set(clean.map((r) => r.month))].sort(), skipped };
}

/* ---------- counter stickers ---------- */

export interface Sticker {
  id: string;
  name: string;
  town: string;
  code: string;
  crowded: boolean;
  svg: string;
}

export async function stickers(db: Db, opts: { town?: string; crowdedOnly?: boolean; limit: number }): Promise<Sticker[]> {
  let sql = 'SELECT id, name, town, counter_code, neighbours_json FROM outlets';
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.town) {
    where.push('town = ?');
    params.push(opts.town);
  }
  if (opts.crowdedOnly) where.push("neighbours_json != '[]'");
  if (where.length) sql += ` WHERE ${where.join(' AND ')}`;
  sql += " ORDER BY (neighbours_json != '[]') DESC, town, name LIMIT ?";
  const rows = db.prepare(sql).all(...params, opts.limit) as { id: string; name: string; town: string; counter_code: string; neighbours_json: string }[];
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      name: r.name,
      town: r.town,
      code: r.counter_code,
      crowded: r.neighbours_json !== '[]',
      svg: await QRCode.toString(`beat:${r.id}:${r.counter_code}`, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }),
    })),
  );
}

export function rotateCode(db: Db, outletId: string, code: string): void {
  const r = db.prepare('UPDATE outlets SET counter_code = ? WHERE id = ?').run(code, outletId);
  if (!r.changes) throw notFound('Shop not found');
}

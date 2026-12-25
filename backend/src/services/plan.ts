import { z } from 'zod';
import type { Db } from '../../../database/index.js';
import { addDays, daysBetween, isDateString, weekDates, weekStart } from '../domain/dates.js';
import { nearestRoute } from '../domain/geo.js';
import { rankSuggestions, type SuggestionInput } from '../domain/suggestions.js';
import { badRequest } from '../errors.js';
import { getMetrics, listOutlets } from './outlets.js';
import { slotsForDays } from './slots.js';
import type { AuthUser } from '../plugins/auth.js';
import type { PlanDay, PlanStop, StopState, Suggestion, WeekResponse, WeekScore } from '../../../shared/types.js';

export const MAX_STOPS_PER_DAY = 20;
const PLAN_HORIZON_DAYS = 45;

export const planSchema = z.object({ outletIds: z.array(z.string().min(1).max(20)).max(MAX_STOPS_PER_DAY) });

export function setPlan(db: Db, user: AuthUser, date: string, outletIds: string[], today: string): void {
  if (!isDateString(date)) throw badRequest('Bad date');
  if (date < today) throw badRequest('Past days cannot be planned');
  if (daysBetween(today, date) > PLAN_HORIZON_DAYS) throw badRequest('That is too far ahead to plan');
  const unique = [...new Set(outletIds)];
  if (unique.length) {
    const owned = db
      .prepare(`SELECT id FROM outlets WHERE bdm_id = ? AND id IN (${unique.map(() => '?').join(',')})`)
      .all(user.id, ...unique) as { id: string }[];
    if (owned.length !== unique.length) throw badRequest('One of those shops is not in your territory');
  }
  db.transaction(() => {
    db.prepare('DELETE FROM plan_stops WHERE bdm_id = ? AND date = ? AND is_demo = 0').run(user.id, date);
    const ins = db.prepare(
      'INSERT INTO plan_stops (bdm_id, date, outlet_id, position) VALUES (?,?,?,?) ON CONFLICT(bdm_id, date, outlet_id) DO UPDATE SET position = excluded.position, is_demo = 0',
    );
    unique.forEach((id, i) => ins.run(user.id, date, id, i));
  })();
}

/** Order a day's stops by nearest next shop, keeping the first stop where it is. */
export function tidyRoute(db: Db, user: AuthUser, date: string): string[] {
  const rows = db
    .prepare('SELECT p.outlet_id AS id, o.lat, o.lon FROM plan_stops p JOIN outlets o ON o.id = p.outlet_id WHERE p.bdm_id = ? AND p.date = ? ORDER BY p.position')
    .all(user.id, date) as { id: string; lat: number | null; lon: number | null }[];
  return nearestRoute(rows).map((r) => r.id);
}

interface VisitLite {
  id: string;
  outlet_id: string;
  visit_date: string;
  status: 'open' | 'met' | 'not_met';
  planned: number;
  collected: number | null;
  order_units: number | null;
  steps_done: number;
}

export function getWeek(db: Db, user: AuthUser, anchor: string, today: string): WeekResponse {
  const dates = weekDates(anchor);
  const stops = db
    .prepare('SELECT date, outlet_id FROM plan_stops WHERE bdm_id = ? AND date BETWEEN ? AND ? ORDER BY date, position')
    .all(user.id, dates[0], dates[6]) as { date: string; outlet_id: string }[];
  const visits = db
    .prepare('SELECT id, outlet_id, visit_date, status, planned, collected, order_units, steps_done FROM visits WHERE bdm_id = ? AND visit_date BETWEEN ? AND ? ORDER BY checked_in_at')
    .all(user.id, dates[0], dates[6]) as VisitLite[];

  const slots = slotsForDays(db, user.id, dates[0]!, dates[6]!);
  const wanted = new Set([...stops.map((s) => s.outlet_id), ...visits.map((v) => v.outlet_id)]);
  const outlets = new Map(listOutlets(db, { ids: [...wanted] }).map((o) => [o.id, o]));

  const days: PlanDay[] = dates.map((date) => {
    const planned = stops.filter((s) => s.date === date).map((s) => s.outlet_id);
    const dayVisits = visits.filter((v) => v.visit_date === date);
    const out: PlanStop[] = [];
    const stateOf = (v: VisitLite | undefined): StopState => (v ? (v.status === 'open' ? 'in_progress' : v.status) : 'planned');
    for (const id of planned) {
      const v = [...dayVisits].reverse().find((x) => x.outlet_id === id);
      out.push({ outlet: outlets.get(id)!, state: stateOf(v), visitId: v?.id ?? null, walkIn: false, slot: slots.get(`${date}|${id}`) ?? null });
    }
    for (const v of dayVisits) {
      if (!planned.includes(v.outlet_id) && !out.some((o) => o.outlet.id === v.outlet_id)) {
        out.push({ outlet: outlets.get(v.outlet_id)!, state: stateOf(v), visitId: v.id, walkIn: true, slot: slots.get(`${date}|${v.outlet_id}`) ?? null });
      }
    }
    return { date, stops: out.filter((s) => s.outlet) };
  });

  const met = visits.filter((v) => v.status === 'met');
  const closed = db
    .prepare("SELECT COUNT(*) AS n FROM commitments WHERE bdm_id = ? AND status = 'done' AND closed_at >= ?")
    .get(user.id, `${dates[0]}T00:00:00`) as { n: number };
  const score: WeekScore = {
    stopsPlanned: stops.length,
    stopsDone: new Set(stops.filter((s) => visits.some((v) => v.visit_date === s.date && v.outlet_id === s.outlet_id && v.status !== 'open')).map((s) => `${s.date}${s.outlet_id}`)).size,
    walkIns: days.reduce((n, d) => n + d.stops.filter((s) => s.walkIn && s.state !== 'planned').length, 0),
    collected: met.reduce((n, v) => n + (v.collected ?? 0), 0),
    orderUnits: met.reduce((n, v) => n + (v.order_units ?? 0), 0),
    conversations: met.filter((v) => v.steps_done >= 3).length,
    followUpsClosed: closed.n,
  };
  const open = visits.find((v) => v.status === 'open') ?? (db.prepare("SELECT id FROM visits WHERE bdm_id = ? AND status = 'open' LIMIT 1").get(user.id) as { id: string } | undefined);
  return { weekStart: weekStart(anchor), today, days, score, openVisitId: open?.id ?? null };
}

export function getSuggestions(db: Db, user: AuthUser, date: string, limit = 12): Suggestion[] {
  const dates = weekDates(date);
  const taken = new Set(
    [
      ...(db.prepare('SELECT outlet_id FROM plan_stops WHERE bdm_id = ? AND date BETWEEN ? AND ?').all(user.id, dates[0], dates[6]) as { outlet_id: string }[]),
      ...(db.prepare("SELECT outlet_id FROM visits WHERE bdm_id = ? AND visit_date BETWEEN ? AND ? AND status = 'met'").all(user.id, dates[0], dates[6]) as { outlet_id: string }[]),
    ].map((r) => r.outlet_id),
  );

  const rows = listOutlets(db, { bdmId: user.id }).filter((o) => !taken.has(o.id));
  const metrics = getMetrics(db);
  const due = new Map<string, { due: string; text: string }>();
  const open = db
    .prepare("SELECT outlet_id, text, due_date FROM commitments WHERE bdm_id = ? AND status = 'open' AND due_date <= ? ORDER BY due_date")
    .all(user.id, addDays(dates[6]!, 0)) as { outlet_id: string; text: string; due_date: string }[];
  for (const c of open) if (!due.has(c.outlet_id)) due.set(c.outlet_id, { due: c.due_date, text: c.text.toLowerCase() });

  const inputs: SuggestionInput[] = rows.map((o) => ({
    id: o.id,
    name: o.name,
    status: o.status,
    metrics: metrics.byOutlet.get(o.id)!,
    lastSeen: o.lastSeen,
    followUpDue: due.get(o.id)?.due ?? null,
    followUpText: due.get(o.id)?.text ?? null,
  }));
  const byId = new Map(rows.map((o) => [o.id, o]));
  return rankSuggestions(inputs, date, limit).map((s) => ({ outlet: byId.get(s.outletId)!, reason: s.reason, kind: s.kind }));
}

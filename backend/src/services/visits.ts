import { z } from 'zod';
import type { Db } from '../../../database/index.js';
import { addDays, istDate } from '../domain/dates.js';
import { codesMatch } from '../domain/pin.js';
import { AMBIGUITY_FLOOR_M, verifyCheckIn, type Verification } from '../domain/verification.js';
import { evidenceOf } from '../../../shared/trust.js';
import { getOutletRecord, commitmentRows } from './outlets.js';
import { pinsNear } from '../services/outlet-geo.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../errors.js';
import { HELP_LABELS } from '../../../shared/checklists.js';
import type { AuthUser } from '../plugins/auth.js';
import type { CheckInResponse, CommitmentRow, VisitDetail, VisitSteps, VisitSummary, NotMetReason, ShopConfirmation, SlotStatus } from '../../../shared/types.js';

/* ---------- request schemas ---------- */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const instant = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Not a valid time');

export const checkInSchema = z.object({
  id: z.string().uuid(),
  outletId: z.string().min(1).max(20),
  at: instant,
  gps: z
    .object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), accuracyM: z.number().min(0).max(100_000) })
    .nullish(),
  code: z.string().max(20).nullish(),
});

const stepBase = { done: z.boolean() };
const money = z.number().int().min(0).max(100_000_000);

export const stepsSchema = z.object({
  review: z.object({ ...stepBase }),
  blockers: z.object({ ...stepBase, reasons: z.array(z.string().max(30)).max(12), none: z.boolean().optional(), note: z.string().max(300).optional() }),
  help: z.object({ ...stepBase, actions: z.array(z.string().max(30)).max(12), dueDate: isoDate.optional(), note: z.string().max(300).optional() }),
  collect: z.object({ ...stepBase, status: z.enum(['collected', 'nothing_due', 'promised']).optional(), amount: money.optional(), promisedDate: isoDate.optional() }),
  order: z.object({ ...stepBase, status: z.enum(['placed', 'promised', 'none']).optional(), units: z.number().int().min(0).max(100_000).optional(), expectedDate: isoDate.optional() }),
});

export const completeSchema = z
  .object({
    at: instant,
    result: z.enum(['met', 'not_met']),
    notMetReason: z.enum(['closed', 'owner_away', 'declined', 'other']).optional(),
    steps: stepsSchema.optional(),
    note: z.string().max(500).optional(),
    revisitDate: isoDate.optional(),
  })
  .refine((v) => v.result === 'not_met' || v.steps, { message: 'steps are required when the owner was met', path: ['steps'] })
  .refine((v) => v.result === 'met' || v.notMetReason, { message: 'Say why the meeting did not happen', path: ['notMetReason'] });

/* ---------- row mapping ---------- */

interface VisitRecord {
  id: string;
  bdm_id: string;
  outlet_id: string;
  visit_date: string;
  planned: number;
  status: 'open' | 'met' | 'not_met';
  checked_in_at: string;
  received_at: string;
  completed_at: string | null;
  clock_adjusted: number;
  gps_lat: number | null;
  gps_lon: number | null;
  gps_accuracy_m: number | null;
  distance_m: number | null;
  code_matched: number;
  verification: Verification;
  not_met_reason: NotMetReason | null;
  steps_json: string | null;
  steps_done: number;
  collected: number | null;
  order_units: number | null;
  note: string | null;
  is_demo: number;
  slot_id: string | null;
  shop_confirmation: ShopConfirmation | null;
  shop_responded_at: string | null;
  slot_status: SlotStatus | null;
  outlet_name: string;
  outlet_type: string;
  bdm_name: string;
}

export const VISIT_SELECT = `
  SELECT v.*, o.name AS outlet_name, o.type AS outlet_type, u.name AS bdm_name, s.status AS slot_status
  FROM visits v JOIN outlets o ON o.id = v.outlet_id JOIN users u ON u.id = v.bdm_id LEFT JOIN slots s ON s.id = v.slot_id`;

export function toSummary(r: VisitRecord): VisitSummary {
  const mins = r.completed_at ? Math.max(0, Math.round((Date.parse(r.completed_at) - Date.parse(r.checked_in_at)) / 60_000)) : null;
  return {
    id: r.id,
    outletId: r.outlet_id,
    outletName: r.outlet_name,
    outletType: r.outlet_type,
    bdmId: r.bdm_id,
    bdmName: r.bdm_name,
    date: r.visit_date,
    checkedInAt: r.checked_in_at,
    completedAt: r.completed_at,
    durationMins: mins,
    status: r.status,
    verification: r.verification,
    trust: evidenceOf(r.verification, r.shop_confirmation),
    shopConfirmation: r.shop_confirmation,
    slotStatus: r.slot_status,
    distanceM: r.distance_m,
    accuracyM: r.gps_accuracy_m,
    stepsDone: r.steps_done,
    collected: r.collected,
    orderUnits: r.order_units,
    planned: !!r.planned,
    isDemo: !!r.is_demo,
    clockAdjusted: !!r.clock_adjusted,
  };
}

function loadVisit(db: Db, id: string): VisitRecord {
  const r = db.prepare(`${VISIT_SELECT} WHERE v.id = ?`).get(id) as VisitRecord | undefined;
  if (!r) throw notFound('Visit not found');
  return r;
}

export function getVisit(db: Db, id: string, user: AuthUser, today: string): VisitDetail {
  const r = loadVisit(db, id);
  if (user.role === 'bdm' && r.bdm_id !== user.id) throw forbidden();
  return {
    ...toSummary(r),
    steps: r.steps_json ? (JSON.parse(r.steps_json) as VisitSteps) : null,
    notMetReason: r.not_met_reason,
    note: r.note,
    commitments: commitmentRows(db, 'c.visit_id = ?', [id], today),
  };
}

/* ---------- time handling ---------- */

/**
 * The device clock is trusted only when it is plausible: not in the future and
 * not more than a day and a half old (a phone that was offline over a weekend
 * still syncs). Otherwise the server's own time is used and the visit is
 * marked clock_adjusted so the manager can see it.
 */
export function resolveTime(clientAt: string, now: Date): { iso: string; adjusted: boolean } {
  const t = Date.parse(clientAt);
  const nowMs = now.getTime();
  if (t > nowMs + 2 * 60_000 || t < nowMs - 36 * 3_600_000) return { iso: now.toISOString(), adjusted: true };
  return { iso: new Date(t).toISOString(), adjusted: false };
}

/* ---------- check in ---------- */

export function checkIn(db: Db, user: AuthUser, input: z.infer<typeof checkInSchema>, now = new Date()): CheckInResponse {
  const existing = db.prepare('SELECT id, bdm_id FROM visits WHERE id = ?').get(input.id) as { id: string; bdm_id: string } | undefined;
  if (existing) {
    if (existing.bdm_id !== user.id) throw conflict('That visit id is already in use', 'id_in_use');
    const r = loadVisit(db, existing.id);
    return { visit: toSummary(r), needsCode: r.verification === 'ambiguous', codeRejected: false };
  }

  const outlet = getOutletRecord(db, input.outletId);
  if (outlet.bdm_id !== user.id) throw forbidden('This shop is in another BDM’s territory');

  const open = db.prepare("SELECT id, outlet_id FROM visits WHERE bdm_id = ? AND status = 'open' LIMIT 1").get(user.id) as { id: string; outlet_id: string } | undefined;
  if (open) throw new AppError(409, 'open_visit', 'You already have a visit in progress', { visitId: open.id, outletId: open.outlet_id });

  const t = resolveTime(input.at, now);
  const date = istDate(new Date(t.iso));
  const gps = input.gps ?? null;
  const codeGiven = !!input.code && input.code.trim() !== '';
  const codeMatched = codeGiven && codesMatch(input.code!, outlet.counter_code);
  const twinIds = new Set((JSON.parse(outlet.twins_json) as { id: string }[]).map((t) => t.id));
  // A twin is the same counter under another record, so it cannot be mistaken for a different shop.
  const others = gps ? pinsNear(db, gps.lat, gps.lon, Math.max(AMBIGUITY_FLOOR_M, gps.accuracyM), outlet.id).filter((p) => !twinIds.has(p.id)) : [];
  const result = verifyCheckIn({ outlet: { id: outlet.id, lat: outlet.lat, lon: outlet.lon }, gps, codeMatched, otherPins: others });
  const planned = !!db.prepare('SELECT 1 FROM plan_stops WHERE bdm_id = ? AND date = ? AND outlet_id = ?').get(user.id, date, outlet.id);
  const slot = db.prepare("SELECT id FROM slots WHERE outlet_id = ? AND slot_date = ? AND status IN ('requested','confirmed') ORDER BY requested_at DESC LIMIT 1").get(outlet.id, date) as { id: string } | undefined;

  db.prepare(
    `INSERT INTO visits (id, bdm_id, outlet_id, visit_date, planned, status, checked_in_at, received_at, clock_adjusted,
       gps_lat, gps_lon, gps_accuracy_m, distance_m, code_matched, verification, slot_id)
     VALUES (?,?,?,?,?,'open',?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    input.id, user.id, outlet.id, date, planned ? 1 : 0, t.iso, now.toISOString(), t.adjusted ? 1 : 0,
    gps?.lat ?? null, gps?.lon ?? null, gps?.accuracyM ?? null, result.distanceM, codeMatched ? 1 : 0, result.verification, slot?.id ?? null,
  );

  return { visit: toSummary(loadVisit(db, input.id)), needsCode: result.verification === 'ambiguous', codeRejected: codeGiven && !codeMatched };
}

/** Adds the counter code after check-in, for shops that share a wall. Open visits only. */
export function confirmCode(db: Db, user: AuthUser, visitId: string, code: string): CheckInResponse {
  const r = loadVisit(db, visitId);
  if (r.bdm_id !== user.id) throw forbidden();
  if (r.status !== 'open') throw conflict('This visit is already finished');
  const outlet = getOutletRecord(db, r.outlet_id);
  if (!codesMatch(code, outlet.counter_code)) return { visit: toSummary(r), needsCode: r.verification === 'ambiguous', codeRejected: true };
  db.prepare("UPDATE visits SET code_matched = 1, verification = 'counter_confirmed' WHERE id = ?").run(visitId);
  return { visit: toSummary(loadVisit(db, visitId)), needsCode: false, codeRejected: false };
}

/* ---------- complete ---------- */

const NOT_MET_TEXT: Record<NotMetReason, string> = {
  closed: 'Shop was closed. Try again',
  owner_away: 'Owner was away. Try again',
  declined: 'Owner had no time. Try again',
  other: 'Could not meet. Try again',
};

export function completeVisit(db: Db, user: AuthUser, visitId: string, input: z.infer<typeof completeSchema>, now = new Date()): VisitSummary {
  const r = loadVisit(db, visitId);
  if (r.bdm_id !== user.id) throw forbidden();
  if (r.status !== 'open') return toSummary(r); // a retry after a dropped response

  const t = resolveTime(input.at, now);
  const completedAt = Date.parse(t.iso) < Date.parse(r.checked_in_at) ? now.toISOString() : t.iso;
  const steps = input.steps as VisitSteps | undefined;
  const met = input.result === 'met';
  const stepsDone = met && steps ? Object.values(steps).filter((s) => s.done).length : 0;
  const collected = met && steps?.collect.status === 'collected' ? (steps.collect.amount ?? 0) : null;
  const orderUnits = met && steps?.order.status === 'placed' ? (steps.order.units ?? 0) : null;
  const created = now.toISOString();

  db.transaction(() => {
    db.prepare(
      `UPDATE visits SET status = ?, completed_at = ?, not_met_reason = ?, steps_json = ?, steps_done = ?, collected = ?, order_units = ?, note = ?,
         shop_confirmation = 'pending'
       WHERE id = ?`,
    ).run(input.result, completedAt, met ? null : (input.notMetReason ?? 'other'), met ? JSON.stringify(steps) : null, stepsDone, collected, orderUnits, input.note?.trim() || null, visitId);

    if (r.slot_id) db.prepare("UPDATE slots SET status = 'done' WHERE id = ?").run(r.slot_id);
    const add = db.prepare('INSERT INTO commitments (visit_id, outlet_id, bdm_id, kind, text, due_date, created_at) VALUES (?,?,?,?,?,?,?)');
    if (met && steps) {
      const due = steps.help.dueDate ?? addDays(r.visit_date, 7);
      for (const a of steps.help.actions) add.run(visitId, r.outlet_id, r.bdm_id, 'help', HELP_LABELS[a] ?? a, due, created);
      if (steps.collect.status === 'promised') add.run(visitId, r.outlet_id, r.bdm_id, 'collection', 'Collect payment the owner promised', steps.collect.promisedDate ?? addDays(r.visit_date, 7), created);
      if (steps.order.status === 'promised') add.run(visitId, r.outlet_id, r.bdm_id, 'order', 'Get the order the owner promised', steps.order.expectedDate ?? addDays(r.visit_date, 7), created);
    } else if (!met) {
      add.run(visitId, r.outlet_id, r.bdm_id, 'revisit', NOT_MET_TEXT[input.notMetReason ?? 'other'], input.revisitDate ?? addDays(r.visit_date, 2), created);
    }
  })();

  return toSummary(loadVisit(db, visitId));
}

export function setCommitmentStatus(db: Db, user: AuthUser, id: number, status: 'done' | 'dropped' | 'open', now = new Date()): CommitmentRow {
  const c = db.prepare('SELECT id, bdm_id, outlet_id FROM commitments WHERE id = ?').get(id) as { id: number; bdm_id: string; outlet_id: string } | undefined;
  if (!c) throw notFound('Follow-up not found');
  if (user.role === 'bdm' && c.bdm_id !== user.id) throw forbidden();
  db.prepare('UPDATE commitments SET status = ?, closed_at = ? WHERE id = ?').run(status, status === 'open' ? null : now.toISOString(), id);
  const [row] = commitmentRows(db, 'c.id = ?', [id], istDate(now));
  if (!row) throw badRequest('Could not read follow-up');
  return row;
}

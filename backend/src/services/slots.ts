import { z } from 'zod';
import type { Db } from '../../../database/index.js';
import { daysBetween, isDateString } from '../domain/dates.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import type { AuthUser } from '../plugins/auth.js';
import type { SlotInfo, SlotPart, SlotStatus } from '../../../shared/types.js';

const BOOK_AHEAD_DAYS = 30;

export const bookSchema = z.object({
  id: z.string().uuid(),
  outletId: z.string().min(1).max(20),
  date: z.string().refine(isDateString, 'Use a date like 2026-08-14'),
  part: z.enum(['morning', 'afternoon', 'evening']),
});

interface SlotRow {
  id: string;
  outlet_id: string;
  bdm_id: string;
  slot_date: string;
  part: SlotPart;
  status: SlotStatus;
}

export const toSlot = (r: SlotRow): SlotInfo => ({ id: r.id, date: r.slot_date, part: r.part, status: r.status });

/** A BDM asks a shop for a visit window. Also puts the shop on that day's plan, so it is one action, not two. */
export function bookSlot(db: Db, user: AuthUser, input: z.infer<typeof bookSchema>, today: string, now = new Date()): SlotInfo {
  const existing = db.prepare('SELECT * FROM slots WHERE id = ?').get(input.id) as SlotRow | undefined;
  if (existing) {
    if (existing.bdm_id !== user.id) throw conflict('That booking id is already in use', 'id_in_use');
    return toSlot(existing); // a retry after a dropped response
  }
  const owned = db.prepare('SELECT 1 FROM outlets WHERE id = ? AND bdm_id = ?').get(input.outletId, user.id);
  if (!owned) throw forbidden('This shop is in another BDM’s territory');
  if (input.date < today) throw badRequest('That day has passed');
  if (daysBetween(today, input.date) > BOOK_AHEAD_DAYS) throw badRequest(`Book at most ${BOOK_AHEAD_DAYS} days ahead`);

  db.transaction(() => {
    // A new request for the same day replaces the old one, so a shop only ever sees one question per day.
    db.prepare("UPDATE slots SET status = 'cancelled' WHERE outlet_id = ? AND slot_date = ? AND status IN ('requested','confirmed','declined')").run(input.outletId, input.date);
    db.prepare("INSERT INTO slots (id, outlet_id, bdm_id, slot_date, part, status, requested_at) VALUES (?,?,?,?,?,'requested',?)").run(
      input.id, input.outletId, user.id, input.date, input.part, now.toISOString(),
    );
    db.prepare(
      `INSERT OR IGNORE INTO plan_stops (bdm_id, date, outlet_id, position)
       VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM plan_stops WHERE bdm_id = ? AND date = ?))`,
    ).run(user.id, input.date, input.outletId, user.id, input.date);
  })();
  return { id: input.id, date: input.date, part: input.part, status: 'requested' };
}

export function cancelSlot(db: Db, user: AuthUser, slotId: string): SlotInfo {
  const r = db.prepare('SELECT * FROM slots WHERE id = ?').get(slotId) as SlotRow | undefined;
  if (!r) throw notFound('Booking not found');
  if (r.bdm_id !== user.id) throw forbidden();
  if (r.status === 'done') throw conflict('That visit already happened');
  db.prepare("UPDATE slots SET status = 'cancelled' WHERE id = ?").run(slotId);
  return toSlot({ ...r, status: 'cancelled' });
}

/** The latest live booking for each shop-and-day, for the week view. */
export function slotsForDays(db: Db, bdmId: string, from: string, to: string): Map<string, SlotInfo> {
  const rows = db
    .prepare("SELECT * FROM slots WHERE bdm_id = ? AND slot_date BETWEEN ? AND ? AND status != 'cancelled' ORDER BY requested_at")
    .all(bdmId, from, to) as SlotRow[];
  return new Map(rows.map((r) => [`${r.slot_date}|${r.outlet_id}`, toSlot(r)]));
}

/** The next booking asked for or agreed with a shop. */
export function nextSlot(db: Db, outletId: string, today: string): SlotInfo | null {
  const r = db
    .prepare("SELECT * FROM slots WHERE outlet_id = ? AND slot_date >= ? AND status IN ('requested','confirmed','declined') ORDER BY slot_date, requested_at DESC LIMIT 1")
    .get(outletId, today) as SlotRow | undefined;
  return r ? toSlot(r) : null;
}


import { z } from 'zod';
import type { Db } from '../../../database/index.js';
import { badRequest, conflict, notFound } from '../errors.js';
import type { StoreHome, StoreSlotRequest, StoreVisitCheck } from '../../../shared/types.js';
import type { SlotPart, SlotStatus } from '../../../shared/types.js';

export const answerSchema = z.object({ answer: z.enum(['yes', 'no']) });

interface SlotWithBdm {
  id: string;
  slot_date: string;
  part: SlotPart;
  status: SlotStatus;
  bdm_name: string;
}

const asRequest = (r: SlotWithBdm): StoreSlotRequest => ({ id: r.id, date: r.slot_date, part: r.part, status: r.status, bdmName: r.bdm_name });

/** Everything a shop is asked: very little, by design. Two kinds of yes or no. */
export function storeHome(db: Db, outletId: string, today: string): StoreHome {
  const shop = db.prepare('SELECT id, name, town, owner_name FROM outlets WHERE id = ?').get(outletId) as
    | { id: string; name: string; town: string; owner_name: string | null }
    | undefined;
  if (!shop) throw notFound('Shop not found');

  const slots = db
    .prepare(
      `SELECT s.id, s.slot_date, s.part, s.status, u.name AS bdm_name FROM slots s JOIN users u ON u.id = s.bdm_id
       WHERE s.outlet_id = ? AND s.slot_date >= ? AND s.status IN ('requested','confirmed') ORDER BY s.slot_date, s.part`,
    )
    .all(outletId, today) as SlotWithBdm[];

  const checks = db
    .prepare(
      `SELECT v.id AS visit_id, v.visit_date, v.status, u.name AS bdm_name FROM visits v JOIN users u ON u.id = v.bdm_id
       WHERE v.outlet_id = ? AND v.shop_confirmation = 'pending' AND v.status != 'open' ORDER BY v.visit_date DESC LIMIT 20`,
    )
    .all(outletId) as { visit_id: string; visit_date: string; status: 'met' | 'not_met'; bdm_name: string }[];

  const history = db
    .prepare(
      `SELECT v.visit_date, v.shop_confirmation AS answer, u.name AS bdm_name FROM visits v JOIN users u ON u.id = v.bdm_id
       WHERE v.outlet_id = ? AND v.shop_confirmation IN ('yes','no') ORDER BY v.shop_responded_at DESC LIMIT 6`,
    )
    .all(outletId) as { visit_date: string; answer: 'yes' | 'no'; bdm_name: string }[];

  return {
    shop: { id: shop.id, name: shop.name, town: shop.town, ownerName: shop.owner_name },
    requests: slots.filter((s) => s.status === 'requested').map(asRequest),
    upcoming: slots.filter((s) => s.status === 'confirmed').map(asRequest),
    visitChecks: checks.map((c): StoreVisitCheck => ({ visitId: c.visit_id, bdmName: c.bdm_name, date: c.visit_date, outcome: c.status })),
    history: history.map((h) => ({ date: h.visit_date, bdmName: h.bdm_name, answer: h.answer })),
  };
}

/** The shop says yes or no to a time. They can change their mind until the day. */
export function answerSlot(db: Db, outletId: string, slotId: string, answer: 'yes' | 'no', today: string, now = new Date()): void {
  const s = db.prepare('SELECT outlet_id, slot_date, status FROM slots WHERE id = ?').get(slotId) as { outlet_id: string; slot_date: string; status: SlotStatus } | undefined;
  if (!s || s.outlet_id !== outletId) throw notFound('Request not found');
  if (s.status === 'cancelled') throw conflict('The BDM has cancelled this request');
  if (s.status === 'done') throw conflict('That visit already happened');
  if (s.slot_date < today) throw badRequest('That day has passed');
  db.prepare('UPDATE slots SET status = ?, responded_at = ? WHERE id = ?').run(answer === 'yes' ? 'confirmed' : 'declined', now.toISOString(), slotId);
}

/** The shop says whether the BDM really came. The answer is final, so it cannot be pressed out of them later. */
export function answerVisit(db: Db, outletId: string, visitId: string, answer: 'yes' | 'no', now = new Date()): void {
  const v = db.prepare('SELECT outlet_id, status, shop_confirmation FROM visits WHERE id = ?').get(visitId) as
    | { outlet_id: string; status: string; shop_confirmation: string | null }
    | undefined;
  if (!v || v.outlet_id !== outletId || v.status === 'open') throw notFound('Visit not found');
  if (v.shop_confirmation !== 'pending') throw conflict('You have already answered this one', 'already_answered');
  db.prepare('UPDATE visits SET shop_confirmation = ?, shop_responded_at = ? WHERE id = ?').run(answer, now.toISOString(), visitId);
}


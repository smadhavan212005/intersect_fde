import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireBdm, requireStaff } from '../plugins/auth.js';
import { isDateString, istDate } from '../domain/dates.js';
import { badRequest, forbidden } from '../errors.js';
import { getOutletDetail, listOutlets, commitmentRows } from '../services/outlets.js';
import { getSuggestions, getWeek, planSchema, setPlan, tidyRoute } from '../services/plan.js';
import { bookSchema, bookSlot, cancelSlot } from '../services/slots.js';
import { checkIn, checkInSchema, completeSchema, completeVisit, confirmCode, getVisit, setCommitmentStatus } from '../services/visits.js';

const dateParam = z.string().refine(isDateString, 'Use a date like 2026-08-14');
const optionalDate = z.object({ date: dateParam.optional() });

export function bdmRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  app.get('/week', async (req) => {
    const user = requireBdm(req);
    const today = istDate();
    const { date } = optionalDate.parse(req.query);
    return getWeek(db, user, date ?? today, today);
  });

  app.put('/plan/:date', async (req) => {
    const user = requireBdm(req);
    const date = dateParam.parse((req.params as { date: string }).date);
    const { outletIds } = planSchema.parse(req.body);
    setPlan(db, user, date, outletIds, istDate());
    return { ok: true };
  });

  app.post('/plan/:date/tidy', async (req) => {
    const user = requireBdm(req);
    const date = dateParam.parse((req.params as { date: string }).date);
    const ids = tidyRoute(db, user, date);
    setPlan(db, user, date, ids, istDate());
    return { outletIds: ids };
  });

  app.get('/suggestions', async (req) => {
    const user = requireBdm(req);
    const q = z.object({ date: dateParam.optional(), limit: z.coerce.number().int().min(1).max(40).optional() }).parse(req.query);
    return getSuggestions(db, user, q.date ?? istDate(), q.limit ?? 12);
  });

  app.get('/outlets', async (req) => {
    const user = requireBdm(req);
    return listOutlets(db, { bdmId: user.id });
  });

  app.get('/outlets/:id', async (req) => {
    const user = requireStaff(req);
    const detail = getOutletDetail(db, (req.params as { id: string }).id, istDate());
    if (user.role === 'bdm' && !listOutlets(db, { bdmId: user.id }).some((o) => o.id === detail.id)) throw forbidden('This shop is in another BDM’s territory');
    return detail;
  });

  app.post('/visits/check-in', async (req) => {
    const user = requireBdm(req);
    return checkIn(db, user, checkInSchema.parse(req.body));
  });

  app.get('/visits/:id', async (req) => getVisit(db, (req.params as { id: string }).id, requireStaff(req), istDate()));

  app.post('/visits/:id/code', async (req) => {
    const user = requireBdm(req);
    const { code } = z.object({ code: z.string().min(1).max(20) }).parse(req.body);
    return confirmCode(db, user, (req.params as { id: string }).id, code);
  });

  app.post('/visits/:id/complete', async (req) => {
    const user = requireBdm(req);
    const body = completeSchema.parse(req.body);
    return completeVisit(db, user, (req.params as { id: string }).id, body);
  });

  // Asking a shop for a visit window. The shop answers on its own screen.
  app.post('/slots', async (req) => bookSlot(db, requireBdm(req), bookSchema.parse(req.body), istDate()));
  app.post('/slots/:id/cancel', async (req) => cancelSlot(db, requireBdm(req), (req.params as { id: string }).id));

  app.get('/follow-ups', async (req) => {
    const user = requireBdm(req);
    return commitmentRows(db, "c.bdm_id = ? AND c.status = 'open'", [user.id], istDate());
  });

  app.patch('/follow-ups/:id', async (req) => {
    const user = requireStaff(req);
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id)) throw badRequest('Bad id');
    const { status } = z.object({ status: z.enum(['open', 'done', 'dropped']) }).parse(req.body);
    return setCommitmentStatus(db, user, id, status);
  });
}

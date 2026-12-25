import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../app.js';
import { requireStore } from '../plugins/auth.js';
import { istDate } from '../domain/dates.js';
import { answerSchema, answerSlot, answerVisit, storeHome } from '../services/store.js';

/** Everything a shop can do: see its own questions and answer yes or no. */
export function storeRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  app.get('/store/home', async (req) => storeHome(db, requireStore(req).outletId, istDate()));

  app.post('/store/slots/:id/answer', async (req) => {
    const shop = requireStore(req);
    const { answer } = answerSchema.parse(req.body);
    answerSlot(db, shop.outletId, (req.params as { id: string }).id, answer, istDate());
    return { ok: true };
  });

  app.post('/store/visits/:id/answer', async (req) => {
    const shop = requireStore(req);
    const { answer } = answerSchema.parse(req.body);
    answerVisit(db, shop.outletId, (req.params as { id: string }).id, answer);
    return { ok: true };
  });
}

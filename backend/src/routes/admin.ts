import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireAdmin } from '../plugins/auth.js';
import { addDays, isDateString, istDate, weekStart } from '../domain/dates.js';
import { randomCounterCode } from '../domain/pin.js';
import { notFound } from '../errors.js';
import { buildAudit } from '../services/audit.js';
import { clearDemo, generateDemo } from '../services/demo.js';
import { importBilling, neglected, resetStorePin, overview, pinSuggestion, resetPin, rotateCode, setPin, stickers } from '../services/admin.js';
import { listOutlets } from '../services/outlets.js';
import { VISIT_SELECT, toSummary } from '../services/visits.js';
import type { AuditResponse, VisitSummary } from '../../../shared/types.js';

const date = z.string().refine(isDateString, 'Use a date like 2026-08-14');

export function adminRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;
  let auditCache: { at: number; value: AuditResponse } | null = null;

  app.get('/admin/overview', async (req) => {
    requireAdmin(req);
    const today = istDate();
    const q = z.object({ from: date.optional(), to: date.optional() }).parse(req.query);
    return overview(db, q.from ?? weekStart(today), q.to ?? today, today);
  });

  app.get('/admin/visits', async (req) => {
    requireAdmin(req);
    const q = z
      .object({
        from: date.optional(),
        to: date.optional(),
        bdm: z.string().max(20).optional(),
        trust: z.enum(['strong', 'partial', 'weak']).optional(),
        disputed: z.enum(['1']).optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(req.query);
    const today = istDate();
    const where: string[] = ['v.visit_date BETWEEN ? AND ?'];
    const params: unknown[] = [q.from ?? addDays(today, -6), q.to ?? today];
    if (q.bdm) {
      where.push('v.bdm_id = ?');
      params.push(q.bdm);
    }
    const clause = where.join(' AND ');
    // The overall read depends on the shop's answer as well as the location, so it is filtered here rather than in SQL.
    const rows = db.prepare(`${VISIT_SELECT} WHERE ${clause} ORDER BY v.checked_in_at DESC`).all(...params) as Parameters<typeof toSummary>[0][];
    const all: VisitSummary[] = rows.map(toSummary).filter((v) => (!q.trust || v.trust === q.trust) && (!q.disputed || v.shopConfirmation === 'no'));
    return { total: all.length, visits: all.slice(q.offset, q.offset + q.limit) };
  });

  app.get('/admin/neglected', async (req) => {
    requireAdmin(req);
    return neglected(db, istDate());
  });

  app.get('/admin/audit', async (req) => {
    requireAdmin(req);
    if (!auditCache || Date.now() - auditCache.at > 5 * 60_000) auditCache = { at: Date.now(), value: buildAudit(db) };
    return auditCache.value;
  });

  app.get('/admin/users', async (req) => {
    requireAdmin(req);
    return db.prepare("SELECT id, name, territory, phone, pin_set_at AS pinSetAt FROM users WHERE role = 'bdm' ORDER BY name").all();
  });

  app.post('/admin/users/:id/pin', async (req) => {
    requireAdmin(req);
    const body = z.object({ pin: z.string().regex(/^\d{4}$/, 'PIN is four digits').optional() }).parse(req.body ?? {});
    return { pin: resetPin(db, (req.params as { id: string }).id, body.pin) };
  });

  app.get('/admin/outlets', async (req) => {
    requireAdmin(req);
    const q = z.object({ q: z.string().max(60).optional(), town: z.string().max(40).optional() }).parse(req.query);
    const needle = q.q?.trim().toLowerCase();
    return listOutlets(db)
      .filter((o) => (!q.town || o.town === q.town) && (!needle || o.name.toLowerCase().includes(needle) || o.id.toLowerCase() === needle))
      .slice(0, 50);
  });

  app.get('/admin/outlets/:id/pin', async (req) => {
    requireAdmin(req);
    return pinSuggestion(db, (req.params as { id: string }).id);
  });

  app.post('/admin/outlets/:id/pin', async (req) => {
    requireAdmin(req);
    const b = z.object({ lat: z.number(), lon: z.number() }).parse(req.body);
    setPin(db, (req.params as { id: string }).id, b.lat, b.lon);
    return { ok: true };
  });

  app.post('/admin/outlets/:id/store-pin', async (req) => {
    requireAdmin(req);
    const body = z.object({ pin: z.string().regex(/^\d{4}$/, 'PIN is four digits').optional() }).parse(req.body ?? {});
    return { pin: resetStorePin(db, (req.params as { id: string }).id, body.pin) };
  });

  app.post('/admin/outlets/:id/code', async (req) => {
    requireAdmin(req);
    const code = randomCounterCode();
    rotateCode(db, (req.params as { id: string }).id, code);
    return { code };
  });

  app.post('/admin/import/billing', async (req) => {
    requireAdmin(req);
    if (typeof req.body !== 'string') throw notFound('Send the file as text/csv');
    const result = importBilling(db, req.body);
    auditCache = null;
    return result;
  });

  app.get('/admin/stickers', async (req) => {
    requireAdmin(req);
    const q = z.object({ town: z.string().max(40).optional(), crowded: z.enum(['1', '0']).optional(), limit: z.coerce.number().int().min(1).max(300).default(60) }).parse(req.query);
    return stickers(db, { town: q.town, crowdedOnly: q.crowded === '1', limit: q.limit });
  });

  app.post('/admin/demo', async (req) => {
    requireAdmin(req);
    if (!ctx.config.demoMode) throw notFound('Demo data is switched off');
    return generateDemo(db, istDate());
  });

  app.delete('/admin/demo', async (req) => {
    requireAdmin(req);
    clearDemo(db);
    return { ok: true };
  });
}

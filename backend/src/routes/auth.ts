import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { COOKIE, gateOpen, openGate, requireUser, setSessionCookie } from '../plugins/auth.js';
import { hashPin, verifyPin } from '../domain/pin.js';
import { istDate } from '../domain/dates.js';
import { AppError, forbidden } from '../errors.js';
import { getMetrics } from '../services/outlets.js';
import { regionById } from '../../../shared/regions.js';
import type { AuthConfig, DirectoryEntry, MeResponse } from '../../../shared/types.js';

const loginSchema = z.object({
  role: z.enum(['bdm', 'admin', 'store']),
  id: z.string().min(1).max(20),
  pin: z.string().regex(/^\d{4,8}$/, 'PIN is 4 to 8 digits'),
});

const MAX_FAILS = 5;
const LOCK_MS = 5 * 60_000;
/** Checked against when the account does not exist, so a wrong choice and a wrong PIN take the same time. */
const DUMMY_HASH = hashPin('0000');
const digest = (s: string) => createHash('sha256').update(s).digest();

export function authRoutes(app: FastifyInstance, ctx: AppContext): void {
  const fails = new Map<string, { n: number; until: number }>();

  app.get('/auth/config', async (req): Promise<AuthConfig> => ({
    gateRequired: !!ctx.config.accessCode,
    gateOpen: gateOpen(ctx, req),
    demoMode: ctx.config.demoMode,
    pinHint: ctx.config.demoMode ? ctx.config.defaultPin : null,
  }));

  app.post('/auth/gate', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!ctx.config.accessCode) return { ok: true };
    const { code } = z.object({ code: z.string().max(100) }).parse(req.body);
    if (!timingSafeEqual(digest(code), digest(ctx.config.accessCode))) throw new AppError(401, 'bad_access_code', 'That access code is not right');
    openGate(ctx, req, reply);
    return { ok: true };
  });

  /**
   * The people and shops the sign-in screen offers. Only names and a town: never a phone number or an owner.
   * With an access code set, nothing is listed until the device has entered it.
   */
  app.get('/auth/directory', async (req): Promise<DirectoryEntry[]> => {
    if (!gateOpen(ctx, req)) throw forbidden('Enter the access code first');
    const q = z
      .object({ role: z.enum(['bdm', 'admin', 'store']), region: z.string().max(20).optional(), search: z.string().max(60).optional() })
      .parse(req.query);

    if (q.role === 'admin') {
      return (ctx.db.prepare("SELECT id, name, title AS detail FROM users WHERE role = 'admin' ORDER BY id").all() as DirectoryEntry[]);
    }
    const region = regionById(q.region ?? '');
    if (!region) throw new AppError(400, 'invalid', 'Pick a region');
    const marks = region.towns.map(() => '?').join(',');
    if (q.role === 'bdm') {
      return ctx.db.prepare(`SELECT id, name, territory AS detail FROM users WHERE role = 'bdm' AND territory IN (${marks}) ORDER BY territory, name`).all(...region.towns) as DirectoryEntry[];
    }
    const needle = q.search?.trim().toLowerCase();
    const rows = ctx.db.prepare(`SELECT id, name, town AS detail FROM outlets WHERE town IN (${marks}) ORDER BY town, name`).all(...region.towns) as DirectoryEntry[];
    return needle ? rows.filter((r) => r.name.toLowerCase().includes(needle) || r.id.toLowerCase() === needle) : rows;
  });

  app.post('/auth/login', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!gateOpen(ctx, req)) throw forbidden('Enter the access code first');
    const body = loginSchema.parse(req.body);
    const row =
      body.role === 'store'
        ? (ctx.db.prepare('SELECT id, pin_hash FROM outlets WHERE id = ?').get(body.id) as { id: string; pin_hash: string | null } | undefined)
        : (ctx.db.prepare('SELECT id, pin_hash FROM users WHERE id = ? AND role = ?').get(body.id, body.role) as { id: string; pin_hash: string | null } | undefined);

    const key = `${body.role}:${body.id}`;
    const state = row ? (fails.get(key) ?? { n: 0, until: 0 }) : { n: 0, until: 0 };
    if (row && state.until > Date.now()) {
      throw new AppError(429, 'locked', 'Too many wrong PINs. Try again in a few minutes, or ask the head office to reset it.');
    }
    const ok = !!row?.pin_hash && verifyPin(body.pin, row.pin_hash);
    if (!ok) {
      if (!row?.pin_hash) verifyPin(body.pin, DUMMY_HASH);
      if (row) {
        state.n += 1;
        if (state.n >= MAX_FAILS) {
          state.n = 0;
          state.until = Date.now() + LOCK_MS;
        }
        fails.set(key, state);
      }
      throw new AppError(401, 'bad_pin', 'That PIN is not right');
    }
    fails.delete(key);
    setSessionCookie(ctx, req, reply, row!.id);
    return { ok: true };
  });

  app.post('/auth/logout', async (_req, reply) => {
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/me', async (req): Promise<MeResponse> => {
    const user = requireUser(req);
    const months = getMetrics(ctx.db).months;
    return {
      user: { id: user.id, name: user.name, role: user.role, title: user.title, territory: user.territory },
      demoMode: ctx.config.demoMode,
      today: istDate(),
      billingMonth: months[months.length - 1] ?? null,
    };
  });
}

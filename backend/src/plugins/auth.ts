import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from '../app.js';
import { getSetting, setSetting } from '../../../database/index.js';
import { AppError, forbidden } from '../errors.js';
import type { Role } from '../../../shared/types.js';

export const COOKIE = 'beat_session';
export const GATE_COOKIE = 'beat_gate';
const SESSION_DAYS = 30;

export interface AuthUser {
  /** A BDM or admin id, or a shop's outlet code. */
  id: string;
  name: string;
  role: Role;
  title: string | null;
  /** A BDM's territory, or the town a shop is in. */
  territory: string | null;
  /** Set when the signed-in user is a shop. */
  outletId: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

function secretFor(ctx: AppContext): string {
  if (ctx.config.sessionSecret) return ctx.config.sessionSecret;
  let s = getSetting(ctx.db, 'session_secret');
  if (!s) {
    s = randomBytes(32).toString('hex');
    setSetting(ctx.db, 'session_secret', s);
  }
  return s;
}

const b64 = (s: string) => Buffer.from(s).toString('base64url');
const sign = (secret: string, body: string) => createHmac('sha256', secret).update(body).digest('base64url');

export function makeToken(secret: string, userId: string, now = Date.now()): string {
  const body = b64(JSON.stringify({ u: userId, iat: now, exp: now + SESSION_DAYS * 86_400_000 }));
  return `${body}.${sign(secret, body)}`;
}

export function readToken(secret: string, token: string, now = Date.now()): { u: string; iat: number } | null {
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(secret, body));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString()) as { u: string; iat: number; exp: number };
    return p.exp > now ? { u: p.u, iat: p.iat } : null;
  } catch {
    return null;
  }
}

export function setSessionCookie(ctx: AppContext, req: FastifyRequest, reply: FastifyReply, userId: string): void {
  reply.setCookie(COOKIE, makeToken(secretFor(ctx), userId), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: req.protocol === 'https',
    maxAge: SESSION_DAYS * 86_400,
  });
}

export function registerAuth(app: FastifyInstance, ctx: AppContext): void {
  const secret = secretFor(ctx);
  app.decorateRequest('user', null);

  app.addHook('onRequest', async (req) => {
    const token = req.cookies[COOKIE];
    if (!token) return;
    const session = readToken(secret, token);
    if (!session) return;
    const person = ctx.db.prepare('SELECT id, name, role, title, territory, pin_set_at FROM users WHERE id = ?').get(session.u) as
      | { id: string; name: string; role: 'bdm' | 'admin'; title: string | null; territory: string | null; pin_set_at: string }
      | undefined;
    // A PIN reset signs out every session issued before it.
    if (person) {
      if (Date.parse(person.pin_set_at) > session.iat) return;
      req.user = { id: person.id, name: person.name, role: person.role, title: person.title, territory: person.territory, outletId: null };
      return;
    }
    const shop = ctx.db.prepare('SELECT id, name, town, pin_set_at FROM outlets WHERE id = ?').get(session.u) as
      | { id: string; name: string; town: string; pin_set_at: string | null }
      | undefined;
    if (!shop || (shop.pin_set_at && Date.parse(shop.pin_set_at) > session.iat)) return;
    req.user = { id: shop.id, name: shop.name, role: 'store', title: null, territory: shop.town, outletId: shop.id };
  });

  // Mutations must come from this site. SameSite already blocks most cross-site posts; this closes the rest.
  app.addHook('onRequest', async (req) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    const origin = req.headers.origin;
    if (!origin) return;
    let host: string;
    try {
      host = new URL(origin).host;
    } catch {
      throw forbidden('Bad origin');
    }
    // req.host honours X-Forwarded-Host (we trust our proxy), so this also holds behind a reverse proxy.
    if (host !== req.host) throw forbidden('Cross-site request blocked');
  });
}

export function requireUser(req: FastifyRequest): AuthUser {
  if (!req.user) throw new AppError(401, 'unauthenticated', 'Please sign in');
  return req.user;
}

export function requireBdm(req: FastifyRequest): AuthUser {
  const u = requireUser(req);
  if (u.role !== 'bdm') throw forbidden('This screen is for BDMs');
  return u;
}

export function requireAdmin(req: FastifyRequest): AuthUser {
  const u = requireUser(req);
  if (u.role !== 'admin') throw forbidden('Admins only');
  return u;
}

export function requireStore(req: FastifyRequest): AuthUser & { outletId: string } {
  const u = requireUser(req);
  if (u.role !== 'store' || !u.outletId) throw forbidden('This screen is for shops');
  return u as AuthUser & { outletId: string };
}

/** BDMs and admins both read shops and visits; shops never do. */
export function requireStaff(req: FastifyRequest): AuthUser {
  const u = requireUser(req);
  if (u.role === 'store') throw forbidden('This screen is for the company team');
  return u;
}

/** The sign-in lists are open when no access code is set, or once this device has entered it. */
export function gateOpen(ctx: AppContext, req: FastifyRequest): boolean {
  if (!ctx.config.accessCode) return true;
  const token = req.cookies[GATE_COOKIE];
  return !!token && !!readToken(secretFor(ctx), token);
}

export function openGate(ctx: AppContext, req: FastifyRequest, reply: FastifyReply): void {
  reply.setCookie(GATE_COOKIE, makeToken(secretFor(ctx), 'gate'), { path: '/', httpOnly: true, sameSite: 'lax', secure: req.protocol === 'https', maxAge: SESSION_DAYS * 86_400 });
}

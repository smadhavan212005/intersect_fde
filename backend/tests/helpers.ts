import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDb, type Db } from '../../database/index.js';
import { seed } from '../src/bootstrap/seed.js';

export const PIN = '0000';

/** Each request comes from its own address, like real users do, so the per-IP rate limit does not couple unrelated tests. */
let nextIp = 1;
const freshIp = () => `10.1.${Math.floor(nextIp / 250)}.${(nextIp++ % 250) + 1}`;

export interface TestEnv {
  app: FastifyInstance;
  db: Db;
  /** Sign in and return a Cookie header value. */
  login(userId: string, pin?: string): Promise<string>;
  call<T = any>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, cookie?: string, body?: unknown, headers?: Record<string, string>): Promise<{ status: number; body: T }>;
}

export async function makeEnv(overrides: Record<string, string> = {}): Promise<TestEnv> {
  const config = { ...loadConfig({ NODE_ENV: 'test', DEMO_MODE: 'false', ...overrides }), webDir: '/nonexistent' };
  const db = openDb(':memory:');
  seed(db, { dataDir: resolve(__dirname, '../../database/seed-data'), defaultPin: PIN });
  const app = await buildApp({ db, config });
  await app.ready();

  const call: TestEnv['call'] = async (method, url, cookie, body, headers = {}) => {
    const res = await app.inject({
      method,
      url,
      headers: { 'x-forwarded-for': freshIp(), ...(cookie ? { cookie } : {}), ...(typeof body === 'string' ? { 'content-type': 'text/csv' } : {}), ...headers },
      payload: body === undefined ? undefined : (body as object | string),
    });
    let parsed: any = res.body;
    try {
      parsed = JSON.parse(res.body);
    } catch {
      /* leave as text */
    }
    return { status: res.statusCode, body: parsed };
  };

  const login: TestEnv['login'] = async (userId, pin) => {
    const role = userId.startsWith('BDM') ? 'bdm' : userId.startsWith('ADM') ? 'admin' : 'store';
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-forwarded-for': freshIp() }, payload: { role, id: userId, pin: pin ?? PIN } });
    if (res.statusCode !== 200) throw new Error(`login failed: ${res.body}`);
    const set = res.headers['set-cookie'];
    const raw = Array.isArray(set) ? set[0]! : String(set);
    return raw.split(';')[0]!;
  };

  return { app, db, login, call };
}

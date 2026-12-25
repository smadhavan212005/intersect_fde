import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import type { Db } from '../../database/index.js';
import { AppError } from './errors.js';
import { registerAuth } from './plugins/auth.js';
import { authRoutes } from './routes/auth.js';
import { bdmRoutes } from './routes/bdm.js';
import { adminRoutes } from './routes/admin.js';
import { storeRoutes } from './routes/store.js';

export interface AppContext {
  db: Db;
  config: Config;
}

export async function buildApp(ctx: AppContext): Promise<FastifyInstance> {
  const app = Fastify({
    logger: ctx.config.logLevel === 'silent' ? false : { level: ctx.config.logLevel, redact: ['req.headers.cookie'] },
    trustProxy: true, // we sit behind the host's TLS terminator; this makes req.protocol honest
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
    strictTransportSecurity: ctx.config.nodeEnv === 'production' ? undefined : false,
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: 600, timeWindow: '1 minute' });

  app.addContentTypeParser('text/csv', { parseAs: 'string' }, (_req, body, done) => done(null, body));

  registerAuth(app, ctx);

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err instanceof ZodError) {
      const first = err.issues[0];
      const where = first?.path.join('.') ?? '';
      return reply.status(400).send({ error: { code: 'invalid', message: `${where ? `${where}: ` : ''}${first?.message ?? 'Invalid request'}` } });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return reply.status(status).send({ error: { code: status === 429 ? 'rate_limited' : 'bad_request', message: status === 429 ? 'Too many tries. Wait a minute and try again.' : (err as Error).message } });
    }
    app.log.error(err);
    return reply.status(500).send({ error: { code: 'server_error', message: 'Something went wrong on our side. Your work on the phone is safe. Try again.' } });
  });

  app.get('/healthz', async () => {
    ctx.db.prepare('SELECT 1').get();
    return { ok: true };
  });

  await app.register(
    async (api) => {
      authRoutes(api, ctx);
      bdmRoutes(api, ctx);
      adminRoutes(api, ctx);
      storeRoutes(api, ctx);
      api.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: { code: 'not_found', message: 'No such endpoint' } }));
    },
    { prefix: '/api' },
  );

  // The built web app. Missing in API-only test runs.
  const indexPath = join(ctx.config.webDir, 'index.html');
  if (existsSync(indexPath)) {
    const indexHtml = readFileSync(indexPath);
    await app.register(fastifyStatic, {
      root: ctx.config.webDir,
      setHeaders(res, path) {
        if (/\/assets\//.test(path)) res.header('Cache-Control', 'public, max-age=31536000, immutable');
        else res.header('Cache-Control', 'no-cache');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/') && (req.headers.accept ?? '').includes('text/html')) {
        return reply.header('Cache-Control', 'no-cache').type('text/html').send(indexHtml);
      }
      return reply.status(404).send({ error: { code: 'not_found', message: 'Not found' } });
    });
  }

  return app;
}

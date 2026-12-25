import { resolve } from 'node:path';

export interface Config {
  nodeEnv: string;
  port: number;
  host: string;
  /** Folder for the SQLite file. Mount a persistent volume here in production. */
  dataDir: string;
  dbPath: string;
  /** Folder holding the source CSVs used for the first-run import. */
  seedDir: string;
  /** Folder holding the built web app. */
  webDir: string;
  /** Adds sample-data tools for the admin screens. Sign-in itself never depends on it. */
  demoMode: boolean;
  /** PIN every account starts with: BDMs, admins and shops. */
  defaultPin: string;
  /**
   * When set, the sign-in lists (BDM names, shop names, admin members) stay hidden until this
   * code is entered once on the device. Set it on any link that is reachable from the internet.
   */
  accessCode: string | null;
  sessionSecret: string | null;
  logLevel: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = env.NODE_ENV ?? 'development';
  const dataDir = resolve(env.DATA_DIR ?? './var');
  const flag = (v: string | undefined, fallback: boolean) => (v === undefined || v === '' ? fallback : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase()));
  const defaultPin = env.DEFAULT_PIN ?? '0000';
  if (!/^\d{4}$/.test(defaultPin)) throw new Error('DEFAULT_PIN must be four digits');
  return {
    nodeEnv,
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? '0.0.0.0',
    dataDir,
    dbPath: env.DATABASE_PATH ? resolve(env.DATABASE_PATH) : resolve(dataDir, 'beat.db'),
    seedDir: resolve(env.SEED_DIR ?? './database/seed-data'),
    webDir: resolve(env.WEB_DIR ?? './dist/frontend'),
    demoMode: flag(env.DEMO_MODE, nodeEnv !== 'production'),
    defaultPin,
    accessCode: env.ACCESS_CODE || null,
    sessionSecret: env.SESSION_SECRET || null,
    logLevel: env.LOG_LEVEL ?? (nodeEnv === 'test' ? 'silent' : 'info'),
  };
}

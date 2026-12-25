import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from '../../database/index.js';
import { isSeeded, seed } from './bootstrap/seed.js';

async function main() {
  // Optional local settings. Hosting platforms set real environment variables instead.
  try {
    process.loadEnvFile('.env');
  } catch {
    /* no .env file, which is fine */
  }
  const config = loadConfig();
  const db = openDb(config.dbPath);
  const app = await buildApp({ db, config });

  if (!isSeeded(db)) {
    const report = seed(db, { dataDir: config.seedDir, defaultPin: config.defaultPin });
    app.log.info({ bdms: report.users, admins: report.admins, outlets: report.outlets, billingRows: report.billingRows, legacyVisits: report.legacyVisits, skipped: report.skipped }, 'First run: imported source data');
  }
  if (config.defaultPin === '0000') {
    app.log.warn('Every BDM, admin and shop signs in with PIN 0000. Fine while testing; change them (Admin, Team) before real use.');
  }
  if (!config.accessCode) {
    app.log.warn('ACCESS_CODE is not set: anyone who can reach this site can see the BDM, shop and admin names on the sign-in screen. Set ACCESS_CODE on any link that is reachable from the internet.');
  }

  const stop = async (signal: string) => {
    app.log.info(`${signal} received, shutting down`);
    await app.close();
    db.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void stop('SIGTERM'));
  process.on('SIGINT', () => void stop('SIGINT'));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

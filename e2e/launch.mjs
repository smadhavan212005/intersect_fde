/**
 * Does `npm start` really take a project folder to a running app?
 *
 *   npm run test:launch
 *
 * Runs the same launcher a person runs after unzipping, on a spare port and a throwaway database,
 * waits for the "running" message, then talks to the app: the page loads and a BDM can sign in.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 3187;
const dir = mkdtempSync(join(tmpdir(), 'beat-launch-'));
const child = spawn(process.execPath, ['deploy/start.mjs'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, BEAT_NO_OPEN: '1' },
  stdio: ['ignore', 'pipe', 'inherit'],
});

let out = '';
child.stdout.on('data', (d) => (out += d));
let failed = false;
const ok = (m) => console.log(`  ✓ ${m}`);
const must = (c, m) => {
  if (!c) throw new Error(`FAILED: ${m}`);
};

try {
  const deadline = Date.now() + 5 * 60_000; // a first run installs and builds
  while (!out.includes('Beat is running') && Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`FAILED: the launcher exited early.\n${out}`);
    await new Promise((r) => setTimeout(r, 300));
  }
  must(out.includes(`http://localhost:${PORT}`), 'the launcher printed the address to open');
  ok('the launcher started the app and printed where to open it');

  const page = await fetch(`http://localhost:${PORT}/`);
  must(page.ok && (await page.text()).includes('<div id="root">'), 'the page loads');
  ok('the page loads');

  const login = await fetch(`http://localhost:${PORT}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role: 'bdm', id: 'BDM002', pin: '0000' }),
  });
  must(login.ok, 'a BDM can sign in with 0000');
  ok('a BDM signs in with PIN 0000');
  console.log('\nThe one-command start works.');
} catch (e) {
  failed = true;
  console.error(`\n${e.message}`);
} finally {
  child.kill();
  rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}

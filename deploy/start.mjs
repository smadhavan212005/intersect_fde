/**
 * `npm start`: everything needed to go from a freshly unzipped folder to a running app.
 *
 *   1. checks Node.js is new enough
 *   2. installs the dependencies, the first time only
 *   3. builds the app, the first time and whenever the source has changed
 *   4. starts it on the first free port from 3000, and opens the browser
 *
 * It uses only what ships with Node, so it works before anything is installed, on Windows, macOS and Linux.
 * Set BEAT_NO_OPEN=1 (or pass --no-open) to skip opening the browser.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..'));

const say = (m = '') => console.log(m);
const fail = (m) => {
  console.error(`\n${m}\n`);
  process.exit(1);
};

const major = Number(process.versions.node.split('.')[0]);
if (major < 20) {
  fail(`Beat needs Node.js 20 or newer, and this machine has ${process.version}.\nInstall the current LTS from https://nodejs.org, open a new terminal, and run \`npm start\` again.`);
}

/** Run npm without depending on a shell, so it behaves the same everywhere. */
function npm(args, { quiet = false } = {}) {
  const cli = process.env.npm_execpath;
  const [cmd, argv, opts] = cli?.endsWith('.js') ? [process.execPath, [cli, ...args], {}] : ['npm', args, { shell: true }];
  const r = spawnSync(cmd, argv, { stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit', encoding: 'utf8', ...opts });
  if (r.status !== 0) {
    if (quiet) console.error(`${r.stdout ?? ''}${r.stderr ?? ''}`);
    return false;
  }
  return true;
}

// 1. dependencies, first time only
if (!existsSync('node_modules/better-sqlite3') || !existsSync('node_modules/vite')) {
  say('Setting up Beat for the first time. This installs what it needs and takes about a minute.');
  const flags = ['--no-audit', '--no-fund', '--loglevel=error'];
  if (!npm(['ci', ...flags]) && !npm(['install', ...flags])) {
    fail('Installing the dependencies failed. Check your internet connection and run `npm start` again.');
  }
}

// 2. build, when missing or older than the source
const newest = (path) => {
  if (!existsSync(path)) return 0;
  const s = statSync(path);
  if (!s.isDirectory()) return s.mtimeMs;
  return Math.max(0, ...readdirSync(path).map((n) => newest(join(path, n))));
};
const sourceTime = Math.max(...['backend/src', 'frontend/src', 'frontend/public', 'frontend/index.html', 'frontend/vite.config.ts', 'shared', 'database', 'package.json'].map(newest));
const builtTime = Math.min(newest('dist/backend/index.js') || 0, newest('dist/frontend/index.html') || 0);
if (!builtTime || sourceTime > builtTime) {
  say('Building the app…');
  if (!npm(['run', 'build'], { quiet: true })) fail('The build failed. The messages above say why.');
}

// 3. a free port
const free = (port) =>
  new Promise((ok) => {
    const s = createServer();
    s.once('error', () => ok(false));
    s.once('listening', () => s.close(() => ok(true)));
    s.listen(port, '0.0.0.0');
  });
let port = Number(process.env.PORT) || 3000;
if (!process.env.PORT) {
  while (!(await free(port)) && port < 3020) port++;
}
if (!(await free(port))) fail(`Port ${port} is already in use. Close whatever is using it, or choose another with PORT=3100 npm start.`);

// 4. run
const server = spawn(process.execPath, ['dist/backend/index.js'], {
  env: { ...process.env, PORT: String(port), LOG_LEVEL: process.env.LOG_LEVEL ?? 'error' },
  stdio: ['ignore', 'inherit', 'inherit'],
});
let stopping = false;
server.on('exit', (code) => {
  if (!stopping) fail(`Beat stopped unexpectedly (exit code ${code}). The message above says why.`);
  process.exit(0);
});
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    stopping = true;
    server.kill();
  });
}

const url = `http://localhost:${port}`;
let up = false;
for (let i = 0; i < 240 && !up; i++) {
  try {
    up = (await fetch(`${url}/healthz`)).ok;
  } catch {
    await sleep(250);
  }
}
if (!up) {
  server.kill();
  fail('Beat did not start within a minute.');
}

say(`
  Beat is running.

    Open  ${url}

  Everyone signs in with PIN 0000. To look around:
    BDM    pick region South, then Prakash M
    Store  pick region South, then any shop
    Admin  pick Sales Head

  Your data is kept in the "var" folder. Press Ctrl+C to stop.
`);

if (!process.env.BEAT_NO_OPEN && !process.argv.includes('--no-open')) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const opener = spawn(cmd, args, { stdio: 'ignore', detached: true });
  opener.on('error', () => {}); // no browser to open on a server: the address above is enough
  opener.unref();
}

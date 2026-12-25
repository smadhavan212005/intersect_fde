/**
 * Writes requirements.txt from package.json and package-lock.json, so the list can never drift from what is really installed.
 *
 *   npm run requirements            rewrite the file
 *   npm run requirements -- --check fail if the file is out of date (used by CI)
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const version = (name) => lock.packages?.[`node_modules/${name}`]?.version ?? '?';
const list = (deps) =>
  Object.keys(deps ?? {})
    .sort()
    .map((n) => `${n}==${version(n)}`)
    .join('\n');

const req = (name, note) => `${name.padEnd(14)}# ${note}`;

const text = `# Beat: what you need to run it
#
# Beat is a Node.js project, so the real install list is package.json and package-lock.json,
# and the install command is \`npm ci\`. This file is that same information in one readable place.
# It is generated (npm run requirements); do not edit it by hand.

# ---- What the machine needs ----
${req('node>=' + (pkg.engines?.node?.replace('>=', '') ?? '20'), 'or let start.sh / start.bat download it for you')}
${req('npm>=10', 'comes with Node.js')}
${req('git', 'optional: you can download a ZIP instead')}

# Optional:
#   a C++ toolchain   only on an unusual platform where SQLite has no prebuilt binary
#
# To use the app you need nothing else: any modern browser will do.

# ---- Needed to run the app (npm ci installs these) ----
${list(pkg.dependencies)}

# ---- Needed to build, test and develop ----
${list(pkg.devDependencies)}
`;

if (process.argv.includes('--check')) {
  const current = existsSync('requirements.txt') ? readFileSync('requirements.txt', 'utf8') : '';
  if (current !== text) {
    console.error('requirements.txt is out of date. Run: npm run requirements');
    process.exit(1);
  }
  console.log('requirements.txt is up to date');
} else {
  writeFileSync('requirements.txt', text);
  console.log('wrote requirements.txt');
}

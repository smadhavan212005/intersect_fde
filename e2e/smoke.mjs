/**
 * End-to-end smoke test in a real browser.
 *
 *   npm run build && npm run test:e2e
 *
 * Starts its own server on a throwaway database (behind a site access code), then plays a BDM's day:
 * plan, book a slot, check in, run the five steps, and finish. The shop answers yes to the slot and,
 * afterwards, yes to "did they come". Then the BDM does it again with the network switched off,
 * reloads the page mid-way, and exactly one visit must reach the server once the signal returns.
 * Finally the admin sees the shop-confirmed visits.
 *
 * Needs Chrome or Chromium. Set CHROME_PATH if it is not in a standard place.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const PORT = 3199;
const BASE = `http://localhost:${PORT}`;
const chrome =
  process.env.CHROME_PATH ??
  ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
if (!chrome) throw new Error('Chrome not found. Set CHROME_PATH.');
if (!existsSync('dist/backend/index.js')) throw new Error('Run `npm run build` first.');

const dir = mkdtempSync(join(tmpdir(), 'beat-e2e-'));
const server = spawn('node', ['dist/backend/index.js'], {
  env: { ...process.env, NODE_ENV: 'production', DEMO_MODE: 'true', PORT: String(PORT), DATA_DIR: dir, LOG_LEVEL: 'warn', ACCESS_CODE: 'bazaar' },
  stdio: ['ignore', 'inherit', 'inherit'],
});

let failed = false;
/** Region, then name, then PIN: the same three taps for a BDM and a shop. */
async function signIn(p, role, { region, search, pick }) {
  await p.getByRole('button', { name: new RegExp(`^${role}`) }).click();
  if (region) await p.getByRole('button', { name: region, exact: true }).click();
  if (search) await p.getByPlaceholder('Search your shop').fill(search);
  await p.getByRole('button', { name: pick }).first().click();
  await p.locator('#pin').fill('0000');
  await p.getByRole('button', { name: 'Sign in' }).click();
}
const step = (m) => console.log(`  ✓ ${m}`);
const must = (cond, msg) => {
  if (!cond) throw new Error(`FAILED: ${msg}`);
};

try {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${BASE}/healthz`)).ok) break;
    } catch {}
    await sleep(250);
  }

  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const pin = { latitude: 9.891916, longitude: 78.153823 }; // a plain Madurai shop, see below
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, geolocation: { ...pin, accuracy: 15 }, permissions: ['geolocation'], timezoneId: 'Asia/Kolkata', serviceWorkers: 'allow' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  console.log('BDM, online');
  await page.goto(BASE);
  await page.locator('#gate').waitFor();
  const stranger = await page.locator('body').innerText();
  must(!/Prakash|Sundar|Ashok|Sales Head|BDM/.test(stranger), 'a stranger sees no names and not even the roles');
  step('without the access code, the sign-in shows no names');
  await page.locator('#gate').fill('bazaar');
  await page.getByRole('button', { name: 'Continue' }).click();
  await signIn(page, 'BDM', { region: 'South', pick: /Prakash M/ });
  await page.getByText('Suggest my day').click();
  await page.getByText(/Today’s beat/).waitFor();
  step('signed in and planned the day with one tap');

  await page.waitForFunction(async () => (await (await fetch('/api/week')).json()).days.some((d) => d.stops.length)); // the plan has reached the server
  const outletId = await page.evaluate(async () => (await (await fetch('/api/week')).json()).days.flatMap((d) => d.stops)[0].outlet.id);
  const detail = await (await page.request.get(`${BASE}/api/outlets/${outletId}`)).json();
  const shopName = detail.name;
  // point the phone at this shop's real pin
  await ctx.setGeolocation({ latitude: detail.lat ?? pin.latitude, longitude: detail.lon ?? pin.longitude, accuracy: 15 });

  // The BDM asks this shop for tomorrow morning; the shop (a separate browser) says yes.
  await page.goto(`${BASE}/shops/${outletId}`);
  await page.getByRole('button', { name: 'Book a visit time' }).click();
  await page.getByRole('button', { name: 'Ask the shop' }).click();
  await page.getByText(/Visit time/).waitFor();
  await page.getByText(/Asked · morning · waiting/).waitFor();
  step('BDM asked the shop for a visit time and sees it is waiting');

  const sctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Kolkata' });
  const shop = await sctx.newPage();
  await shop.goto(BASE);
  await shop.locator('#gate').fill('bazaar');
  await shop.getByRole('button', { name: 'Continue' }).click();
  await signIn(shop, 'Store', { region: 'South', search: shopName.split(' ')[0], pick: new RegExp(outletId) });
  await shop.getByText('Can Prakash M visit then?').waitFor();
  await shop.getByRole('button', { name: 'Yes' }).click();
  step('the shop signed in as itself and said yes to the time');
  await page.reload();
  await page.getByText(/Shop agreed · morning/).waitFor();
  step('BDM now sees the shop agreed');

  const runVisit = async (id, note) => {
    await page.goto(`${BASE}/shops/${id}`);
    await page.getByRole('button', { name: 'Check in' }).click();
    await page.getByRole('button', { name: /^Check in( without the code)?$/ }).last().click();
    await page.getByText(/Finish visit/).waitFor();
    await page.getByRole('button', { name: 'We went through it' }).click();
    await page.locator('.step').nth(1).locator('.chip').first().click();
    await page.locator('.step').nth(2).locator('.chip').first().click();
    await page.locator('.step').nth(3).getByRole('button', { name: 'Collected' }).click();
    await page.locator('#amt').fill('25000');
    await page.locator('.step').nth(4).getByRole('button', { name: 'Order placed' }).click();
    await page.locator('#note').fill(note);
  };

  await runVisit(outletId, 'online visit');
  await page.getByRole('button', { name: /Finish visit · 5 of 5/ }).click();
  await page.getByText('Visit saved').waitFor();
  step('checked in, ran the five steps, and the visit was saved');

  const week1 = await (await page.request.get(`${BASE}/api/week`)).json();
  must(week1.score.collected === 25000 && week1.score.orderUnits === 1, 'week score reflects the visit');
  step('week score updated (collected ₹25,000)');

  await shop.reload();
  await shop.getByText(/Did they come\?/).waitFor();
  await shop.getByRole('button', { name: 'Yes' }).click();
  await shop.getByText('Nothing to answer right now').waitFor();
  step('afterwards the shop was asked "did they come?" and said yes');

  console.log('BDM, no signal');
  const second = await page.evaluate(async (first) => (await (await fetch('/api/week')).json()).days.flatMap((d) => d.stops).find((s) => s.outlet.id !== first && s.state === 'planned').outlet.id, outletId);
  await page.goto(`${BASE}/shops/${second}`); // visit the page online so it is saved on the phone
  await page.evaluate(() => navigator.serviceWorker.ready);
  const d2 = await (await page.request.get(`${BASE}/api/outlets/${second}`)).json();
  await ctx.setGeolocation({ latitude: d2.lat ?? pin.latitude, longitude: d2.lon ?? pin.longitude, accuracy: 15 });
  await ctx.setOffline(true);
  await runVisit(second, 'offline visit');
  await page.reload(); // the page is closed and reopened mid-visit, with no signal
  await page.getByText(/Finish visit/).waitFor();
  step('reloaded mid-visit with no signal; the draft and the check-in survived');
  await page.getByRole('button', { name: /Finish visit · 5 of 5/ }).click();
  await page.getByRole('heading', { name: 'Saved on this phone' }).waitFor();
  step('finished with no signal; it says so and nothing is lost');

  await ctx.setOffline(false);
  let landed = false;
  for (let i = 0; i < 40 && !landed; i++) {
    await sleep(500);
    const w = await (await page.request.get(`${BASE}/api/week`)).json();
    landed = w.score.collected === 50000;
  }
  must(landed, 'the offline visit reached the server when signal returned');
  step('signal returned; the queued visit arrived by itself');

  const rows = await (await page.request.get(`${BASE}/api/week`)).json();
  must(rows.score.collected === 50000 && rows.score.orderUnits === 2, 'exactly two visits counted, none duplicated');
  step('exactly two visits on the server, none duplicated');

  console.log('Manager');
  const mctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Kolkata' });
  const mp = await mctx.newPage();
  await mp.goto(BASE);
  await mp.locator('#gate').fill('bazaar');
  await mp.getByRole('button', { name: 'Continue' }).click();
  await signIn(mp, 'Admin', { pick: /Sales Head/ });
  await mp.getByText('confirmed by the shop').waitFor();
  const ov = await (await mp.request.get(`${BASE}/api/admin/overview`)).json();
  must(ov.totals.shopConfirmed >= 1, 'the admin sees the shop-confirmed visit');
  step('admin signs in from the member list and sees visits confirmed by the shop');
  await mp.getByRole('link', { name: 'Old visit log' }).click();
  await mp.getByText('Visit time does not follow the money').first().waitFor();
  await mp.getByText('The same shop entered twice').first().waitFor();
  step('manager sees the old-log audit and the duplicate records');

  console.log('Every screen size');
  // Does anything push the page wider than the screen? Scroll strips and clipped areas are fine; the page itself must not scroll sideways.
  const sideways = (p) =>
    p.evaluate(() => {
      const w = window.innerWidth;
      if (document.documentElement.scrollWidth <= w + 1) return null;
      const culprits = [];
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        let clipped = false;
        for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
          const o = getComputedStyle(a).overflowX;
          if (['auto', 'scroll', 'hidden'].includes(o) && a.getBoundingClientRect().right <= w + 1) clipped = true;
        }
        if (r.width && r.right > w + 1 && !clipped && getComputedStyle(el).position !== 'fixed') culprits.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`);
      }
      return culprits.slice(0, 3).join(', ') || 'the page';
    });
  for (const [w, h] of [[390, 844], [820, 1180], [1280, 800]]) {
    const groups = [
      [page, ['/', '/plan', '/shops', '/me', `/shops/${outletId}`]],
      [mp, ['/', '/visits', '/priorities', '/old-log', '/team', '/setup']],
      [shop, ['/']],
    ];
    for (const [pg, paths] of groups) {
      await pg.setViewportSize({ width: w, height: h });
      for (const path of paths) {
        await pg.goto(BASE + path);
        await pg.waitForLoadState('networkidle');
        const bad = await sideways(pg);
        must(!bad, `${path} scrolls sideways at ${w}px wide (${bad})`);
      }
    }
  }
  step('no screen scrolls sideways at phone, tablet or desktop widths, for BDM, shop and admin');

  must(errors.length === 0, `no uncaught page errors (${errors.join('; ')})`);
  step('no uncaught errors in the browser');
  await browser.close();
  console.log('\nAll end-to-end checks passed.');
} catch (e) {
  failed = true;
  console.error(`\n${e.message}`);
} finally {
  server.kill();
  rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}

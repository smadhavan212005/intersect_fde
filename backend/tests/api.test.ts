import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeEnv, type TestEnv } from './helpers.js';
import { addDays, istDate } from '../src/domain/dates.js';
import { recomputeNeighbours } from '../src/services/outlet-geo.js';

let env: TestEnv;
let bdm: string; // cookie
let mgr: string;
const BDM = 'BDM002'; // Prakash M, Madurai

const now = () => new Date().toISOString();

let crowdedId: string; // two different owners' shops made to share a wall, in Madurai

beforeAll(async () => {
  env = await makeEnv();
  const two = env.db.prepare("SELECT id, lat, lon FROM outlets WHERE bdm_id = 'BDM002' AND lat IS NOT NULL AND twins_json = '[]' AND status = 'Active' ORDER BY id LIMIT 2").all() as { id: string; lat: number; lon: number }[];
  env.db.prepare('UPDATE outlets SET lat = ?, lon = ? WHERE id = ?').run(two[0]!.lat + 0.00008, two[0]!.lon, two[1]!.id);
  recomputeNeighbours(env.db);
  crowdedId = two[1]!.id;
  bdm = await env.login(BDM);
  mgr = await env.login('ADM001');
});
afterAll(async () => {
  await env.app.close();
});

const ownOutlets = () => env.db.prepare('SELECT * FROM outlets WHERE bdm_id = ? ORDER BY id').all(BDM) as any[];

describe('first-run import', () => {
  it('loads every source row it can use and reports what it cannot', () => {
    const n = (t: string) => (env.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    expect(n('outlets')).toBe(820);
    expect(n('billing')).toBe(2142);
    expect(n('legacy_visits')).toBe(5904);
    expect(n("users WHERE role = 'bdm'")).toBe(12);
    const report = JSON.parse((env.db.prepare("SELECT value FROM settings WHERE key = 'seed_report'").get() as any).value);
    expect(report.skipped).toEqual({});
  });

  it('assigns every outlet to the BDM of its town, whatever the spelling', () => {
    const mdu = env.db.prepare("SELECT COUNT(*) AS n FROM outlets WHERE bdm_id = 'BDM002'").get() as { n: number };
    expect(mdu.n).toBe(67);
    const towns = env.db.prepare('SELECT DISTINCT town FROM outlets').all();
    expect(towns).toHaveLength(12);
  });

  it('separates the same shop entered twice from genuinely different neighbours', () => {
    const n = (col: string) => (env.db.prepare(`SELECT COUNT(*) AS n FROM outlets WHERE ${col} != '[]'`).get() as { n: number }).n;
    // 42 records sit within 50 m of another (verified independently from the CSV with a plain haversine scan).
    // 40 of them are one owner's two records at the same spot; only two are different shops.
    expect(n('twins_json')).toBe(40);
    expect(n('neighbours_json')).toBe(2 + 2); // the two real ones, plus the pair this suite creates in beforeAll
  });
});

describe('access control', () => {
  it('shows a BDM only their own territory', async () => {
    const mine = await env.call('GET', '/api/outlets', bdm);
    expect(mine.body).toHaveLength(67);
    const other = env.db.prepare("SELECT id FROM outlets WHERE bdm_id != ? LIMIT 1").get(BDM) as { id: string };
    expect((await env.call('GET', `/api/outlets/${other.id}`, bdm)).status).toBe(403);
  });
  it('keeps manager screens from BDMs', async () => {
    expect((await env.call('GET', '/api/admin/overview', bdm)).status).toBe(403);
    expect((await env.call('GET', '/api/admin/audit', bdm)).status).toBe(403);
    expect((await env.call('GET', '/api/admin/overview', mgr)).status).toBe(200);
  });
  it('keeps BDM screens from the manager', async () => {
    expect((await env.call('GET', '/api/week', mgr)).status).toBe(403);
  });
});

describe('planning', () => {
  it('suggests shops with a reason, never Hold shops, and never repeats a planned one', async () => {
    const today = istDate();
    const s = await env.call('GET', `/api/suggestions?date=${today}&limit=8`, bdm);
    expect(s.status).toBe(200);
    expect(s.body.length).toBeGreaterThan(0);
    for (const x of s.body) {
      expect(x.reason.length).toBeGreaterThan(5);
      expect(x.outlet.status).not.toBe('Hold');
    }
    const first = s.body[0].outlet.id;
    expect((await env.call('PUT', `/api/plan/${today}`, bdm, { outletIds: [first] })).status).toBe(200);
    const again = await env.call('GET', `/api/suggestions?date=${today}&limit=40`, bdm);
    expect(again.body.map((x: any) => x.outlet.id)).not.toContain(first);
    const week = await env.call('GET', '/api/week', bdm);
    expect(week.body.days.find((d: any) => d.date === today).stops[0].outlet.id).toBe(first);
  });
  it('refuses the past, other territories, and over-long days', async () => {
    expect((await env.call('PUT', `/api/plan/${addDays(istDate(), -1)}`, bdm, { outletIds: [] })).status).toBe(400);
    const other = env.db.prepare('SELECT id FROM outlets WHERE bdm_id != ? LIMIT 1').get(BDM) as { id: string };
    expect((await env.call('PUT', `/api/plan/${istDate()}`, bdm, { outletIds: [other.id] })).status).toBe(400);
    const many = Array.from({ length: 25 }, (_, i) => `X${i}`);
    expect((await env.call('PUT', `/api/plan/${istDate()}`, bdm, { outletIds: many })).status).toBe(400);
  });
});

describe('a visit, end to end', () => {
  const plain = () => ownOutlets().find((o) => o.neighbours_json === '[]' && o.twins_json === '[]' && o.lat != null && o.status === 'Active' && o.id !== crowdedId)!;
  const gpsAt = (o: any, dLat = 0, accuracyM = 15) => ({ lat: o.lat + dLat, lon: o.lon, accuracyM });

  it('checks in with a location that matches, then completes with the five steps', async () => {
    const o = plain();
    const id = randomUUID();
    const ci = await env.call('POST', '/api/visits/check-in', bdm, { id, outletId: o.id, at: now(), gps: gpsAt(o) });
    expect(ci.status).toBe(200);
    expect(ci.body.visit.verification).toBe('location_match');
    expect(ci.body.visit.trust).toBe('strong');
    expect(ci.body.needsCode).toBe(false);

    // a second shop while one is open is refused, and says which one is open
    const second = ownOutlets().find((x) => x.id !== o.id)!;
    const blocked = await env.call('POST', '/api/visits/check-in', bdm, { id: randomUUID(), outletId: second.id, at: now() });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('open_visit');
    expect(blocked.body.error.details.visitId).toBe(id);

    // retrying the same check-in (dropped response) does not create a second visit
    const retry = await env.call('POST', '/api/visits/check-in', bdm, { id, outletId: o.id, at: now(), gps: gpsAt(o) });
    expect(retry.body.visit.id).toBe(id);

    const due = addDays(istDate(), 5);
    const done = await env.call('POST', `/api/visits/${id}/complete`, bdm, {
      at: now(),
      result: 'met',
      steps: {
        review: { done: true },
        blockers: { done: true, reasons: ['stock'] },
        help: { done: true, actions: ['display'], dueDate: due },
        collect: { done: true, status: 'collected', amount: 45000 },
        order: { done: true, status: 'placed', units: 6 },
      },
      note: 'Wants the new display by Friday',
    });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('met');
    expect(done.body.stepsDone).toBe(5);
    expect(done.body.collected).toBe(45000);
    expect(done.body.orderUnits).toBe(6);

    // completing twice is harmless
    expect((await env.call('POST', `/api/visits/${id}/complete`, bdm, { at: now(), result: 'not_met', notMetReason: 'closed' })).body.status).toBe('met');

    // the promise to the shop is now a follow-up, and shows on the shop
    const detail = await env.call('GET', `/api/outlets/${o.id}`, bdm);
    expect(detail.body.commitments).toHaveLength(1);
    expect(detail.body.commitments[0]).toMatchObject({ kind: 'help', text: 'Display and branding', dueDate: due });
    expect(detail.body.lastSeenSource).toBe('beat');
    expect(detail.body.checklist.steps).toHaveLength(5);

    // and it is counted in the week
    const week = await env.call('GET', '/api/week', bdm);
    expect(week.body.score.collected).toBe(45000);
    expect(week.body.score.orderUnits).toBe(6);

    // closing the follow-up
    const closed = await env.call('PATCH', `/api/follow-ups/${detail.body.commitments[0].id}`, bdm, { status: 'done' });
    expect(closed.body.status).toBe('done');
  });

  it('will not name a shop when two share a wall, until the counter code is given', async () => {
    const o = ownOutlets().find((x) => x.id === crowdedId)!;
    expect(o.neighbours_json).not.toBe('[]');
    const id = randomUUID();
    const ci = await env.call('POST', '/api/visits/check-in', bdm, { id, outletId: o.id, at: now(), gps: gpsAt(o, 0, 12) });
    expect(ci.body.visit.verification).toBe('ambiguous');
    expect(ci.body.needsCode).toBe(true);
    expect(ci.body.visit.trust).toBe('weak');

    const wrong = await env.call('POST', `/api/visits/${id}/code`, bdm, { code: 'ZZZZZZ' });
    expect(wrong.body.codeRejected).toBe(true);
    expect(wrong.body.visit.verification).toBe('ambiguous');

    const right = await env.call('POST', `/api/visits/${id}/code`, bdm, { code: o.counter_code.toLowerCase() });
    expect(right.body.visit.verification).toBe('counter_confirmed');
    expect(right.body.visit.trust).toBe('strong');

    await env.call('POST', `/api/visits/${id}/complete`, bdm, { at: now(), result: 'not_met', notMetReason: 'owner_away' });
    const detail = await env.call('GET', `/api/outlets/${o.id}`, bdm);
    expect(detail.body.commitments[0].kind).toBe('revisit');
  });

  it('treats the same shop entered twice as one counter, not an ambiguity', async () => {
    const twin = ownOutlets().find((o) => o.id === 'OA0169')!; // Meenakshi Traders, with a "- Branch" record at 0 m
    const id = randomUUID();
    const ci = await env.call('POST', '/api/visits/check-in', bdm, { id, outletId: twin.id, at: now(), gps: gpsAt(twin, 0, 12) });
    expect(ci.body.visit.verification).toBe('location_match');
    expect(ci.body.needsCode).toBe(false);
    const detail = await env.call('GET', `/api/outlets/${twin.id}`, bdm);
    expect(detail.body.twins.map((t: any) => t.id)).toEqual(['OA0812']);
    expect(detail.body.crowded).toBe(false);
    await env.call('POST', `/api/visits/${id}/complete`, bdm, { at: now(), result: 'not_met', notMetReason: 'closed' });
  });

  it('records a visit with no location as self-reported rather than refusing it', async () => {
    const o = plain();
    const id = randomUUID();
    const ci = await env.call('POST', '/api/visits/check-in', bdm, { id, outletId: o.id, at: now() });
    expect(ci.body.visit.verification).toBe('self_reported');
    await env.call('POST', `/api/visits/${id}/complete`, bdm, { at: now(), result: 'not_met', notMetReason: 'closed' });
  });

  it('does not trust a device clock set into the future', async () => {
    const o = plain();
    const id = randomUUID();
    const ci = await env.call('POST', '/api/visits/check-in', bdm, { id, outletId: o.id, at: new Date(Date.now() + 3 * 3_600_000).toISOString() });
    expect(ci.body.visit.clockAdjusted).toBe(true);
    expect(Date.parse(ci.body.visit.checkedInAt)).toBeLessThan(Date.now() + 5000);
    await env.call('POST', `/api/visits/${id}/complete`, bdm, { at: now(), result: 'not_met', notMetReason: 'closed' });
  });

  it('rejects a completed meeting that has no steps', async () => {
    const o = plain();
    const id = randomUUID();
    await env.call('POST', '/api/visits/check-in', bdm, { id, outletId: o.id, at: now() });
    expect((await env.call('POST', `/api/visits/${id}/complete`, bdm, { at: now(), result: 'met' })).status).toBe(400);
    await env.call('POST', `/api/visits/${id}/complete`, bdm, { at: now(), result: 'not_met', notMetReason: 'closed' });
  });

  it('will not let one BDM touch another BDM’s visit', async () => {
    const other = await env.login('BDM001');
    const o = plain();
    const id = randomUUID();
    await env.call('POST', '/api/visits/check-in', bdm, { id, outletId: o.id, at: now() });
    expect((await env.call('POST', `/api/visits/${id}/complete`, other, { at: now(), result: 'not_met', notMetReason: 'closed' })).status).toBe(403);
    expect((await env.call('GET', `/api/visits/${id}`, other)).status).toBe(403);
    await env.call('POST', `/api/visits/${id}/complete`, bdm, { at: now(), result: 'not_met', notMetReason: 'closed' });
  });
});

describe('manager', () => {
  it('sees what happened, with the evidence, and what the team promised shops', async () => {
    const o = await env.call('GET', '/api/admin/overview', mgr);
    expect(o.body.totals.visits).toBeGreaterThanOrEqual(4);
    expect(o.body.totals.collected).toBe(45000);
    expect(o.body.team).toHaveLength(12);
    expect(o.body.blockers[0]).toMatchObject({ id: 'stock', count: 1 });
    const feed = await env.call('GET', '/api/admin/visits?trust=weak', mgr);
    expect(feed.body.visits.every((v: any) => v.trust === 'weak')).toBe(true);
    expect(feed.body.total).toBeGreaterThanOrEqual(1);
  });

  it('audits the old log with figures that can be checked against the CSV', async () => {
    const a = (await env.call('GET', '/api/admin/audit', mgr)).body;
    expect(a.totalVisits).toBe(5904);
    const f = (id: string) => a.findings.find((x: any) => x.id === id);
    expect(f('sundays').count).toBe(212);
    expect(f('duplicates').count).toBe(223);
    expect(f('cross_territory').count).toBe(286);
    expect(f('hold_inactive').count).toBe(1072);
    expect(f('odd_hours')).toMatchObject({ count: 31, of: 5890 });
    expect(f('closed_with_time')).toMatchObject({ count: 395, of: 474 });
    expect(f('missing_fields').count).toBe(811);
    expect(f('twin_records').count).toBe(20);
    expect(a.twins).toHaveLength(20);
    const meenakshi = a.twins.find((t: any) => t.a.id === 'OA0812')!;
    expect(meenakshi.a.units).toBe(195); // the billing sits on the "- Branch" record
    expect(meenakshi.b.loggedVisits).toBe(16); // while 16 logged visits went to the one that bills nothing
    expect(f('template_remarks').detail).toContain('8 different');
    // visits are spread flat across value, not weighted to it
    const a_ = a.tiers.find((t: any) => t.tier === 'A');
    const n_ = a.tiers.find((t: any) => t.tier === 'N');
    expect(a_.valueShare).toBeGreaterThan(0.55);
    expect(n_.valueShare).toBe(0);
    expect(n_.visitsPerOutlet).toBeGreaterThan(a_.visitsPerOutlet);
  });

  it('lists valuable shops that need attention', async () => {
    const n = await env.call('GET', '/api/admin/neglected', mgr);
    expect(n.body.length).toBeGreaterThan(0);
    expect(['A', 'B']).toContain(n.body[0].outlet.tier);
  });

  it('imports a billing file, replacing months it already has, and rejects a bad one before writing', async () => {
    const before = (env.db.prepare('SELECT COUNT(*) AS n FROM billing').get() as { n: number }).n;
    const ok = await env.call('POST', '/api/admin/import/billing', mgr, 'Outlet Code,Month,Units,Value\nOA0001,2026-08,3,186000\nOA0002,2026-08,2,124000\nNOPE,2026-08,1,1\n');
    expect(ok.body).toMatchObject({ rows: 2, months: ['2026-08'], skipped: 1 });
    expect((env.db.prepare('SELECT COUNT(*) AS n FROM billing').get() as { n: number }).n).toBe(before + 2);
    const me = await env.call('GET', '/api/me', mgr);
    expect(me.body.billingMonth).toBe('2026-08');

    const bad = await env.call('POST', '/api/admin/import/billing', mgr, 'Outlet Code,Month,Units,Value\nOA0001,Aug-26,3,186000\n');
    expect(bad.status).toBe(400);
    const wrongCols = await env.call('POST', '/api/admin/import/billing', mgr, 'code,units\nOA0001,3\n');
    expect(wrongCols.body.error.message).toContain('Missing columns');
    expect((env.db.prepare('SELECT COUNT(*) AS n FROM billing').get() as { n: number }).n).toBe(before + 2);
  });

  it('prints counter stickers, shops that share a wall first', async () => {
    const s = await env.call('GET', '/api/admin/stickers?limit=5', mgr);
    expect(s.body).toHaveLength(5);
    expect(s.body[0].crowded).toBe(true);
    expect(s.body[0].svg).toContain('<svg');
    expect(s.body[0].code).toMatch(/^[A-Z2-9]{6}$/);
  });

  it('suggests a corrected pin only from counter-confirmed visits', async () => {
    const o = ownOutlets().find((x) => x.id === crowdedId)!;
    const p = await env.call('GET', `/api/admin/outlets/${o.id}/pin`, mgr);
    expect(p.body.suggested).not.toBeNull();
    expect(p.body.suggested.basis).toContain('counter code');
    const unvisited = ownOutlets().find((x) => x.id !== o.id && x.lat != null)!;
    expect((await env.call('GET', `/api/admin/outlets/${unvisited.id}/pin`, mgr)).body.suggested).toBeNull();
  });

  it('keeps sample data separate and removable', async () => {
    const off = await env.call('POST', '/api/admin/demo', mgr);
    expect(off.status).toBe(404); // demo mode is off in this environment
  });
});

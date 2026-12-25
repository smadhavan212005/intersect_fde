import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeEnv, PIN, type TestEnv } from './helpers.js';
import { migrate } from '../../database/index.js';
import { migrations } from '../../database/migrations/index.js';
import { addDays, istDate } from '../src/domain/dates.js';

let env: TestEnv;
const BDM = 'BDM002'; // Prakash M, Madurai
const now = () => new Date().toISOString();

beforeAll(async () => {
  env = await makeEnv();
});
afterAll(async () => {
  await env.app.close();
});

const dir = (qs: string) => env.call('GET', `/api/auth/directory?${qs}`);

describe('three sign-ins', () => {
  it('lists BDMs by region, and only their name and town', async () => {
    const r = await dir('role=bdm&region=south');
    expect(r.status).toBe(200);
    expect(r.body.map((x: any) => x.detail).sort()).toEqual(['Madurai', 'Tirunelveli']);
    expect(r.body.map((x: any) => x.name)).toContain('Prakash M');
    expect(Object.keys(r.body[0]).sort()).toEqual(['detail', 'id', 'name']);
    expect(JSON.stringify(r.body)).not.toMatch(/\+91|phone|owner/i);
  });

  it('lists a region’s shops with no owner or phone, and can search them', async () => {
    const all = await dir('role=store&region=south');
    expect(all.body.length).toBeGreaterThan(100);
    expect(JSON.stringify(all.body[0])).not.toMatch(/\+91|owner|phone/i);
    const found = await dir('role=store&region=south&search=krishna');
    expect(found.body.length).toBeGreaterThan(0);
    expect(found.body.every((x: any) => x.name.toLowerCase().includes('krishna'))).toBe(true);
    expect((await dir('role=store')).status).toBe(400); // a region is required
  });

  it('lists the admin members: the manager, TAs and others', async () => {
    const r = await dir('role=admin');
    expect(r.body.map((x: any) => x.detail)).toEqual(['Manager', 'TA', 'TA', 'Admin']);
  });

  it('signs each kind of user in with PIN 0000 and tells the app who they are', async () => {
    const bdm = await env.login(BDM);
    const admin = await env.login('ADM001');
    const shop = await env.login('OA0001');
    expect((await env.call('GET', '/api/me', bdm)).body.user).toMatchObject({ role: 'bdm', name: 'Prakash M', territory: 'Madurai' });
    expect((await env.call('GET', '/api/me', admin)).body.user).toMatchObject({ role: 'admin', name: 'Sales Head', title: 'Manager' });
    expect((await env.call('GET', '/api/me', shop)).body.user).toMatchObject({ role: 'store', id: 'OA0001' });
  });

  it('gives one answer for a wrong PIN, an unknown account, and the wrong kind of account', async () => {
    const wrongPin = await env.call('POST', '/api/auth/login', undefined, { role: 'bdm', id: 'BDM010', pin: '9999' });
    const unknown = await env.call('POST', '/api/auth/login', undefined, { role: 'bdm', id: 'BDM999', pin: '0000' });
    const wrongKind = await env.call('POST', '/api/auth/login', undefined, { role: 'admin', id: 'BDM010', pin: '0000' });
    expect([wrongPin.status, unknown.status, wrongKind.status]).toEqual([401, 401, 401]);
    expect(unknown.body).toEqual(wrongPin.body);
    expect(wrongKind.body).toEqual(wrongPin.body);
  });

  it('locks an account after five wrong PINs, but cannot be used to lock out accounts that do not exist', async () => {
    for (let i = 0; i < 5; i++) await env.call('POST', '/api/auth/login', undefined, { role: 'store', id: 'OA0050', pin: '1111' });
    expect((await env.call('POST', '/api/auth/login', undefined, { role: 'store', id: 'OA0050', pin: '0000' })).status).toBe(429);
    for (let i = 0; i < 8; i++) await env.call('POST', '/api/auth/login', undefined, { role: 'store', id: 'ZZ9999', pin: '1111' });
    expect((await env.call('POST', '/api/auth/login', undefined, { role: 'store', id: 'ZZ9999', pin: '1111' })).status).toBe(401);
  });

  it('keeps every screen apart: a shop is not a BDM, and a BDM is not an admin', async () => {
    const shop = await env.login('OA0002');
    const bdm = await env.login('BDM003');
    expect((await env.call('GET', '/api/week', shop)).status).toBe(403);
    expect((await env.call('GET', '/api/outlets', shop)).status).toBe(403);
    expect((await env.call('GET', '/api/visits/anything', shop)).status).toBe(403);
    expect((await env.call('GET', '/api/admin/overview', shop)).status).toBe(403);
    expect((await env.call('GET', '/api/store/home', bdm)).status).toBe(403);
    expect((await env.call('GET', '/api/admin/overview', bdm)).status).toBe(403);
  });

  it('signs a user out of old sessions when an admin resets their PIN, for shops too', async () => {
    const admin = await env.login('ADM001');
    const bdm = await env.login('BDM008');
    const shop = await env.login('OA0003');
    await new Promise((r) => setTimeout(r, 15));
    expect((await env.call('POST', '/api/admin/users/BDM008/pin', admin, { pin: '2468' })).body.pin).toBe('2468');
    expect((await env.call('POST', '/api/admin/outlets/OA0003/store-pin', admin, {})).body.pin).toMatch(/^\d{4}$/);
    expect((await env.call('GET', '/api/me', bdm)).status).toBe(401);
    expect((await env.call('GET', '/api/me', shop)).status).toBe(401);
    expect(await env.login('BDM008', '2468')).toBeTruthy();
  });
});

describe('the optional site access code', () => {
  it('hides every name until the device has entered it', async () => {
    const gated = await makeEnv({ ACCESS_CODE: 'bazaar' });
    try {
      expect((await gated.call('GET', '/api/auth/config')).body).toMatchObject({ gateRequired: true, gateOpen: false });
      expect((await gated.call('GET', '/api/auth/directory?role=admin')).status).toBe(403);
      expect((await gated.call('GET', '/api/auth/directory?role=bdm&region=south')).status).toBe(403);
      expect((await gated.call('POST', '/api/auth/login', undefined, { role: 'admin', id: 'ADM001', pin: '0000' })).status).toBe(403);
      expect((await gated.call('POST', '/api/auth/gate', undefined, { code: 'wrong' })).status).toBe(401);

      const open = await gated.app.inject({ method: 'POST', url: '/api/auth/gate', headers: { 'x-forwarded-for': '10.8.8.8' }, payload: { code: 'bazaar' } });
      expect(open.statusCode).toBe(200);
      const cookie = String(open.headers['set-cookie']).split(';')[0]!;
      expect((await gated.call('GET', '/api/auth/config', cookie)).body.gateOpen).toBe(true);
      expect((await gated.call('GET', '/api/auth/directory?role=admin', cookie)).body).toHaveLength(4);
    } finally {
      await gated.app.close();
    }
  });
});

describe('visit slots and the shop’s answers', () => {
  let bdm: string;
  let shopId: string;
  let shop: string;
  let admin: string;
  const tomorrow = addDays(istDate(), 1);

  beforeAll(async () => {
    bdm = await env.login(BDM);
    admin = await env.login('ADM001');
    const o = env.db.prepare("SELECT id, lat, lon FROM outlets WHERE bdm_id = ? AND lat IS NOT NULL AND twins_json = '[]' AND neighbours_json = '[]' AND status = 'Active' ORDER BY id LIMIT 1 OFFSET 7").get(BDM) as { id: string; lat: number; lon: number };
    shopId = o.id;
    shop = await env.login(o.id);
  });

  it('a BDM asks, and the shop sees the question; asking also puts the shop on the plan', async () => {
    const id = randomUUID();
    const book = await env.call('POST', '/api/slots', bdm, { id, outletId: shopId, date: tomorrow, part: 'afternoon' });
    expect(book.body).toMatchObject({ id, date: tomorrow, part: 'afternoon', status: 'requested' });

    const week = await env.call('GET', `/api/week?date=${tomorrow}`, bdm);
    const stop = week.body.days.find((d: any) => d.date === tomorrow).stops.find((s: any) => s.outlet.id === shopId);
    expect(stop.slot).toMatchObject({ id, status: 'requested' });

    const home = await env.call('GET', '/api/store/home', shop);
    expect(home.body.requests).toHaveLength(1);
    expect(home.body.requests[0]).toMatchObject({ id, bdmName: 'Prakash M', part: 'afternoon' });
    // the shop's screen carries nothing else about the BDM
    expect(JSON.stringify(home.body)).not.toMatch(/BDM002|\+91/);
  });

  it('is safe to send twice, and a new request for the same day replaces the old one', async () => {
    const id = randomUUID();
    await env.call('POST', '/api/slots', bdm, { id, outletId: shopId, date: tomorrow, part: 'morning' });
    const again = await env.call('POST', '/api/slots', bdm, { id, outletId: shopId, date: tomorrow, part: 'morning' });
    expect(again.status).toBe(200);
    const home = await env.call('GET', '/api/store/home', shop);
    expect(home.body.requests).toHaveLength(1); // one question per day, the latest
    expect(home.body.requests[0].part).toBe('morning');
  });

  it('refuses the past, far-off days, and other BDMs’ shops', async () => {
    const body = { id: randomUUID(), outletId: shopId, part: 'morning' };
    expect((await env.call('POST', '/api/slots', bdm, { ...body, date: addDays(istDate(), -1) })).status).toBe(400);
    expect((await env.call('POST', '/api/slots', bdm, { ...body, id: randomUUID(), date: addDays(istDate(), 90) })).status).toBe(400);
    const other = env.db.prepare('SELECT id FROM outlets WHERE bdm_id != ? LIMIT 1').get(BDM) as { id: string };
    expect((await env.call('POST', '/api/slots', bdm, { id: randomUUID(), outletId: other.id, date: tomorrow, part: 'morning' })).status).toBe(403);
  });

  it('the shop says yes or no, and the BDM sees the answer', async () => {
    const home = await env.call('GET', '/api/store/home', shop);
    const slotId = home.body.requests[0].id;
    expect((await env.call('POST', `/api/store/slots/${slotId}/answer`, shop, { answer: 'yes' })).status).toBe(200);
    const after = await env.call('GET', '/api/store/home', shop);
    expect(after.body.requests).toHaveLength(0);
    expect(after.body.upcoming[0].id).toBe(slotId);
    const detail = await env.call('GET', `/api/outlets/${shopId}`, bdm);
    expect(detail.body.slot).toMatchObject({ id: slotId, status: 'confirmed' });

    expect((await env.call('POST', `/api/store/slots/${slotId}/answer`, shop, { answer: 'no' })).status).toBe(200); // may change its mind
    expect((await env.call('GET', `/api/outlets/${shopId}`, bdm)).body.slot.status).toBe('declined');
  });

  it('a shop cannot answer for another shop', async () => {
    const other = await env.login('OA0010');
    const slotId = (env.db.prepare("SELECT id FROM slots WHERE outlet_id = ? AND status != 'cancelled' LIMIT 1").get(shopId) as { id: string }).id;
    expect((await env.call('POST', `/api/store/slots/${slotId}/answer`, other, { answer: 'yes' })).status).toBe(404);
  });

  it('after the visit the shop is asked once; a shop that says no turns it into a dispute', async () => {
    const today = istDate();
    await env.call('POST', '/api/slots', bdm, { id: randomUUID(), outletId: shopId, date: today, part: 'morning' });
    const slot = env.db.prepare("SELECT id FROM slots WHERE outlet_id = ? AND slot_date = ? AND status = 'requested'").get(shopId, today) as { id: string };
    await env.call('POST', `/api/store/slots/${slot.id}/answer`, shop, { answer: 'yes' });

    const o = env.db.prepare('SELECT lat, lon FROM outlets WHERE id = ?').get(shopId) as { lat: number; lon: number };
    const vid = randomUUID();
    const ci = await env.call('POST', '/api/visits/check-in', bdm, { id: vid, outletId: shopId, at: now(), gps: { lat: o.lat, lon: o.lon, accuracyM: 12 } });
    expect(ci.body.visit.slotStatus).toBe('confirmed');
    expect(ci.body.visit.trust).toBe('strong');
    await env.call('POST', `/api/visits/${vid}/complete`, bdm, { at: now(), result: 'not_met', notMetReason: 'closed' });
    expect(env.db.prepare('SELECT status FROM slots WHERE id = ?').pluck().get(slot.id)).toBe('done');

    const home = await env.call('GET', '/api/store/home', shop);
    expect(home.body.visitChecks).toEqual([expect.objectContaining({ visitId: vid, bdmName: 'Prakash M', outcome: 'not_met' })]);

    expect((await env.call('POST', `/api/store/visits/${vid}/answer`, shop, { answer: 'no' })).status).toBe(200);
    expect((await env.call('POST', `/api/store/visits/${vid}/answer`, shop, { answer: 'yes' })).status).toBe(409); // final
    expect((await env.call('GET', '/api/store/home', shop)).body.visitChecks).toHaveLength(0);

    // a good location reading no longer rescues a visit the shop says never happened
    const feed = await env.call('GET', '/api/admin/visits?disputed=1', admin);
    expect(feed.body.visits).toHaveLength(1);
    expect(feed.body.visits[0]).toMatchObject({ id: vid, verification: 'location_match', shopConfirmation: 'no', trust: 'weak' });
    const overview = await env.call('GET', '/api/admin/overview', admin);
    expect(overview.body.totals.shopDisputed).toBe(1);
  });

  it('a shop that says yes settles a visit the phone could not', async () => {
    const o = env.db.prepare("SELECT id FROM outlets WHERE bdm_id = ? AND id != ? AND twins_json = '[]' AND neighbours_json = '[]' AND status = 'Active' ORDER BY id LIMIT 1").get(BDM, shopId) as { id: string };
    const other = await env.login(o.id);
    const vid = randomUUID();
    const ci = await env.call('POST', '/api/visits/check-in', bdm, { id: vid, outletId: o.id, at: now() }); // no location shared
    expect(ci.body.visit).toMatchObject({ verification: 'self_reported', trust: 'weak', shopConfirmation: null });
    await env.call('POST', `/api/visits/${vid}/complete`, bdm, { at: now(), result: 'not_met', notMetReason: 'owner_away' });
    await env.call('POST', `/api/store/visits/${vid}/answer`, other, { answer: 'yes' });
    const v = await env.call('GET', `/api/visits/${vid}`, bdm);
    expect(v.body).toMatchObject({ verification: 'self_reported', shopConfirmation: 'yes', trust: 'strong' });
  });

  it('a BDM can cancel a request', async () => {
    const id = randomUUID();
    await env.call('POST', '/api/slots', bdm, { id, outletId: shopId, date: addDays(istDate(), 3), part: 'evening' });
    expect((await env.call('POST', `/api/slots/${id}/cancel`, bdm)).body.status).toBe('cancelled');
    const home = await env.call('GET', '/api/store/home', shop);
    expect(home.body.requests.find((r: any) => r.id === id)).toBeUndefined();
  });
});

describe('upgrading a database made before roles, stores and slots', () => {
  it('turns managers into admins, keeps every reference intact, and gives shops a PIN column', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    // the database as an earlier version left it: migrations 1 and 2 applied, with data
    db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
    for (const m of migrations.filter((x) => x.id <= 2)) {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations VALUES (?,?,?)').run(m.id, m.name, 'x');
    }
    db.prepare("INSERT INTO users (id,name,role,territory,pin_hash,pin_set_at,login_code) VALUES ('MGR001','Old Manager','manager',NULL,'h','t','ABC123'),('BDM001','A BDM','bdm','Madurai','h','t','DEF456')").run();
    db.prepare("INSERT INTO outlets (id,name,type,town,bdm_id,status,counter_code) VALUES ('OA1','Shop','General Trade','Madurai','BDM001','Active','XYZ234')").run();
    db.prepare("INSERT INTO visits (id,bdm_id,outlet_id,visit_date,status,checked_in_at,received_at,verification) VALUES ('v1','BDM001','OA1','2026-08-01','met','a','b','location_match')").run();

    migrate(db);

    expect(db.prepare('SELECT id, role, title FROM users ORDER BY id').all()).toEqual([
      { id: 'BDM001', role: 'bdm', title: null },
      { id: 'MGR001', role: 'admin', title: 'Manager' },
    ]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.prepare('SELECT COUNT(*) AS n FROM visits').pluck().get()).toBe(1);
    expect(db.prepare("SELECT name FROM pragma_table_info('outlets') WHERE name = 'pin_hash'").all()).toHaveLength(1);
    expect(db.prepare("SELECT name FROM pragma_table_info('users') WHERE name = 'login_code'").all()).toHaveLength(0);
    // and a BDM can still be referenced by new rows
    db.prepare("INSERT INTO slots (id,outlet_id,bdm_id,slot_date,part,status,requested_at) VALUES ('s1','OA1','BDM001','2026-08-02','morning','requested','t')").run();
    expect(() => db.prepare("INSERT INTO slots (id,outlet_id,bdm_id,slot_date,part,status,requested_at) VALUES ('s2','OA1','NOBODY','2026-08-02','morning','requested','t')").run()).toThrow();
  });
});

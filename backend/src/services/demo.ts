/**
 * Optional sample activity so the manager screens have something to show before
 * a real week of visits exists.
 *
 * Everything created here is flagged is_demo, labelled "Demo" wherever it
 * appears, and removable in one click. It goes through the same check-in and
 * completion code as a real visit, so what you see is what real use produces.
 * It is never generated unless someone asks for it.
 */
import { randomUUID } from 'node:crypto';
import type { Db } from '../../../database/index.js';
import { addDays, weekDates } from '../domain/dates.js';
import { checkIn, completeVisit } from './visits.js';
import { getMetrics } from './outlets.js';
import { checklistFor } from '../../../shared/checklists.js';
import type { AuthUser } from '../plugins/auth.js';
import type { VisitSteps } from '../../../shared/types.js';

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Row {
  id: string;
  type: string;
  status: string;
  lat: number | null;
  lon: number | null;
  counter_code: string;
  neighbours_json: string;
}

const TIER_WEIGHT = { A: 6, B: 3, C: 1.5, N: 0.4 } as const;
const IST_OFFSET_MS = 5.5 * 3_600_000;

export function clearDemo(db: Db): void {
  db.transaction(() => {
    db.prepare('DELETE FROM visits WHERE is_demo = 1').run();
    db.prepare('DELETE FROM plan_stops WHERE is_demo = 1').run();
    db.prepare('DELETE FROM slots WHERE is_demo = 1').run();
  })();
}

export function generateDemo(db: Db, today: string): { visits: number } {
  clearDemo(db);
  const rand = rng(2026);
  const pickN = <T,>(list: T[], n: number) => [...list].sort(() => rand() - 0.5).slice(0, n);
  const metrics = getMetrics(db);
  const days = [...weekDates(addDays(today, -7)), ...weekDates(today)].filter((d) => d <= today && new Date(`${d}T00:00:00Z`).getUTCDay() !== 0);
  const bdms = db.prepare("SELECT id, name, role, territory FROM users WHERE role = 'bdm' ORDER BY id").all() as AuthUser[];
  let created = 0;

  for (const bdm of bdms) {
    const discipline = 0.45 + rand() * 0.5;
    const outlets = (db.prepare("SELECT id, type, status, lat, lon, counter_code, neighbours_json FROM outlets WHERE bdm_id = ? AND status NOT IN ('Hold','Inactive')").all(bdm.id) as Row[]);
    const pinned = outlets.filter((o) => o.lat != null);
    const weight = (o: Row) => {
      const m = metrics.byOutlet.get(o.id)!;
      return TIER_WEIGHT[m.tier] * (m.state === 'quiet' || m.state === 'declining' ? 2 : 1) * (0.5 + rand());
    };

    for (const date of days) {
      const count = 5 + Math.floor(rand() * 4);
      const chosen = [...outlets].map((o) => ({ o, w: weight(o) })).sort((a, b) => b.w - a.w).slice(0, count * 2);
      const stops = pickN(chosen, count).map((c) => c.o);
      const unplannedExtra = date === today ? 0 : 1 + Math.floor(rand() * 2);
      const planned = [...stops, ...pickN(outlets.filter((o) => !stops.includes(o)), unplannedExtra)];
      const ins = db.prepare('INSERT OR IGNORE INTO plan_stops (bdm_id, date, outlet_id, position, is_demo) VALUES (?,?,?,?,1)');
      planned.forEach((o, i) => ins.run(bdm.id, date, o.id, i));

      // Most visits were asked for ahead of time; the shop said yes to most of those.
      const askSlot = db.prepare("INSERT INTO slots (id, outlet_id, bdm_id, slot_date, part, status, requested_at, responded_at, is_demo) VALUES (?,?,?,?,?,?,?,?,1)");
      for (const o of stops) {
        if (rand() > 0.65) continue;
        const roll = rand();
        const status = roll < 0.72 ? 'confirmed' : roll < 0.9 ? 'requested' : 'declined';
        const asked = new Date(Date.parse(`${addDays(date, -1)}T05:00:00Z`)).toISOString();
        askSlot.run(randomUUID(), o.id, bdm.id, date, ['morning', 'afternoon', 'evening'][Math.floor(rand() * 3)], status, asked, status === 'requested' ? null : asked);
      }

      let minutes = 10 * 60 + Math.floor(rand() * 40);
      for (const o of stops) {
        const at = new Date(Date.parse(`${date}T00:00:00Z`) - IST_OFFSET_MS + minutes * 60_000);
        if (at.getTime() > Date.now() - 30 * 60_000) break; // nothing in the future
        const crowded = o.neighbours_json !== '[]';
        const roll = rand();
        let gps: { lat: number; lon: number; accuracyM: number } | null = null;
        let code: string | null = null;
        const base = o.lat != null ? { lat: o.lat, lon: o.lon! } : pinned.length ? { lat: pinned[0]!.lat!, lon: pinned[0]!.lon! } : null;
        const jitter = (m: number) => ((rand() - 0.5) * 2 * m) / 111_000;
        if (base && roll < discipline * 0.92) {
          gps = { lat: base.lat + jitter(22), lon: base.lon + jitter(22), accuracyM: 10 + rand() * 25 };
          if (crowded && rand() < discipline) code = o.counter_code;
        } else if (base && roll < discipline * 0.92 + 0.05) {
          gps = { lat: base.lat + jitter(220), lon: base.lon + jitter(220), accuracyM: 15 + rand() * 30 };
        } else if (base && rand() < 0.4) {
          gps = { lat: base.lat + jitter(2500), lon: base.lon + jitter(2500), accuracyM: 20 };
        }

        const id = randomUUID();
        const res = checkIn(db, bdm, { id, outletId: o.id, at: at.toISOString(), gps, code }, new Date(at.getTime() + 20_000));
        db.prepare('UPDATE visits SET is_demo = 1 WHERE id = ?').run(res.visit.id);

        const duration = 6 + Math.floor(rand() * 20);
        const done = new Date(at.getTime() + duration * 60_000);
        if (rand() < 0.14) {
          completeVisit(db, bdm, id, { at: done.toISOString(), result: 'not_met', notMetReason: rand() < 0.5 ? 'closed' : 'owner_away' }, done);
        } else {
          completeVisit(db, bdm, id, { at: done.toISOString(), result: 'met', steps: demoSteps(o, date, rand, discipline) }, done);
        }
        // The shop's own word on whether the BDM came. Careful BDMs are confirmed; a few of the others are not.
        const shopRoll = rand();
        const answer = shopRoll < 0.18 ? null : shopRoll < 0.18 + (0.82 * (1 - (1 - discipline) * 0.55)) ? 'yes' : 'no';
        if (answer) db.prepare('UPDATE visits SET shop_confirmation = ?, shop_responded_at = ? WHERE id = ?').run(answer, done.toISOString(), id);
        created++;
        minutes += duration + 12 + Math.floor(rand() * 30);
      }
    }
  }
  return { visits: created };
}

function demoSteps(o: Row, date: string, rand: () => number, discipline: number): VisitSteps {
  const list = checklistFor(o.type).steps;
  const blockerOptions = list.find((s) => s.key === 'blockers')!.options!.map((x) => x.id);
  const helpOptions = list.find((s) => s.key === 'help')!.options!.map((x) => x.id);
  const did = () => rand() < 0.55 + discipline * 0.45;
  const pick = (opts: string[], n: number) => [...opts].sort(() => rand() - 0.5).slice(0, n);
  const collectRoll = rand();
  const orderRoll = rand();
  const hasBlockers = did();
  const hasHelp = did();
  const hasCollect = did();
  const hasOrder = did();
  return {
    review: { done: did() },
    blockers: { done: hasBlockers, reasons: hasBlockers ? pick(blockerOptions.filter((x) => x !== 'other'), 1 + Math.floor(rand() * 2)) : [] },
    help: { done: hasHelp, actions: hasHelp ? pick(helpOptions.filter((x) => x !== 'other'), Math.floor(rand() * 3)) : [], dueDate: addDays(date, 7) },
    collect: hasCollect
      ? collectRoll < 0.35
        ? { done: true, status: 'collected', amount: (20 + Math.floor(rand() * 180)) * 1000 }
        : collectRoll < 0.8
          ? { done: true, status: 'nothing_due' }
          : { done: true, status: 'promised', promisedDate: addDays(date, 5) }
      : { done: false },
    order: hasOrder
      ? orderRoll < 0.45
        ? { done: true, status: 'placed', units: 1 + Math.floor(rand() * 12) }
        : orderRoll < 0.75
          ? { done: true, status: 'promised', expectedDate: addDays(date, 6) }
          : { done: true, status: 'none' }
      : { done: false },
  };
}

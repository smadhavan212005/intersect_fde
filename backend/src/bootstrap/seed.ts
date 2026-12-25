/**
 * Loads the four source files into the database. Runs once, on an empty
 * database, and is safe to call again (it does nothing if users already exist).
 *
 * Nothing is dropped silently: every row we cannot use is counted in the report
 * that is stored under settings.seed_report and logged at startup.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'csv-parse/sync';
import type { Db } from '../../../database/index.js';
import { setSetting } from '../../../database/index.js';
import { hashPin, randomCounterCode } from '../domain/pin.js';
import { inTamilNaduBounds } from '../domain/geo.js';
import {
  normalizeCreditDays,
  normalizePhone,
  normalizePurpose,
  normalizeStatus,
  normalizeTime,
  parseDate,
  toIntOrNull,
  townKey,
} from '../domain/normalize.js';
import { recomputeNeighbours } from '../services/outlet-geo.js';

type Row = Record<string, string>;

function readCsv(dir: string, file: string): Row[] {
  const text = readFileSync(join(dir, file), 'utf8');
  return parse(text, { columns: true, skip_empty_lines: true, bom: true, trim: false }) as Row[];
}

export interface SeedOptions {
  dataDir: string;
  /** PIN every account starts with. */
  defaultPin: string;
}

export interface SeedReport {
  users: number;
  admins: number;
  outlets: number;
  billingRows: number;
  legacyVisits: number;
  skipped: Record<string, number>;
}

export function isSeeded(db: Db): boolean {
  return (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n > 0;
}

export function seed(db: Db, opts: SeedOptions): SeedReport {
  const skipped: Record<string, number> = {};
  const skip = (why: string) => (skipped[why] = (skipped[why] ?? 0) + 1);
  const now = new Date().toISOString();

  const bdms = readCsv(opts.dataDir, 'bdms.csv');
  const outlets = readCsv(opts.dataDir, 'outlets.csv');
  const billing = readCsv(opts.dataDir, 'billing-monthly.csv');
  const visits = readCsv(opts.dataDir, 'visit-log.csv');

  const report: SeedReport = { users: 0, admins: 0, outlets: 0, billingRows: 0, legacyVisits: 0, skipped };
  // One hash for every account that starts on the default PIN. Anyone can set a fresh, uniquely salted one later.
  const startingPin = hashPin(opts.defaultPin);

  db.transaction(() => {
    const insertUser = db.prepare('INSERT INTO users (id, name, role, title, territory, phone, joined_on, pin_hash, pin_set_at) VALUES (?,?,?,?,?,?,?,?,?)');
    readCsv(opts.dataDir, 'admins.csv').forEach((a, i) => {
      insertUser.run(`ADM${String(i + 1).padStart(3, '0')}`, a['Name']!.trim(), 'admin', a['Title']?.trim() || 'Admin', null, null, null, startingPin, now);
      report.admins++;
    });

    const territoryToBdm = new Map<string, string>();
    for (const b of bdms) {
      const id = b['BDM Code']!.trim();
      const territory = b['Territory']!.trim();
      territoryToBdm.set(townKey(territory), id);
      insertUser.run(id, b['Name']!.trim(), 'bdm', null, territory, normalizePhone(b['Phone'] ?? ''), parseDate(b['Joined'] ?? ''), startingPin, now);
      report.users++;
    }

    const insertOutlet = db.prepare(
      `INSERT INTO outlets (id, name, type, town, bdm_id, owner_name, phone, onboarded_on, credit_days, lat, lon, status, counter_code, pin_hash, pin_set_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    const bdmTerritory = new Map(bdms.map((b) => [b['BDM Code']!.trim(), b['Territory']!.trim()]));
    const known = new Set<string>();
    for (const o of outlets) {
      const id = o['Outlet Code']!.trim();
      const bdm = territoryToBdm.get(townKey(o['Town'] ?? ''));
      if (!id || known.has(id)) {
        skip('outlet: duplicate or blank code');
        continue;
      }
      if (!bdm) {
        skip('outlet: town does not match any BDM territory');
        continue;
      }
      let lat: number | null = parseFloat(o['Latitude'] ?? '');
      let lon: number | null = parseFloat(o['Longitude'] ?? '');
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        lat = lon = null;
      } else if (!inTamilNaduBounds(lat, lon)) {
        skip('outlet: pin outside Tamil Nadu, pin dropped');
        lat = lon = null;
      }
      known.add(id);
      insertOutlet.run(
        id,
        o['Outlet Name']!.trim(),
        o['Type']!.trim(),
        bdmTerritory.get(bdm)!,
        bdm,
        o['Owner Name']?.trim() || null,
        normalizePhone(o['Phone'] ?? ''),
        parseDate(o['Onboarded'] ?? ''),
        normalizeCreditDays(o['Credit Days'] ?? ''),
        lat,
        lon,
        normalizeStatus(o['Status'] ?? ''),
        randomCounterCode(),
        startingPin,
        now,
      );
      report.outlets++;
    }

    const insertBilling = db.prepare(
      `INSERT INTO billing (outlet_id, month, units, value) VALUES (?,?,?,?)
       ON CONFLICT(outlet_id, month) DO UPDATE SET units = units + excluded.units, value = value + excluded.value`,
    );
    for (const b of billing) {
      const id = b['Outlet Code']!.trim();
      const units = toIntOrNull(b['Units'] ?? '');
      const value = toIntOrNull(b['Value'] ?? '');
      if (!known.has(id)) skip('billing: outlet not in master');
      else if (!/^\d{4}-\d{2}$/.test(b['Month'] ?? '')) skip('billing: bad month');
      else if (units === null || value === null) skip('billing: unreadable number');
      else {
        insertBilling.run(id, b['Month'], units, value);
        report.billingRows++;
      }
    }

    const insertLegacy = db.prepare(
      `INSERT INTO legacy_visits (id, bdm_id, outlet_id, visit_date, check_in, duration_mins, purpose, remarks)
       VALUES (?,?,?,?,?,?,?,?)`,
    );
    const bdmIds = new Set(bdmTerritory.keys());
    for (const v of visits) {
      const date = parseDate(v['Visit Date'] ?? '');
      const outlet = v['Outlet Code']?.trim() ?? '';
      const bdm = v['BDM Code']?.trim() ?? '';
      if (!date) skip('visit log: unreadable date');
      else if (!known.has(outlet)) skip('visit log: outlet not in master');
      else if (!bdmIds.has(bdm)) skip('visit log: unknown BDM');
      else {
        insertLegacy.run(
          v['Visit ID']!.trim(),
          bdm,
          outlet,
          date,
          normalizeTime(v['Check In'] ?? ''),
          toIntOrNull(v['Duration (mins)'] ?? ''),
          normalizePurpose(v['Purpose'] ?? ''),
          v['Remarks']?.trim() || null,
        );
        report.legacyVisits++;
      }
    }

    recomputeNeighbours(db);
    setSetting(db, 'seed_report', JSON.stringify({ ...report, at: now }));
  })();

  return report;
}

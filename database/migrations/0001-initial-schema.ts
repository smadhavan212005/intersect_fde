import type { Migration } from './index.js';

export const initialSchema: Migration = {
  id: 1,
  name: 'initial schema',
  sql: `
CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('bdm','manager')),
  territory   TEXT,
  phone       TEXT,
  joined_on   TEXT,
  pin_hash    TEXT NOT NULL,
  pin_set_at  TEXT NOT NULL
);

CREATE TABLE outlets (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  type            TEXT NOT NULL,
  town            TEXT NOT NULL,
  bdm_id          TEXT NOT NULL REFERENCES users(id),
  owner_name      TEXT,
  phone           TEXT,
  onboarded_on    TEXT,
  credit_days     INTEGER,
  lat             REAL,
  lon             REAL,
  status          TEXT NOT NULL,
  counter_code    TEXT NOT NULL,
  neighbours_json TEXT NOT NULL DEFAULT '[]',
  twins_json      TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX idx_outlets_bdm ON outlets(bdm_id);

CREATE TABLE billing (
  outlet_id TEXT NOT NULL REFERENCES outlets(id),
  month     TEXT NOT NULL,
  units     INTEGER NOT NULL,
  value     INTEGER NOT NULL,
  PRIMARY KEY (outlet_id, month)
);

-- The visit log as it was submitted. Kept for history and for the audit; never
-- treated as evidence that a visit happened.
CREATE TABLE legacy_visits (
  id            TEXT PRIMARY KEY,
  bdm_id        TEXT NOT NULL,
  outlet_id     TEXT NOT NULL REFERENCES outlets(id),
  visit_date    TEXT NOT NULL,
  check_in      TEXT,
  duration_mins INTEGER,
  purpose       TEXT NOT NULL,
  remarks       TEXT
);
CREATE INDEX idx_legacy_outlet ON legacy_visits(outlet_id, visit_date);
CREATE INDEX idx_legacy_bdm_date ON legacy_visits(bdm_id, visit_date);

CREATE TABLE plan_stops (
  bdm_id    TEXT NOT NULL REFERENCES users(id),
  date      TEXT NOT NULL,
  outlet_id TEXT NOT NULL REFERENCES outlets(id),
  position  INTEGER NOT NULL,
  is_demo   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bdm_id, date, outlet_id)
);

CREATE TABLE visits (
  id              TEXT PRIMARY KEY,
  bdm_id          TEXT NOT NULL REFERENCES users(id),
  outlet_id       TEXT NOT NULL REFERENCES outlets(id),
  visit_date      TEXT NOT NULL,
  planned         INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL CHECK (status IN ('open','met','not_met')),
  checked_in_at   TEXT NOT NULL,
  received_at     TEXT NOT NULL,
  completed_at    TEXT,
  clock_adjusted  INTEGER NOT NULL DEFAULT 0,
  gps_lat         REAL,
  gps_lon         REAL,
  gps_accuracy_m  REAL,
  distance_m      INTEGER,
  code_matched    INTEGER NOT NULL DEFAULT 0,
  verification    TEXT NOT NULL,
  not_met_reason  TEXT,
  steps_json      TEXT,
  steps_done      INTEGER NOT NULL DEFAULT 0,
  collected       INTEGER,
  order_units     INTEGER,
  note            TEXT,
  is_demo         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_visits_bdm_date ON visits(bdm_id, visit_date);
CREATE INDEX idx_visits_outlet ON visits(outlet_id, visit_date);
CREATE INDEX idx_visits_date ON visits(visit_date);

CREATE TABLE commitments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  visit_id    TEXT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  outlet_id   TEXT NOT NULL REFERENCES outlets(id),
  bdm_id      TEXT NOT NULL REFERENCES users(id),
  kind        TEXT NOT NULL CHECK (kind IN ('help','collection','order','revisit')),
  text        TEXT NOT NULL,
  due_date    TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','dropped')),
  created_at  TEXT NOT NULL,
  closed_at   TEXT
);
CREATE INDEX idx_commit_outlet ON commitments(outlet_id, status);
CREATE INDEX idx_commit_bdm ON commitments(bdm_id, status, due_date);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`,
};

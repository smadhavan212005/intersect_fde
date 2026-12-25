import type { Migration } from './index.js';

/**
 * Three kinds of sign-in: BDMs, admins (the manager, TAs and others) and stores.
 * Adds visit slots (a BDM asks, the shop answers) and the shop's own yes or no on whether a visit happened.
 *
 * SQLite cannot change which values a column allows, so `users` is rebuilt. The runner turns foreign keys off for
 * this migration and checks them again before committing.
 */
export const rolesStoresSlots: Migration = {
  id: 3,
  name: 'roles, store sign-in, visit slots',
  foreignKeys: false,
  sql: `
CREATE TABLE users_new (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('bdm','admin')),
  title       TEXT,
  territory   TEXT,
  phone       TEXT,
  joined_on   TEXT,
  pin_hash    TEXT NOT NULL,
  pin_set_at  TEXT NOT NULL
);
INSERT INTO users_new (id, name, role, title, territory, phone, joined_on, pin_hash, pin_set_at)
  SELECT id, name, CASE role WHEN 'manager' THEN 'admin' ELSE role END,
         CASE role WHEN 'manager' THEN 'Manager' END, territory, phone, joined_on, pin_hash, pin_set_at
  FROM users;
DROP INDEX IF EXISTS idx_users_login_code;
DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

-- A shop signs in as itself: its outlet code plus a PIN.
ALTER TABLE outlets ADD COLUMN pin_hash TEXT;
ALTER TABLE outlets ADD COLUMN pin_set_at TEXT;

CREATE TABLE slots (
  id            TEXT PRIMARY KEY,
  outlet_id     TEXT NOT NULL REFERENCES outlets(id),
  bdm_id        TEXT NOT NULL REFERENCES users(id),
  slot_date     TEXT NOT NULL,
  part          TEXT NOT NULL CHECK (part IN ('morning','afternoon','evening')),
  status        TEXT NOT NULL CHECK (status IN ('requested','confirmed','declined','cancelled','done')),
  requested_at  TEXT NOT NULL,
  responded_at  TEXT,
  is_demo       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_slots_outlet ON slots(outlet_id, slot_date);
CREATE INDEX idx_slots_bdm ON slots(bdm_id, slot_date);

ALTER TABLE visits ADD COLUMN slot_id TEXT;
ALTER TABLE visits ADD COLUMN shop_confirmation TEXT;
ALTER TABLE visits ADD COLUMN shop_responded_at TEXT;
CREATE INDEX idx_visits_shop_confirmation ON visits(outlet_id, shop_confirmation);
`,
};

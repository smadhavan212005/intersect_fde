import type { Migration } from './index.js';

/** A personal sign-in code per user, so the login screen never has to list people. Backfilled at startup for existing rows. */
export const loginCodes: Migration = {
  id: 2,
  name: 'personal sign-in codes',
  sql: `
ALTER TABLE users ADD COLUMN login_code TEXT;
CREATE UNIQUE INDEX idx_users_login_code ON users(login_code);
`,
};

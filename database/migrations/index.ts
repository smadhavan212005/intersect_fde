/**
 * Schema migrations, applied in order and recorded in schema_migrations.
 * Each lives in its own TypeScript module (not a .sql file) so the production bundle is a single
 * file with nothing to locate at runtime. Never edit an applied migration; add the next number.
 */
import { initialSchema } from './0001-initial-schema.js';
import { loginCodes } from './0002-login-codes.js';
import { rolesStoresSlots } from './0003-roles-stores-slots.js';

export interface Migration {
  id: number;
  name: string;
  sql: string;
  /** Set to false for a migration that rebuilds a table other tables point at. Checked before it commits. */
  foreignKeys?: false;
}

export const migrations: Migration[] = [initialSchema, loginCodes, rolesStoresSlots];

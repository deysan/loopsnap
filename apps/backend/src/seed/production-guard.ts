import { sql } from 'drizzle-orm';
import { Client } from 'pg';

import type { Env } from '../config/env.js';
import type { Database } from '../database/database.tokens.js';

/** The seed was started against a database that may be a real one. */
export class SeedRefusedError extends Error {
  constructor(reason: string) {
    super(`Refused to write demo data: ${reason}`);
    this.name = 'SeedRefusedError';
  }
}

const LOCAL_HOST = /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/i;

/** Roles that only the managed PostgreSQL of a cloud provider has. */
const MANAGED_ROLES = [
  'rds_superuser', // Amazon RDS and Aurora
  'cloudsqlsuperuser', // Google Cloud SQL
  'azure_pg_admin', // Azure
  'neon_superuser', // Neon, also behind Vercel
  'supabase_admin', // Supabase
];

/** The settings that tell where the seed would write. */
export type SeedTarget = Pick<
  Env,
  'NODE_ENV' | 'DATABASE_URL' | 'UI_URL' | 'BETTER_AUTH_URL' | 'STORAGE_TYPE'
>;

/**
 * Lets only a database on this machine through. The passwords of the demo users are public, so in
 * production they would be open doors. A list of what is allowed, not of what is forbidden: an
 * address nobody thought of is refused. There is no switch to turn this off.
 *
 * @throws SeedRefusedError in production, for any other host, and for an S3 bucket.
 */
export function assertLocalTarget(env: SeedTarget): void {
  if (env.NODE_ENV === 'production') throw new SeedRefusedError('NODE_ENV is production.');

  // The pictures would land in a real bucket, next to those of real users.
  if (env.STORAGE_TYPE === 's3') throw new SeedRefusedError('STORAGE_TYPE is s3.');

  // Production settings in which NODE_ENV was forgotten: it is "development" by default.
  for (const name of ['UI_URL', 'BETTER_AUTH_URL'] as const) {
    const { hostname } = new URL(env[name]);
    if (!LOCAL_HOST.test(hostname)) {
      throw new SeedRefusedError(`${name} is on "${hostname}", so this is not a local setup.`);
    }
  }

  // Asked from the client that `pg` would connect with, not read from the text of the address:
  // `?host=` in it, or PGHOST without a host in it, lead somewhere else.
  const { host } = new Client({ connectionString: env.DATABASE_URL });
  if (!LOCAL_HOST.test(host)) {
    throw new SeedRefusedError(
      `the database is on "${host}". Demo data goes only into a database on this machine.`,
    );
  }
}

/**
 * A tunnel makes a database in the cloud look local, so the server is asked what it is. This one is
 * a list of what is forbidden: a tunnel to a provider that is not in `MANAGED_ROLES`, or to a
 * PostgreSQL on a server of our own, is not noticed.
 *
 * @throws SeedRefusedError when it is a managed one.
 */
export async function assertNotManaged(db: Database): Promise<void> {
  const { rows } = await db.execute<{ rolname: string }>(
    sql`select rolname from pg_roles where ${sql.join(
      MANAGED_ROLES.map((role) => sql`rolname = ${role}`),
      sql` or `,
    )}`,
  );
  if (rows[0]) {
    throw new SeedRefusedError(
      `the server has the role "${rows[0].rolname}", so it is a managed database behind a local address.`,
    );
  }
}

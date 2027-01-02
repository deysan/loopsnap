import { existsSync } from 'node:fs';

import { defineConfig } from 'drizzle-kit';

import { databaseUrlSchema } from './src/config/database-url.js';

// Relative to apps/backend: pnpm runs package scripts there, and drizzle-kit resolves `schema`
// and `out` from the working directory too. (drizzle-kit loads this file as CommonJS, so
// `import.meta.dirname`, which `src/config/env.ts` uses, is not available here.)
const ROOT_ENV_FILE = '../../.env';

// drizzle-kit does not read env files. Load the repo-root one like the app does; variables that
// are already set (CI, the shell) win, because loadEnvFile never overwrites them.
if (existsSync(ROOT_ENV_FILE)) {
  process.loadEnvFile(ROOT_ENV_FILE);
}

const databaseUrl = databaseUrlSchema.safeParse(process.env.DATABASE_URL);
if (!databaseUrl.success) {
  // Same rule and message as the backend's startup check; never prints the value.
  console.error(`DATABASE_URL ${databaseUrl.error.issues[0]?.message ?? 'is invalid'}`);
  process.exit(1);
}

if (process.env.DATABASE_CA_FILE !== undefined) {
  // drizzle-kit makes its own connection and would ignore the setting: no TLS, and nobody would notice.
  console.error(
    'DATABASE_CA_FILE is set, and drizzle-kit does not use it. Apply the migrations with `node dist/database/migrate.js`.',
  );
  process.exit(1);
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema.ts',
  out: './drizzle',
  dbCredentials: { url: databaseUrl.data },
  // Ask before statements that can lose data, and print the SQL that runs.
  strict: true,
  verbose: true,
});

import { z } from 'zod';

const DATABASE_URL_HINT =
  'must be a PostgreSQL connection string like postgresql://user:password@host:5432/db';

/**
 * The `DATABASE_URL` rule, shared by the app's env schema and `drizzle.config.ts`. Kept apart
 * from `env.ts` and free of `import.meta`, because drizzle-kit loads its config as CommonJS.
 */
export const databaseUrlSchema = z.url({
  protocol: /^postgres(ql)?$/,
  error: (issue) =>
    issue.input === undefined ? `is required: ${DATABASE_URL_HINT}` : DATABASE_URL_HINT,
});

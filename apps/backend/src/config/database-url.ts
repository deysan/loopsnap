import { z } from 'zod';

const DATABASE_URL_HINT =
  'must be a PostgreSQL connection string like postgresql://user:password@host:5432/db, with special characters in the password percent-encoded';

/**
 * An `@` after the first `/`, `?` or `#`: one of these stands unencoded in the password and ends the host
 * there. The address can still parse, with a part of the password as the host, and then every failed
 * connection would log that part ("getaddrinfo ENOTFOUND …").
 */
const PASSWORD_CUT_OFF = /^[^:]*:\/\/[^/?#]*[/?#].*@/s;

/**
 * The `DATABASE_URL` rule, shared by the app's env schema and `drizzle.config.ts`. Kept apart
 * from `env.ts` and free of `import.meta`, because drizzle-kit loads its config as CommonJS.
 */
export const databaseUrlSchema = z
  .url({
    protocol: /^postgres(ql)?$/,
    error: (issue) =>
      issue.input === undefined ? `is required: ${DATABASE_URL_HINT}` : DATABASE_URL_HINT,
  })
  // An address that does not parse has its message from `z.url` already.
  .refine((url) => !URL.canParse(url) || !PASSWORD_CUT_OFF.test(url), { error: DATABASE_URL_HINT });

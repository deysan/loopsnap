import { resolve } from 'node:path';

import type { ConfigModuleOptions } from '@nestjs/config';
import { z } from 'zod';

/**
 * The repo-root env file shared with Docker Compose (T-2.1). Resolved from this module's
 * folder, which sits at the same depth in `src/config` and `dist/config`, so it does not
 * depend on the directory the process starts in. A missing file is fine: CI and production
 * set real variables, and real variables always win over the file.
 */
export const ROOT_ENV_FILE = resolve(import.meta.dirname, '../../../../.env');

const DATABASE_URL_HINT =
  'must be a PostgreSQL connection string like postgresql://user:password@host:5432/db';

export const envSchema = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: (issue) =>
      issue.input === undefined ? `is required: ${DATABASE_URL_HINT}` : DATABASE_URL_HINT,
  }),
  PORT: z.coerce
    .number({ error: 'must be a whole number between 1 and 65535' })
    .int({ error: 'must be a whole number between 1 and 65535' })
    .min(1, { error: 'must be a whole number between 1 and 65535' })
    .max(65535, { error: 'must be a whole number between 1 and 65535' })
    .default(4000),
  NODE_ENV: z
    .enum(['development', 'test', 'production'], {
      error: 'must be development, test or production',
    })
    .default('development'),
});

/** Validated configuration, as `ConfigService<Env, true>` serves it. */
export type Env = z.output<typeof envSchema>;

export const configModuleOptions = {
  isGlobal: true,
  cache: true,
  envFilePath: ROOT_ENV_FILE,
  validationSchema: envSchema,
} satisfies ConfigModuleOptions;

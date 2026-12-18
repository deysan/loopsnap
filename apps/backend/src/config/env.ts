import { resolve } from 'node:path';

import type { ConfigModuleOptions } from '@nestjs/config';
import { z } from 'zod';

import { databaseUrlSchema } from './database-url.js';

/**
 * The repo-root env file shared with Docker Compose (T-2.1). Resolved from this module's
 * folder, which sits at the same depth in `src/config` and `dist/config`, so it does not
 * depend on the directory the process starts in. A missing file is fine: CI and production
 * set real variables, and real variables always win over the file.
 */
export const ROOT_ENV_FILE = resolve(import.meta.dirname, '../../../../.env');

const HTTP_URL = /^https?$/;
const MIN_SECRET_LENGTH = 32;
const SECRET_HINT = `must be a random string of at least ${MIN_SECRET_LENGTH} characters (e.g. openssl rand -base64 32)`;

export const envSchema = z
  .object({
    DATABASE_URL: databaseUrlSchema,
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
    /** Signs session cookies and encrypts auth data. Rotating it signs every user out. */
    BETTER_AUTH_SECRET: z
      .string({
        error: (issue) => (issue.input === undefined ? `is required: ${SECRET_HINT}` : SECRET_HINT),
      })
      .min(MIN_SECRET_LENGTH, { error: SECRET_HINT }),
    /** The web app's address: the only browser origin the auth endpoints trust. */
    UI_URL: z
      .url({
        protocol: HTTP_URL,
        error: (issue) =>
          issue.input === undefined
            ? 'is required: the web app address, like http://localhost:3000'
            : 'must be an http(s) address like http://localhost:3000',
      })
      .transform((url) => new URL(url).origin),
    /**
     * The backend's public address, used by the auth library for callback URLs. Optional in
     * development and tests (defaults to http://localhost:<PORT>), required in production.
     */
    BETTER_AUTH_URL: z
      .url({ protocol: HTTP_URL, error: 'must be an http(s) address like http://localhost:4000' })
      .optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.BETTER_AUTH_URL === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['BETTER_AUTH_URL'],
        message: 'is required in production: the public address of the backend',
      });
    }
  })
  .transform((env) => ({
    ...env,
    BETTER_AUTH_URL: env.BETTER_AUTH_URL ?? `http://localhost:${env.PORT}`,
  }));

/** Validated configuration, as `ConfigService<Env, true>` serves it. */
export type Env = z.output<typeof envSchema>;

export const configModuleOptions = {
  isGlobal: true,
  cache: true,
  envFilePath: ROOT_ENV_FILE,
  validationSchema: envSchema,
} satisfies ConfigModuleOptions;

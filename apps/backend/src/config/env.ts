import { isAbsolute, resolve } from 'node:path';

import type { ConfigModuleOptions } from '@nestjs/config';
import { z } from 'zod';

import { FAL_MODEL_IDS } from '../animations/providers/fal-models.js';
import { databaseUrlSchema } from './database-url.js';

/**
 * The repo-root env file shared with Docker Compose (T-2.1). Resolved from this module's
 * folder, which sits at the same depth in `src/config` and `dist/config`, so it does not
 * depend on the directory the process starts in. A missing file is fine: CI and production
 * set real variables, and real variables always win over the file.
 */
const REPO_ROOT = resolve(import.meta.dirname, '../../../..');
export const ROOT_ENV_FILE = resolve(REPO_ROOT, '.env');

/** Where the local storage provider keeps uploads by default: the git-ignored `uploads/`. */
export const DEFAULT_UPLOAD_DIR = resolve(REPO_ROOT, 'uploads');

const HTTP_URL = /^https?$/;
const MIN_SECRET_LENGTH = 32;
const SECRET_HINT = `must be a random string of at least ${MIN_SECRET_LENGTH} characters (e.g. openssl rand -base64 32)`;

const HTTPS_IN_PRODUCTION = 'must use https:// in production';
/** Prefixes of the secrets committed in the example env file and the test config. */
const PUBLIC_SECRET_PREFIXES = ['dev-only', 'test-only'];

/** The shape of a fal key. Also keeps out a line break, which would end the header it is sent in. */
export const FAL_KEY_PATTERN = /^[\w:.-]{20,300}$/;

/** The longest `ANIMATION_TIME_LIMIT_SECONDS`. A job in the queue must live longer than this. */
export const MAX_TIME_LIMIT_SECONDS = 3600;
const TIME_LIMIT_HINT = `must be a whole number between 5 and ${MAX_TIME_LIMIT_SECONDS}`;

// A new variable also goes into `dev.passThroughEnv` in the root turbo.json, or `pnpm dev` hides it.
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
    /**
     * Folder of the local storage provider (T-6.4). A relative path counts from the repo root,
     * not from the folder the process starts in, like the env file above.
     */
    UPLOAD_DIR: z
      .string()
      .trim()
      .min(1, { error: 'must be a folder path' })
      .default(DEFAULT_UPLOAD_DIR)
      .transform((dir) => (isAbsolute(dir) ? dir : resolve(REPO_ROOT, dir))),
    /**
     * Who makes the loops of Motion (T-B.3). `mock` is free and sends nothing. `real` lets the style
     * decide between ffmpeg on this machine and fal, which costs money.
     */
    ANIMATION_PROVIDER: z.enum(['mock', 'real'], { error: 'must be mock or real' }).default('mock'),
    /** The model of new loops at fal. A loop that has started keeps its own (ADR 0011). */
    ANIMATION_FAL_MODEL: z
      .enum(FAL_MODEL_IDS, { error: `must be one of ${FAL_MODEL_IDS.join(', ')}` })
      .default('gemini-omni-flash-1.2'),
    /**
     * How long a loop may take, from the moment the worker starts it (T-B.4). Then it has failed, also
     * when the provider says that it is still at work. The slowest loop of T-B.1 took 75 seconds.
     */
    ANIMATION_TIME_LIMIT_SECONDS: z.coerce
      .number({ error: TIME_LIMIT_HINT })
      .int({ error: TIME_LIMIT_HINT })
      .min(5, { error: TIME_LIMIT_HINT })
      .max(MAX_TIME_LIMIT_SECONDS, { error: TIME_LIMIT_HINT })
      .default(300),
    FAL_KEY: z
      .string()
      .regex(FAL_KEY_PATTERN, { error: 'must be one fal key, without spaces or quotes' })
      .optional(),
  })
  .superRefine((env, ctx) => {
    if (env.ANIMATION_PROVIDER === 'real' && env.FAL_KEY === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['FAL_KEY'],
        message: 'is required when ANIMATION_PROVIDER is real',
      });
    }
    if (env.NODE_ENV !== 'production') return;
    if (env.BETTER_AUTH_URL === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['BETTER_AUTH_URL'],
        message: 'is required in production: the public address of the backend',
      });
    } else if (!env.BETTER_AUTH_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['BETTER_AUTH_URL'], message: HTTPS_IN_PRODUCTION });
    }
    // Secure cookies (production) never travel back from a plain-http page.
    if (!env.UI_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['UI_URL'], message: HTTPS_IN_PRODUCTION });
    }
    // The example and test secrets are public: anyone could forge session cookies with them.
    if (PUBLIC_SECRET_PREFIXES.some((prefix) => env.BETTER_AUTH_SECRET.startsWith(prefix))) {
      ctx.addIssue({
        code: 'custom',
        path: ['BETTER_AUTH_SECRET'],
        message: 'is a public example value: generate a new one for production',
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

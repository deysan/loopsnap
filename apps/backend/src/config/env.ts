import { isAbsolute, resolve } from 'node:path';

import type { ConfigModuleOptions } from '@nestjs/config';
import { PROXY_SECRET_PATTERN } from '@repo/trpc/proxy-headers';
import { z } from 'zod';

import { FAL_MODEL_IDS } from '../animations/providers/fal-models.js';
import { checkDatabaseSettings, databaseFields } from './database-settings.js';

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

const PROXY_SECRET_HINT = `must be a random string of 32 to 256 characters without spaces and commas (e.g. openssl rand -base64 32)`;
const proxySecret = z.string().regex(PROXY_SECRET_PATTERN, { error: PROXY_SECRET_HINT }).optional();

const HTTPS_IN_PRODUCTION = 'must use https:// in production';
/** Prefixes of the secrets committed in the example env file and the test config. */
const PUBLIC_SECRET_PREFIXES = ['dev-only', 'test-only'];

/** The shape of a fal key. Also keeps out a line break, which would end the header it is sent in. */
export const FAL_KEY_PATTERN = /^[\w:.-]{20,300}$/;

/** The shape of a key of OpenAI, for the same reason. */
export const OPENAI_KEY_PATTERN = /^[\w.-]{20,300}$/;

/** The longest `ANIMATION_TIME_LIMIT_SECONDS`. A job in the queue must live longer than this. */
export const MAX_TIME_LIMIT_SECONDS = 3600;
const TIME_LIMIT_HINT = `must be a whole number between 5 and ${MAX_TIME_LIMIT_SECONDS}`;

/** What S3 accepts as the name of a bucket, without the rarer rules. AWS checks those. */
const BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const AWS_REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;

const MAX_DAILY_LOOPS = 1000;
const DAILY_LOOPS_HINT = `must be a whole number between 1 and ${MAX_DAILY_LOOPS}`;

const MAX_ATTEMPTS = 1000;
const ATTEMPTS_HINT = `must be a whole number between 1 and ${MAX_ATTEMPTS}`;

// A new variable also goes into `dev.passThroughEnv` in the root turbo.json, or `pnpm dev` hides it, and
// into SETTINGS.md and .env.example. A test compares them (settings-list.test.ts).
export const envSchema = z
  .object({
    ...databaseFields,
    PORT: z.coerce
      .number({ error: 'must be a whole number between 1 and 65535' })
      .int({ error: 'must be a whole number between 1 and 65535' })
      .min(1, { error: 'must be a whole number between 1 and 65535' })
      .max(65535, { error: 'must be a whole number between 1 and 65535' })
      .default(4000),
    /**
     * The commit that the image was built from (T-13.8), for `GET /api/health`. The Dockerfile sets it
     * from a build argument, nobody else.
     */
    APP_VERSION: z
      .string()
      .regex(/^[\w.-]{1,64}$/, { error: 'must be a commit or a version, without spaces' })
      .default('unknown'),
    /** Signs session cookies and encrypts auth data. Rotating it signs every user out. */
    BETTER_AUTH_SECRET: z
      .string({
        error: (issue) => (issue.input === undefined ? `is required: ${SECRET_HINT}` : SECRET_HINT),
      })
      .min(MIN_SECRET_LENGTH, { error: SECRET_HINT }),
    /**
     * With it the web app proves that a request comes from it, and only then the API believes the client IP
     * (T-13.9). The API requires it in production, when it starts (`auth/client-ip.ts`). Not here, because
     * the worker and the seed read the same schema and must not get it.
     */
    PROXY_SECRET: proxySecret,
    /** The old one, also accepted while the web app changes to a new one. */
    PROXY_SECRET_PREVIOUS: proxySecret,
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
     * Where photos and loops are kept (T-14.1): in a folder, or in a private S3 bucket. There is no
     * setting for an access key, on purpose: the SDK of AWS finds the role of the task by itself.
     */
    STORAGE_TYPE: z.enum(['local', 's3'], { error: 'must be local or s3' }).default('local'),
    /** Only for `s3`, and then required, like the region. */
    AWS_S3_BUCKET: z
      .string()
      .regex(BUCKET_NAME, { error: 'must be the name of a bucket, without s3:// or a path' })
      .optional(),
    AWS_S3_REGION: z
      .string()
      .regex(AWS_REGION, { error: 'must be an AWS region like eu-central-1' })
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
     * decide between ffmpeg on this machine and fal, which costs money. Production takes only `real`.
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
    /**
     * What all loops of one UTC day may cost together, in US dollars (T-B.6). When it is used up, only
     * the styles of fal stop; 0 switches all of Motion off. Checked as text, because `Number('')` is 0:
     * an empty value would switch Motion off without a word.
     */
    ANIMATION_DAILY_BUDGET_USD: z
      .string()
      .regex(/^\d{1,6}(\.\d{1,6})?$/, {
        error: 'must be an amount in US dollars like 1 or 0.60; 0 switches Motion off',
      })
      .default('1')
      .transform(Number),
    /** `false` switches off only the styles that use fal, for the time when fal is down. */
    ANIMATION_FAL_ENABLED: z
      .enum(['true', 'false'], { error: 'must be true or false' })
      .default('true')
      // Not `z.coerce.boolean()`: every text that is not empty is true for it, also `false`.
      .transform((value) => value === 'true'),
    /** How many loops one user may make in one UTC day. */
    ANIMATION_DAILY_LOOPS_PER_USER: z
      .string()
      .regex(/^\d{1,4}$/, { error: DAILY_LOOPS_HINT })
      .default('3')
      .transform(Number)
      .refine((loops) => loops >= 1 && loops <= MAX_DAILY_LOOPS, { error: DAILY_LOOPS_HINT }),
    /**
     * How many loops one user may ask for in 10 minutes, whatever becomes of them (T-B.8). It stops a
     * user whose requests never count for the day, because they fail or are refused.
     */
    ANIMATION_ATTEMPTS_PER_10_MINUTES: z
      .string()
      .regex(/^\d{1,4}$/, { error: ATTEMPTS_HINT })
      .default('10')
      .transform(Number)
      .refine((attempts) => attempts >= 1 && attempts <= MAX_ATTEMPTS, { error: ATTEMPTS_HINT }),
    FAL_KEY: z
      .string()
      .regex(FAL_KEY_PATTERN, { error: 'must be one fal key, without spaces or quotes' })
      .optional(),
    /** For the safety check of the styles that use fal (ADR 0014). The check itself is free. */
    OPENAI_API_KEY: z
      .string()
      .regex(OPENAI_KEY_PATTERN, { error: 'must be one OpenAI key, without spaces or quotes' })
      .optional(),
  })
  .superRefine((env, ctx) => {
    checkDatabaseSettings(env, ctx);
    if (env.STORAGE_TYPE === 's3') {
      for (const key of ['AWS_S3_BUCKET', 'AWS_S3_REGION'] as const) {
        if (env[key] !== undefined) continue;
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'is required when STORAGE_TYPE is s3',
        });
      }
    }
    if (env.ANIMATION_PROVIDER === 'real') {
      // One switch for both, so no setting can send unchecked photos to a paid provider.
      for (const key of ['FAL_KEY', 'OPENAI_API_KEY'] as const) {
        if (env[key] !== undefined) continue;
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'is required when ANIMATION_PROVIDER is real',
        });
      }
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
    // The example and test secrets are public: anyone could forge session cookies or a client IP
    // with them.
    for (const key of ['BETTER_AUTH_SECRET', 'PROXY_SECRET', 'PROXY_SECRET_PREVIOUS'] as const) {
      if (!PUBLIC_SECRET_PREFIXES.some((prefix) => env[key]?.startsWith(prefix))) continue;
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: 'is a public example value: generate a new one for production',
      });
    }
    // It is the default, so a forgotten setting would give every user the same clip (T-B.12).
    if (env.ANIMATION_PROVIDER === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['ANIMATION_PROVIDER'],
        message: 'must be real in production: mock gives every user the same test clip',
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

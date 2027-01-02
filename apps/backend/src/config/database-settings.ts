import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

import { z } from 'zod';

import { databaseUrlSchema } from './database-url.js';

const CERTIFICATE = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

/**
 * The certificates of a PEM file. Checked here, because Node takes its own list of CAs, without a word,
 * when it gets an empty text.
 *
 * @throws Error when the file cannot be read, or holds no certificate or a broken one.
 */
export function readCertificates(file: string): string {
  const pem = readFileSync(file, 'utf8');
  const certificates = pem.match(CERTIFICATE) ?? [];
  if (certificates.length === 0) throw new Error('no certificate in it');
  // One that is cut off has no end, so the pattern does not see it.
  if (pem.split('-----BEGIN').length - 1 !== certificates.length)
    throw new Error('something else in it');
  for (const certificate of certificates) new X509Certificate(certificate);
  return pem;
}

/** What a program needs to connect to the database. */
export const databaseFields = {
  NODE_ENV: z
    .enum(['development', 'test', 'production'], {
      error: 'must be development, test or production',
    })
    .default('development'),
  DATABASE_URL: databaseUrlSchema,
  /**
   * The CA that signed the certificate of the database (T-13.8). With it, every connection uses TLS and
   * checks the certificate and the host name. Without it, there is no TLS: only for a database on this
   * machine, so production requires it.
   */
  DATABASE_CA_FILE: z
    .string()
    .refine(isAbsolute, { error: 'must be an absolute path to a PEM file', abort: true })
    .refine(hasCertificates, {
      error: 'must name a file that can be read and holds only valid certificates (PEM)',
    })
    .optional(),
};

const databaseObject = z.object(databaseFields);

/** The rules between these settings, for every schema that has them. */
export function checkDatabaseSettings(
  env: z.output<typeof databaseObject>,
  ctx: z.RefinementCtx,
): void {
  if (env.DATABASE_CA_FILE === undefined) {
    if (env.NODE_ENV !== 'production') return;
    ctx.addIssue({
      code: 'custom',
      path: ['DATABASE_CA_FILE'],
      message: 'is required in production: the connection to the database must use TLS',
    });
    return;
  }
  // Zod comes here also with an address that `databaseUrlSchema` has refused, and that message is enough.
  // `new URL` would throw an error that holds the address, with the password.
  if (!databaseUrlSchema.safeParse(env.DATABASE_URL).success) return;
  // `pg` prefers the address to the options in the code: `?sslmode=no-verify` would switch the check
  // off, and `?ssl=0` all of TLS.
  const names = [...new URL(env.DATABASE_URL).searchParams.keys()];
  if (names.some((name) => /^ssl/i.test(name))) {
    ctx.addIssue({
      code: 'custom',
      path: ['DATABASE_URL'],
      message:
        'must have no ssl parameters when DATABASE_CA_FILE is set: they would replace its check',
    });
  }
}

/** For a program that needs only the database. The app has these in `envSchema`, with all others. */
export const databaseSettingsSchema = databaseObject.superRefine(checkDatabaseSettings);

function hasCertificates(file: string): boolean {
  try {
    readCertificates(file);
    return true;
  } catch {
    return false;
  }
}

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';

import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { connectionOptions, createPool } from '../database/database.pool.js';
import { RDS_CA_FILE } from '../database/testing/rds-ca-file.js';
import { databaseSettingsSchema } from './database-settings.js';

const DATABASE_URL = 'postgresql://loopsnap:s3cret@db.example:5432/loopsnap';

const issuesOf = (env: Record<string, string>) =>
  databaseSettingsSchema
    .safeParse({ DATABASE_URL, ...env })
    .error?.issues.map(({ path, message }) => `${path.join('.')} ${message}`) ?? [];

let dir: string;
const fileWith = (name: string, text: string) => {
  const file = join(dir, name);
  writeFileSync(file, text);
  return file;
};

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'loopsnap-ca-'));
});
afterAll(() => rmSync(dir, { recursive: true }));

describe('DATABASE_CA_FILE', () => {
  it('is optional outside production', () => {
    expect(issuesOf({})).toEqual([]);
    expect(issuesOf({ NODE_ENV: 'test' })).toEqual([]);
  });

  it('is required in production', () => {
    expect(issuesOf({ NODE_ENV: 'production' })).toEqual([
      'DATABASE_CA_FILE is required in production: the connection to the database must use TLS',
    ]);
    expect(issuesOf({ NODE_ENV: 'production', DATABASE_CA_FILE: RDS_CA_FILE })).toEqual([]);
  });

  it.each(['', 'certs/rds-eu-central-1.pem'])('refuses "%s": not an absolute path', (file) => {
    expect(issuesOf({ DATABASE_CA_FILE: file })).toEqual([
      'DATABASE_CA_FILE must be an absolute path to a PEM file',
    ]);
  });

  it('refuses a file that is missing, empty, broken or something else', () => {
    const good = readFileSync(RDS_CA_FILE, 'utf8');
    const files = [
      join(dir, 'missing.pem'),
      dir,
      fileWith('empty.pem', ''),
      fileWith('text.pem', 'not a certificate'),
      // Cut off in the last certificate, as after a broken download.
      fileWith('cut.pem', good.slice(0, -200)),
      fileWith('broken.pem', good.replace(/MII\w{20}/, 'MIIbroken')),
      fileWith(
        'key.pem',
        `${good}\n-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n`,
      ),
    ];
    for (const file of files) {
      expect(issuesOf({ DATABASE_CA_FILE: file }), file).toEqual([
        'DATABASE_CA_FILE must name a file that can be read and holds only valid certificates (PEM)',
      ]);
    }
  });
});

describe('TLS parameters in DATABASE_URL', () => {
  const PARAMETERS = [
    'sslmode=no-verify',
    'sslmode=disable',
    'sslmode=require',
    'ssl=0',
    'ssl=true',
    'sslrootcert=/tmp/other.pem',
    'sslnegotiation=direct',
    'application_name=x&SSLMODE=disable',
  ];

  it.each(PARAMETERS)('refuses ?%s next to a CA file, without the password', (parameter) => {
    const issues = issuesOf({
      DATABASE_URL: `${DATABASE_URL}?${parameter}`,
      DATABASE_CA_FILE: RDS_CA_FILE,
    });
    expect(issues).toEqual([
      'DATABASE_URL must have no ssl parameters when DATABASE_CA_FILE is set: they would replace its check',
    ]);
  });

  it('allows other parameters', () => {
    const url = `${DATABASE_URL}?application_name=x`;
    expect(issuesOf({ DATABASE_URL: url, DATABASE_CA_FILE: RDS_CA_FILE })).toEqual([]);
  });

  // Why they are refused. If this fails after an update of `pg`, the rule may be out of date.
  it('would replace the options in the code', () => {
    const sslOf = (url: string) =>
      (
        new Client(
          connectionOptions({ DATABASE_URL: url, DATABASE_CA_FILE: RDS_CA_FILE }),
        ) as unknown as { ssl: unknown }
      ).ssl;
    expect(sslOf(DATABASE_URL)).toMatchObject({ rejectUnauthorized: true });
    expect(sslOf(`${DATABASE_URL}?sslmode=no-verify`)).toEqual({ rejectUnauthorized: false });
    expect(sslOf(`${DATABASE_URL}?ssl=0`)).toBe(false);
  });
});

describe('special characters in the password of DATABASE_URL', () => {
  const HINT =
    'DATABASE_URL must be a PostgreSQL connection string like postgresql://user:password@host:5432/db, with special characters in the password percent-encoded';
  const withPassword = (password: string) => `postgresql://loopsnap:${password}@127.0.0.1:1/app`;

  it.each([
    // Does not parse: what stands before the character is no port.
    'pa/ss',
    'pa?ss',
    'pa#ss',
    // Parses, with something else as the host, the port or the name of the database.
    '12/ss',
    '12?ss',
    '12#ss',
    '?sslmode=ss',
    'pa@ss/x',
    'pa@ss?x',
    'pa@ss#x',
  ])('refuses "%s" once, with the hint', (password) => {
    const env = { DATABASE_URL: withPassword(password), DATABASE_CA_FILE: RDS_CA_FILE };
    expect(issuesOf(env)).toEqual([HINT]);
  });

  it('takes the same characters percent-encoded', () => {
    const password = 'p/a?s#s@w:o%r d';
    const env = {
      DATABASE_URL: withPassword(encodeURIComponent(password)),
      DATABASE_CA_FILE: RDS_CA_FILE,
    };
    expect(issuesOf(env)).toEqual([]);
    expect(new Client(connectionOptions(env)).password).toBe(password);
  });

  // `pg` forgives these, so the start does too.
  it.each(['pa@ssSECRET', 'pa:ssSECRET', 'pa%ssSECRET', 'pa ssSECRET', 'pa[ssSECRET'])(
    'a failed connection with "%s" does not show it',
    async (password) => {
      const env = { DATABASE_URL: withPassword(password), DATABASE_CA_FILE: RDS_CA_FILE };
      expect(issuesOf(env)).toEqual([]);
      const pool = createPool(env, { error: vi.fn() });
      const error: unknown = await pool.query('select 1').catch((reason: unknown) => reason);
      await pool.end();

      const output = inspect(error, { depth: null, showHidden: true });
      expect(output).toContain('ECONNREFUSED');
      expect(output).not.toMatch(/ssSECRET/i);
    },
  );
});

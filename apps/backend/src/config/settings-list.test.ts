import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { RDS_CA_FILE } from '../database/testing/rds-ca-file.js';
import { databaseFields } from './database-settings.js';
import { envSchema } from './env.js';

const ROOT = resolve(import.meta.dirname, '../../../..');
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8');

interface Row {
  name: string;
  programs: string[];
  kind: string;
  inProduction: string;
}

const rows: Row[] = [
  ...read('apps/backend/SETTINGS.md').matchAll(/^\| `([A-Z]\w+)` \|(.*)$/gm),
].map(([, name = '', rest = '']) => {
  const [programs = '', kind = '', inProduction = ''] = rest.split('|').map((cell) => cell.trim());
  return { name, programs: programs.split(', '), kind, inProduction };
});
const namesOf = (...programs: string[]) =>
  rows
    .filter((row) => row.programs.some((name) => programs.includes(name)))
    .map(({ name }) => name);

const inSchema = Object.keys(envSchema.in.shape);

/** Settings with which production starts. Made-up keys: nothing is sent. */
const PRODUCTION: Record<string, string> = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://loopsnap:secret@db.example/loopsnap',
  DATABASE_CA_FILE: RDS_CA_FILE,
  BETTER_AUTH_SECRET: 'a-real-random-production-secret-0123456789',
  BETTER_AUTH_URL: 'https://api.loopsnap.example',
  UI_URL: 'https://loopsnap.example',
  STORAGE_TYPE: 's3',
  AWS_S3_BUCKET: 'loopsnap-media',
  AWS_S3_REGION: 'eu-central-1',
  ANIMATION_PROVIDER: 'real',
  FAL_KEY: 'test-key-id:0123456789abcdef',
  OPENAI_API_KEY: 'sk-test-0123456789_abcdef',
};
const starts = (env: Record<string, string>) => envSchema.safeParse(env).success;
const without = (env: Record<string, string>, name: string) =>
  Object.fromEntries(Object.entries(env).filter(([key]) => key !== name));

describe('SETTINGS.md', () => {
  it('names each setting once', () => {
    const names = rows.map(({ name }) => name);
    expect(names).toEqual([...new Set(names)]);
  });

  it('has every setting of the API and the worker, and no other', () => {
    expect(namesOf('API', 'worker').sort()).toEqual([...inSchema].sort());
  });

  it('has every setting of the migrations, and no other', () => {
    expect(namesOf('migrations').sort()).toEqual(Object.keys(databaseFields).sort());
  });

  it('agrees with .env.example', () => {
    const inExample = [...read('.env.example').matchAll(/^(?:# )?([A-Z][A-Z0-9_]+)=/gm)].map(
      ([, name]) => name,
    );
    // The image sets these two. In development nobody does.
    const expected = rows.map(({ name }) => name);
    expect([...inExample, 'NODE_ENV', 'APP_VERSION'].sort()).toEqual(expected.sort());
  });

  it('agrees with the settings that `pnpm dev` lets through', () => {
    const list = /"passThroughEnv": \[([^\]]*)\]/.exec(read('turbo.json'))?.[1] ?? '';
    const names = [...list.matchAll(/"(\w+)"/g)].map(([, name]) => name);
    // Left out on purpose, as turbo.json says.
    expect([...names, 'NODE_ENV'].sort()).toEqual(namesOf('API', 'worker', 'web').sort());
  });

  it('calls everything a secret that can hold one', () => {
    const secrets = rows.filter(({ kind }) => kind === 'secret').map(({ name }) => name);
    expect(secrets).toEqual([
      'DATABASE_URL',
      'BETTER_AUTH_SECRET',
      'PROXY_SECRET',
      'PROXY_SECRET_PREVIOUS',
      'FAL_KEY',
      'OPENAI_API_KEY',
    ]);
    expect(rows.filter(({ kind }) => kind !== 'secret' && kind !== 'plain')).toEqual([]);
    // The other direction, for a new one that somebody lists as plain.
    const suspicious = rows.filter(({ name }) =>
      /SECRET|KEY|TOKEN|PASSWORD|DATABASE_URL/.test(name),
    );
    const plain = suspicious.filter(({ kind }) => kind !== 'secret').map(({ name }) => name);
    // Public, and only for the database on this machine.
    expect(plain).toEqual(['POSTGRES_PASSWORD']);
  });

  it('says what production requires', () => {
    expect(starts(PRODUCTION)).toBe(true);
    // The schema cannot say `API only`, because the worker reads the same one. production-start.test.ts
    // starts both programs without it.
    const apiOnly = rows.filter((row) => row.inProduction === 'required, API only');
    expect(apiOnly.map(({ name }) => name)).toEqual(['PROXY_SECRET']);
    const others = rows.filter((row) => inSchema.includes(row.name) && !apiOnly.includes(row));
    for (const { name, inProduction } of others) {
      const withS3 = starts(without(PRODUCTION, name));
      const withFolder = starts(without({ ...PRODUCTION, STORAGE_TYPE: 'local' }, name));
      const found = withS3 ? 'optional' : withFolder ? 'with s3' : 'required';
      expect(`${name}: ${inProduction}`).toBe(`${name}: ${found}`);
    }
  });
});

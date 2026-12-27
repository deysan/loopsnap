import { execFileSync } from 'node:child_process';

import { loadStack } from '../../../scripts/e2e-stack.mjs';

// The database of the stack under test, for the scenarios in which a developer looks into it. It
// always runs in Docker Compose, locally and in CI, so `psql` inside the container is enough: no
// client, address or password is needed here.

const CONTAINER = `${loadStack().project ?? 'loopsnap'}-db-1`;

const docker = (args: string[], input?: string): string =>
  execFileSync('docker', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] }).trim();

/**
 * Runs one SQL statement and returns the first column of its rows. `values` are used in the text as
 * `:'name'`, so that psql quotes them.
 */
export function query(statement: string, values: Record<string, string> = {}): string[] {
  const variables = Object.entries(values).flatMap(([name, value]) => ['-v', `${name}=${value}`]);
  const psql = 'exec psql -X -qtA -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"';
  const output = docker(
    ['exec', '-i', CONTAINER, 'sh', '-c', psql, 'psql', ...variables],
    statement,
  );
  return output === '' ? [] : output.split('\n');
}

export const namesOf = (email: string): string[] =>
  query(`select name from "user" where email = :'email'`, { email });

export const passwordsOf = (email: string): string[] =>
  query(
    `select a.password from account a join "user" u on u.id = a.user_id where u.email = :'email'`,
    { email },
  );

/** The tokens of the user's sessions. */
export const sessionsOf = (email: string): string[] =>
  query(
    `select s.token from session s join "user" u on u.id = s.user_id where u.email = :'email'`,
    {
      email,
    },
  );

export function deleteSessionsOf(email: string): void {
  query(`delete from session where user_id in (select id from "user" where email = :'email')`, {
    email,
  });
}

/** Where this database listens, and the address a backend needs for it. */
export function databaseAddress(): { port: number; url: (port: number) => string } {
  const [, port] = /:(\d+)$/m.exec(docker(['port', CONTAINER, '5432/tcp'])) ?? [];
  const setting = (name: string) =>
    encodeURIComponent(docker(['exec', CONTAINER, 'printenv', name]));
  const login = `${setting('POSTGRES_USER')}:${setting('POSTGRES_PASSWORD')}`;
  const name = setting('POSTGRES_DB');
  return {
    port: Number(port),
    url: (at) => `postgresql://${login}@localhost:${at}/${name}`,
  };
}

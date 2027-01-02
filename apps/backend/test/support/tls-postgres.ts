import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

import { POSTGRES_IMAGE } from '../setup/postgres.js';

/** Found in no other text, so that a test can look for it in a log. */
export const PASSWORD = 'tls-test-password';

/** Runs in the container as its user `postgres`, before the real server starts. */
const ONLY_TLS = `#!/bin/sh
set -e
cp /tls/server.crt /tls/server.key "$PGDATA/"
chmod 600 "$PGDATA/server.key"
echo "ssl = on" >> "$PGDATA/postgresql.conf"
cat > "$PGDATA/pg_hba.conf" <<END
local     all all     trust
hostssl   all all all scram-sha-256
hostnossl all all all reject
END
`;

/**
 * A PostgreSQL that refuses connections without TLS, as RDS does. Its certificate is only for the name
 * `localhost`. The keys are made for each run with the `openssl` of this machine, so none is in Git.
 */
export class TlsPostgres {
  private constructor(
    private readonly container: StartedPostgreSqlContainer,
    private readonly dir: string,
    /** Signed the certificate of the server. */
    readonly caFile: string,
    /** Has the same name, and signed nothing. */
    readonly otherCaFile: string,
  ) {}

  static async start(): Promise<TlsPostgres> {
    const dir = mkdtempSync(join(tmpdir(), 'loopsnap-tls-'));
    try {
      const [ca, other] = [createCa(dir, 'ca'), createCa(dir, 'other')];
      const server = createServerCertificate(dir);
      const container = await new PostgreSqlContainer(POSTGRES_IMAGE)
        .withPassword(PASSWORD)
        .withCopyFilesToContainer([
          { source: server.certificate, target: '/tls/server.crt', mode: 0o644 },
          { source: server.key, target: '/tls/server.key', mode: 0o644 },
        ])
        .withCopyContentToContainer([
          { content: ONLY_TLS, target: '/docker-entrypoint-initdb.d/tls.sh', mode: 0o755 },
        ])
        .start();
      return new TlsPostgres(container, dir, ca, other);
    } catch (error) {
      rmSync(dir, { recursive: true });
      throw error;
    }
  }

  /** `127.0.0.1` leads to the same server, but is not in its certificate. */
  url(host: 'localhost' | '127.0.0.1' = 'localhost'): string {
    const url = new URL(this.container.getConnectionUri());
    url.hostname = host;
    return url.href;
  }

  async stop(): Promise<void> {
    await this.container.stop();
    rmSync(this.dir, { recursive: true });
  }
}

function openssl(dir: string, ...args: string[]): void {
  try {
    execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new Error(
      'The tests of TLS need the program `openssl` in PATH. On Windows, Git brings one: C:\\Program Files\\Git\\usr\\bin.',
      { cause: error },
    );
  }
}

const NEW_KEY = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];

function createCa(dir: string, name: string): string {
  openssl(
    dir,
    ...['req', '-x509', ...NEW_KEY, '-keyout', `${name}.key`, '-out', `${name}.crt`],
    ...['-days', '2', '-subj', '/CN=Loopsnap test CA'],
  );
  return join(dir, `${name}.crt`);
}

function createServerCertificate(dir: string): { certificate: string; key: string } {
  writeFileSync(join(dir, 'server.ext'), 'subjectAltName = DNS:localhost\n');
  openssl(
    dir,
    ...['req', '-new', ...NEW_KEY, '-keyout', 'server.key', '-out', 'server.csr'],
    ...['-subj', '/CN=localhost'],
  );
  openssl(
    dir,
    ...['x509', '-req', '-in', 'server.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key'],
    ...['-set_serial', '1', '-days', '2', '-extfile', 'server.ext', '-out', 'server.crt'],
  );
  return { certificate: join(dir, 'server.crt'), key: join(dir, 'server.key') };
}

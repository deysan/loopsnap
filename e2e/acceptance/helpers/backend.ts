import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { ROOT } from '../../../scripts/e2e-stack.mjs';
import { WEB_URL } from '../../support/urls.ts';
import { databaseAddress } from './database.ts';

// A backend of its own, for the scenarios in which a developer starts, stops or misconfigures it.
// The one that the run started must stay up for the other tests.

const listen = (server: Server): Promise<number> =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, () => resolve((server.address() as AddressInfo).port));
  });

async function freePort(): Promise<number> {
  const server = createServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

export type Settings = Record<string, string>;

/** Whatever happens, a test never waits longer than this for a start or a stop. */
const LIMIT_MS = 20_000;

/**
 * A copy of the built backend in a folder of its own. There it finds no settings file, so it has
 * exactly the settings that a test gives it, whatever the developer's checkout holds. Its libraries
 * are links to the real ones.
 */
export class OwnBackend {
  readonly url: string;
  readonly port: number;
  /** Everything the backend printed since its last start. */
  output = '';

  readonly #root: string;
  readonly #entry: string;
  #process: ChildProcess | undefined;
  /** Settles when the process has ended and all its output is read. */
  #closed: Promise<unknown> = Promise.resolve();
  /** For a worker that ends before the test could clean up. */
  readonly #kill = () => this.#process?.kill('SIGKILL');

  private constructor(root: string, port: number, entry: string) {
    this.#root = root;
    this.#entry = entry;
    this.port = port;
    this.url = `http://localhost:${port}`;
    process.once('exit', this.#kill);
  }

  /** `worker` is the process that makes the loops of Motion. It listens on no port. */
  static async create(entry: 'main' | 'worker' = 'main'): Promise<OwnBackend> {
    const built = join(ROOT, 'apps/backend');
    if (!existsSync(join(built, 'dist/main.js'))) throw new Error('the backend is not built');
    const port = await freePort();
    const root = mkdtempSync(join(tmpdir(), 'loopsnap-backend-'));
    const copy = join(root, 'apps/backend');
    mkdirSync(copy, { recursive: true });
    cpSync(join(built, 'dist'), join(copy, 'dist'), { recursive: true });
    cpSync(join(built, 'package.json'), join(copy, 'package.json'));
    symlinkSync(join(built, 'node_modules'), join(copy, 'node_modules'), 'junction');
    return new OwnBackend(root, port, `dist/${entry}.js`);
  }

  /** Settings with which it works, on the database of this run. */
  settings(changes: Settings = {}): Settings {
    const database = databaseAddress();
    return {
      DATABASE_URL: database.url(database.port),
      BETTER_AUTH_SECRET: 'acceptance-secret-0123456789-abcdefghij',
      UI_URL: WEB_URL,
      // Every backend deletes expired stories once an hour, with their photos. This one must look for
      // them in the real folder (the default one; a developer may have set another).
      UPLOAD_DIR: join(ROOT, 'uploads'),
      ...changes,
    };
  }

  /** Starts it with exactly these settings: nothing else comes from the shell. */
  start(settings: Settings): void {
    if (this.isRunning) throw new Error('the backend is running already');
    this.output = '';
    this.#process = spawn(process.execPath, [this.#entry], {
      cwd: join(this.#root, 'apps/backend'),
      env: { NO_COLOR: '1', PORT: String(this.port), ...settings },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const child = this.#process;
    this.#closed = new Promise((resolve) => child.once('close', resolve));
    const keep = (chunk: Buffer) => {
      this.output += chunk.toString();
    };
    this.#process.stdout?.on('data', keep);
    this.#process.stderr?.on('data', keep);
  }

  get isRunning(): boolean {
    const child = this.#process;
    return child !== undefined && child.exitCode === null && child.signalCode === null;
  }

  /** Waits until it accepts connections. */
  async ready(): Promise<void> {
    const end = Date.now() + LIMIT_MS;
    while (!(await answers(this.port))) {
      if (!this.isRunning || Date.now() > end) {
        throw new Error(`the backend did not start:\n${this.output}`);
      }
      await delay(100);
    }
  }

  /** Waits until it has ended by itself. Returns its exit code. */
  async ended(): Promise<number | null> {
    const child = this.#process;
    if (!child) throw new Error('the backend was not started');
    const end = Date.now() + LIMIT_MS;
    while (this.isRunning) {
      if (Date.now() > end) throw new Error(`the backend still runs:\n${this.output}`);
      await delay(50);
    }
    await this.#closed;
    return child.exitCode;
  }

  async stop(): Promise<void> {
    const child = this.#process;
    if (!child || !this.isRunning) return;
    child.kill('SIGKILL');
    await this.#closed;
  }

  async remove(): Promise<void> {
    await this.stop();
    process.off('exit', this.#kill);
    rmSync(this.#root, { recursive: true, force: true });
  }
}

/** Whether something accepts connections on this port. */
export const answers = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host: 'localhost', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });

/**
 * A door in front of the database. Closed, it is what a backend sees when the database is stopped:
 * open connections break and new ones are refused. The database itself stays up for the other tests.
 */
export class DatabaseDoor {
  #server: Server | undefined;
  #port = 0;
  readonly #sockets = new Set<Socket>();
  readonly #database = databaseAddress();

  /** The address of the database through the door. */
  get url(): string {
    return this.#database.url(this.#port);
  }

  async open(): Promise<void> {
    const server = createServer((client) => {
      const target = connect({ host: 'localhost', port: this.#database.port });
      for (const [socket, other] of [
        [client, target],
        [target, client],
      ] as const) {
        this.#sockets.add(socket);
        socket.on('error', () => other.destroy());
        socket.on('close', () => {
          this.#sockets.delete(socket);
          other.destroy();
        });
        socket.pipe(other);
      }
    });
    if (this.#port === 0) this.#port = await listen(server);
    else {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(this.#port, resolve);
      });
    }
    this.#server = server;
  }

  async close(): Promise<void> {
    const server = this.#server;
    this.#server = undefined;
    if (!server) return;
    const closed = new Promise((resolve) => server.close(resolve));
    for (const socket of this.#sockets) socket.destroy();
    await closed;
  }
}

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer, request as forward, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { ROOT } from '../../../scripts/e2e-stack.mjs';
import { WEB_URL } from '../../support/urls.ts';
import { answers, OwnBackend, type Settings } from './backend.ts';
import { databaseAddress, query } from './database.ts';
import { uniqueTag } from './posts.ts';

// A second copy of the whole app, for the scenarios about the global budget and the switch for the
// fal styles: the other tests share the first one, and its budget must not run out.

/** The settings that the scenarios change. The first is named in the roadmap, the second only here. */
export const BUDGET = 'ANIMATION_DAILY_BUDGET_USD';
export const FAL_SWITCH = 'ANIMATION_FAL_ENABLED';

/**
 * Enough for two loops with a fal style, and not for three. The fake sets $0.27 aside for each and
 * then bills $0.25: two at the same moment need $0.54, a third one after two bills $0.77.
 */
export const BUDGET_FOR_TWO = '0.60';
const BUDGET_THAT_LASTS = '100';

const LIMIT_MS = 30_000;

async function waitFor(what: string, isTrue: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + LIMIT_MS;
  while (!(await isTrue())) {
    if (Date.now() > end) throw new Error(`${what} did not start in time`);
    await delay(100);
  }
}

/** Where the worker finds ffmpeg. On Windows the name is `Path`. */
const searchPath = (): Settings =>
  Object.fromEntries(
    Object.entries(process.env).flatMap(([name, value]) =>
      name.toUpperCase() === 'PATH' && value !== undefined ? [[name, value]] : [],
    ),
  );

const listen = (server: Server): Promise<number> =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, () => resolve((server.address() as AddressInfo).port));
  });

/**
 * The built backend, worker and web app on free ports, with a migrated database of their own.
 *
 * The address of the backend is fixed when the web app is built, so a small server stands in front
 * of both: it sends `/api/*` to the second backend and everything else to the second web app.
 */
export class SecondApp {
  readonly #database = `loopsnap_second_${uniqueTag()}`;
  readonly #backend: OwnBackend;
  readonly #worker: OwnBackend;
  #web: ChildProcess | undefined;
  #webPort = 0;
  #front: Server | undefined;
  #url = '';
  readonly #kill = () => this.#web?.kill('SIGKILL');

  private constructor(backend: OwnBackend, worker: OwnBackend) {
    this.#backend = backend;
    this.#worker = worker;
    process.once('exit', this.#kill);
  }

  /** Runs `use` with a second app that has these settings, and removes the app afterwards. */
  static async with(settings: Settings, use: (app: SecondApp) => Promise<void>): Promise<void> {
    const app = new SecondApp(await OwnBackend.create(), await OwnBackend.create('worker'));
    try {
      app.#createDatabase();
      await app.#startServers(settings);
      await app.#startWeb();
      await use(app);
    } finally {
      await app.#remove();
    }
  }

  /** Where a browser finds it. */
  get url(): string {
    return this.#url;
  }

  /** What a person does who changes a setting: starts the backend and the worker again with it. */
  async restart(settings: Settings): Promise<void> {
    await this.#backend.stop();
    await this.#worker.stop();
    await this.#startServers(settings);
  }

  #databaseUrl(): string {
    const { port, url } = databaseAddress();
    const address = new URL(url(port));
    address.pathname = `/${this.#database}`;
    return address.href;
  }

  #createDatabase(): void {
    query(`create database ${this.#database}`);
    const { status, stdout, stderr } = spawnSync('pnpm', ['--filter', 'backend', 'db:migrate'], {
      cwd: ROOT,
      env: { ...process.env, DATABASE_URL: this.#databaseUrl() },
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });
    if (status !== 0) throw new Error(`the migrations failed:\n${stdout}${stderr}`);
  }

  async #startServers(settings: Settings): Promise<void> {
    const all = this.#backend.settings({
      DATABASE_URL: this.#databaseUrl(),
      ANIMATION_PROVIDER: 'mock',
      [BUDGET]: BUDGET_THAT_LASTS,
      ...searchPath(),
      ...settings,
    });
    this.#backend.start(all);
    this.#worker.start(all);
    await this.#backend.ready();
    await waitFor('the worker', () => {
      if (!this.#worker.isRunning) throw new Error(`the worker ended:\n${this.#worker.output}`);
      return this.#worker.output.includes('Worker ready');
    });
  }

  async #startWeb(): Promise<void> {
    const web = join(ROOT, 'apps/web');
    if (!existsSync(join(web, '.next/BUILD_ID'))) throw new Error('the web app is not built');

    const front = createServer((incoming, outgoing) => {
      const isApi = /^\/api(\/|$)/.test(incoming.url ?? '');
      const { origin, ...headers } = incoming.headers;
      const target = forward(
        {
          host: 'localhost',
          port: isApi ? this.#backend.port : this.#webPort,
          path: incoming.url,
          method: incoming.method,
          // The backend trusts one origin, the one that the helpers of all epics send.
          headers: origin ? { ...headers, origin: WEB_URL } : headers,
        },
        (answer) => {
          outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(outgoing);
        },
      );
      target.once('error', () => {
        if (!outgoing.headersSent) outgoing.writeHead(502);
        outgoing.end();
      });
      outgoing.once('close', () => target.destroy());
      incoming.pipe(target);
    });
    this.#front = front;
    this.#url = `http://localhost:${await listen(front)}`;

    // A free port: it is taken for a moment and given back.
    const probe = createServer();
    this.#webPort = await listen(probe);
    await new Promise((resolve) => probe.close(resolve));
    const next = join(web, 'node_modules/next/dist/bin/next');
    this.#web = spawn(process.execPath, [next, 'start', '--port', String(this.#webPort)], {
      cwd: web,
      // The pages ask the backend for the session while they render.
      env: { ...process.env, NODE_ENV: 'production', API_URL: this.#backend.url },
      stdio: 'ignore',
    });
    await waitFor('the web app', () => answers(this.#webPort));
  }

  async #remove(): Promise<void> {
    process.off('exit', this.#kill);
    this.#front?.closeAllConnections();
    this.#front?.close();
    this.#kill();
    await this.#backend.remove();
    await this.#worker.remove();
    query(`drop database if exists ${this.#database} with (force)`);
  }
}

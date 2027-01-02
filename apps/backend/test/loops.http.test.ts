import { rm } from 'node:fs/promises';
import { inspect } from 'node:util';

import { type INestApplication, Logger } from '@nestjs/common';
import { type Animation, type AnimationFiles, animationSchema } from '@repo/trpc/schemas';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  onTestFinished,
  vi,
} from 'vitest';

import { AnimationsCleanup } from '../src/animations/animations.cleanup.js';
import { MockAnimationProvider } from '../src/animations/providers/mock-animation.provider.js';
import { MockSafetyCheck } from '../src/animations/safety/mock-safety-check.js';
import { LoopRunner } from '../src/animations/worker/loop-runner.js';
import { LoopStore } from '../src/animations/worker/loop-store.js';
import { animation, session, upload } from '../src/database/schema.js';
import { createApp } from './support/app.js';
import { PASSWORD, sessionCookie, signUp, TRUSTED_ORIGIN } from './support/auth.js';
import { LoopWorld, PHOTO } from './support/loops.js';
import { localFiles, S3Server, type TestFiles } from './support/storages.js';

// A loop from the request of its user to the end of its files: the whole app over HTTP, and the runner of
// the worker, without its queue. A database of its own, because the cleanup covers the loops of all users.

/**
 * The app serves the local files from this folder. One of its own, because `LoopWorld` may delete every
 * file in it. Hoisted: the settings are read when `AppModule` is loaded.
 */
const uploadDir = await vi.hoisted(async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  process.env.UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'loopsnap-loops-http-'));
  return process.env.UPLOAD_DIR;
});

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

interface Maker {
  id: string;
  email: string;
  cookie: string;
  image: string;
}

let world: LoopWorld;
let app: INestApplication<App>;

async function start(files: TestFiles): Promise<void> {
  world = await LoopWorld.create(files);
  app = await createApp(world.url, [], files.storage);
}

async function stop(): Promise<void> {
  await app.close();
  await world.close();
}

afterAll(() => rm(uploadDir, { recursive: true, force: true }));

async function createMaker(): Promise<Maker> {
  const { response, cookie, email } = await signUp(app);
  const { id } = (response.body as { user: { id: string } }).user;
  const image = `${id.toLowerCase()}.webp`;
  await world.storage.save(image, await world.storage.read(PHOTO), 'image/webp');
  await world.db.insert(upload).values({ key: image, userId: id });
  return { id, email, cookie, image };
}

const change = (procedure: string, body: object, { cookie }: Pick<Maker, 'cookie'>) =>
  request(app.getHttpServer())
    .post(`/api/trpc/${procedure}`)
    .set('Origin', TRUSTED_ORIGIN)
    .set('Cookie', cookie)
    .send(body);

const loopIn = (response: request.Response): Animation => {
  expect(response.status, response.text).toBe(200);
  return animationSchema.parse((response.body as { result: { data: unknown } }).result.data);
};

const getLoop = async (maker: Maker, id: string) =>
  loopIn(
    await request(app.getHttpServer())
      .get('/api/trpc/animations.get')
      .query({ input: JSON.stringify({ id }) })
      .set('Cookie', maker.cookie),
  );

const askForLoop = (maker: Maker) =>
  change('animations.create', { image: maker.image, preset: 'slow_zoom' }, maker);

/** Asks for a loop and makes it, as the worker does. */
async function makeLoop(maker: Maker): Promise<{ id: string; files: AnimationFiles }> {
  const { id } = loopIn(await askForLoop(maker));
  const runner = new LoopRunner({
    store: new LoopStore(world.db),
    files: world.createFiles(),
    storage: world.storage,
    providers: { get: () => new MockAnimationProvider() },
    safetyCheck: new MockSafetyCheck(),
    timeLimitMs: MINUTE,
    sleep: () => new Promise((resolve) => setImmediate(resolve)),
  });
  await runner.run(id, new AbortController().signal);
  const { files } = await getLoop(maker, id);
  if (!files) throw new Error('the loop has no files');
  return { id, files };
}

describe.each(['the local folder', 'S3'])('the addresses of the files in %s', (name) => {
  let server: S3Server | undefined;

  beforeAll(async () => {
    if (name === 'S3') server = await S3Server.start();
    await start(server ? await server.createBucket() : localFiles(uploadDir));
  });

  afterAll(async () => {
    await stop();
    await server?.stop();
  });

  /** As if the loop had been ready that long ago. */
  const setAge = async (id: string, ms: number) => {
    const at = new Date(Date.now() - ms);
    await world.db
      .update(animation)
      .set({ createdAt: at, startedAt: at, finishedAt: at })
      .where(eq(animation.id, id));
  };
  const cleanUp = () => app.get(AnimationsCleanup).deleteFiles();

  async function expectFiles(files: AnimationFiles, status: 200 | 404): Promise<void> {
    for (const address of [files.video, files.gif, files.poster]) {
      const response = await request(app.getHttpServer()).get(address);
      expect(response.status, address).toBe(status);
      if (status === 200) continue;
      expect(response.type).toBe('application/json');
      expect(response.body).toMatchObject({ statusCode: 404 });
    }
  }

  it('answer 404 once a loop has waited for 24 hours, and not before', async () => {
    const ada = await createMaker();
    const { id, files } = await makeLoop(ada);

    await setAge(id, 24 * HOUR - MINUTE);
    await cleanUp();
    await expectFiles(files, 200);

    await setAge(id, 24 * HOUR);
    await cleanUp();
    await expectFiles(files, 404);
    expect(await getLoop(ada, id)).toMatchObject({ files: null, closedReason: 'expired' });
  });

  it('answer 404 after the loop was discarded', async () => {
    const ada = await createMaker();
    const { id, files } = await makeLoop(ada);
    await expectFiles(files, 200);

    loopIn(await change('animations.discard', { id }, ada));
    await cleanUp();

    await expectFiles(files, 404);
  });

  it('still load for a loop that was shared', async () => {
    const ada = await createMaker();
    const { id, files } = await makeLoop(ada);
    await change('posts.create', { animationId: id, caption: 'Hi' }, ada).expect(200);

    await setAge(id, 25 * HOUR);
    await cleanUp();

    await expectFiles(files, 200);
  });
});

describe('the log', () => {
  const LEVELS = ['log', 'warn', 'error', 'debug', 'verbose', 'fatal'] as const;
  let spies: MockInstance[];

  beforeAll(() => start(localFiles(uploadDir)));
  afterAll(stop);

  beforeEach(() => {
    spies = [
      ...LEVELS.flatMap((level) => [
        vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
        vi.spyOn(Logger, level).mockImplementation(() => undefined),
      ]),
      ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
        vi.spyOn(console, level).mockImplementation(() => undefined),
      ),
      vi.spyOn(process.stdout, 'write').mockReturnValue(true),
      vi.spyOn(process.stderr, 'write').mockReturnValue(true),
    ];
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
  });

  const logged = () =>
    inspect(
      spies.map((spy) => spy.mock.calls),
      { depth: 10, maxArrayLength: null, maxStringLength: null },
    );

  it('has the loop and the error of a user, but never the cookie of the session', async () => {
    const ada = await createMaker();
    const signIn = (password: string) =>
      request(app.getHttpServer())
        .post('/api/auth/sign-in/email')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', ada.cookie)
        .send({ email: ada.email, password });
    const second = { ...ada, cookie: sessionCookie(await signIn(PASSWORD).expect(200)) ?? '' };

    const { id } = await makeLoop(second);
    // Refused: this one still waits for its user. Also a wrong password.
    expect((await askForLoop(second)).status).toBe(409);
    await signIn('not-the-password').expect(401);
    loopIn(await change('animations.discard', { id }, ada));
    // Every later loop of the user fails in the database.
    await world.db.execute(
      sql.raw(
        `alter table animation add constraint no_more check (user_id <> '${ada.id}') not valid`,
      ),
    );
    expect((await askForLoop(second)).status).toBe(500);

    const text = logged();
    expect(text).toContain(id);
    expect(text).toContain('Failed query: 23514 (no_more)');
    const sessions = await world.db.select().from(session).where(eq(session.userId, ada.id));
    expect(sessions).toHaveLength(2);
    for (const { cookie } of [ada, second]) {
      const sent = cookie.slice(cookie.indexOf('=') + 1);
      const token = decodeURIComponent(sent).split('.')[0] ?? '';
      // It is what the database knows the session by.
      expect(sessions.map((row) => row.token)).toContain(token);
      for (const secret of [sent, decodeURIComponent(sent), token]) {
        expect(text).not.toContain(secret);
      }
    }
  });
});

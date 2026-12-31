import { randomUUID } from 'node:crypto';

import { type INestApplication, Logger } from '@nestjs/common';
import {
  type Animation,
  animationPageSchema,
  animationSchema,
  MOTION_CONSENT,
  motionLimitsSchema,
  withdrawConsentOutput,
  postSchema,
} from '@repo/trpc/schemas';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CANNOT_DISCARD,
  NO_CONSENT,
  ONE_AT_A_TIME,
  UNKNOWN_LOOP,
} from '../src/animations/animations.service.js';
import { ALREADY_SHARED, NOT_READY } from '../src/animations/share-loop.js';
import { OLD_CONSENT } from '../src/animations/motion-consent.js';
import { DATABASE, type Database } from '../src/database/database.tokens.js';
import { animation, motionConsent, upload } from '../src/database/schema.js';
import { UNKNOWN_IMAGE } from '../src/uploads/upload-ownership.js';
import { createApp } from './support/app.js';
import { signUp, TRUSTED_ORIGIN } from './support/auth.js';

// `animations.*` through the whole app: session, validation, service, database, error format. No worker
// runs here, so every loop stays in the queue.

interface Maker {
  id: string;
  cookie: string;
  image: string;
}

const SECRET = 'my secret garden';
const { version } = MOTION_CONSENT;

let app: INestApplication<App>;
let db: Database;
let ada: Maker;
let grace: Maker;

async function createMaker(name: string): Promise<Maker> {
  const { response, cookie } = await signUp(app, { name });
  const { id } = (response.body as { user: { id: string } }).user;
  const image = `${randomUUID()}.webp`;
  await db.insert(upload).values({ key: image, userId: id });
  return { id, cookie, image };
}

beforeAll(async () => {
  app = await createApp();
  db = app.get<Database>(DATABASE);
});

beforeEach(async () => {
  [ada, grace] = [await createMaker('Ada'), await createMaker('Grace')];
});

afterEach(async () => {
  await db.execute(
    sql`delete from pgboss.job where id in (select id from animation where user_id in (${ada.id}, ${grace.id}))`,
  );
});

afterAll(() => app.close());

function change(procedure: string, body: object, as?: Maker) {
  const call = request(app.getHttpServer())
    .post(`/api/trpc/animations.${procedure}`)
    .set('Origin', TRUSTED_ORIGIN);
  return (as ? call.set('Cookie', as.cookie) : call).send(body);
}

function read(procedure: string, input?: object, as?: Maker) {
  const call = request(app.getHttpServer())
    .get(`/api/trpc/animations.${procedure}`)
    .query(input ? { input: JSON.stringify(input) } : {});
  return as ? call.set('Cookie', as.cookie) : call;
}

const dataOf = (response: request.Response) => {
  expect(response.status, response.text).toBe(200);
  return (response.body as { result: { data: unknown } }).result.data;
};
const loopIn = (response: request.Response): Animation => animationSchema.parse(dataOf(response));
const listOf = async (as: Maker) =>
  animationPageSchema.parse(dataOf(await read('list', undefined, as))).items;

function expectError(response: request.Response, status: number, message?: string): void {
  expect(response.status, response.text).toBe(status);
  expect(response.type).toBe('application/json');
  if (message !== undefined) expect(response.body).toMatchObject({ error: { message } });
  expect(response.text).not.toMatch(/insert into|node_modules|\/src\/|stack/);
}

describe('animations.*', () => {
  it('starts, shows, lists and cancels a loop of the user', async () => {
    const created = loopIn(await change('create', { image: ada.image, preset: 'slow_zoom' }, ada));
    expect(created).toMatchObject({ status: 'queued', preset: 'slow_zoom', prompt: null });
    expect(created).toMatchObject({ imageKey: ada.image, image: `/api/uploads/${ada.image}` });

    expect(loopIn(await read('get', { id: created.id }, ada))).toEqual(created);
    expect(await listOf(ada)).toEqual([created]);
    expectError(
      await change('create', { image: ada.image, preset: 'parallax' }, ada),
      409,
      ONE_AT_A_TIME,
    );
    expectError(await change('discard', { id: created.id }, ada), 409, CANNOT_DISCARD);

    expect(loopIn(await change('cancel', { id: created.id }, ada)).status).toBe('canceled');
    const limits = motionLimitsSchema.parse(dataOf(await read('limits', undefined, ada)));
    expect(limits).toMatchObject({ isAvailable: true, loopsPerDay: 3, loopsLeft: 3 });
  });

  it('asks for the consent before a style of fal, and takes it only for the own user', async () => {
    const waves = { image: ada.image, preset: 'custom_prompt', prompt: 'Waves' };
    expectError(await change('create', waves, ada), 428, NO_CONSENT);
    expectError(await change('consent', { version }, ada), 400);
    expectError(await change('consent', { version, isAdult: false }, ada), 400);
    expectError(await change('consent', { version: 999, isAdult: true }, ada), 409, OLD_CONSENT);

    // The id of another user in the input has no effect.
    const forged = { version, isAdult: true, userId: ada.id };
    expect(dataOf(await change('consent', forged, grace))).toEqual({ version });
    expect(await db.select().from(motionConsent).where(eq(motionConsent.userId, ada.id))).toEqual(
      [],
    );
    expectError(await change('create', waves, ada), 428, NO_CONSENT);

    await change('consent', { version, isAdult: true }, ada).expect(200);
    expect(loopIn(await change('create', waves, ada)).prompt).toBe('Waves');
  });

  it.each([
    ['create', 'POST', { image: 'a.webp', preset: 'slow_zoom' }],
    ['get', 'GET', { id: randomUUID() }],
    ['list', 'GET', undefined],
    ['cancel', 'POST', { id: randomUUID() }],
    ['discard', 'POST', { id: randomUUID() }],
    ['consent', 'POST', { version, isAdult: true }],
    ['withdrawConsent', 'POST', {}],
    ['limits', 'GET', undefined],
  ] as const)('%s needs a session', async (procedure, method, input) => {
    expectError(await (method === 'GET' ? read(procedure, input) : change(procedure, input)), 401);
  });

  it('takes a consent back only for the own user, and twice without an error', async () => {
    const waves = (maker: Maker) => ({
      image: maker.image,
      preset: 'custom_prompt',
      prompt: 'Waves',
    });
    // The text of T-B.7, which did not name OpenAI.
    expectError(await change('consent', { version: 1, isAdult: true }, ada), 409, OLD_CONSENT);
    for (const maker of [ada, grace]) {
      await change('consent', { version, isAdult: true }, maker).expect(200);
    }

    for (let time = 1; time <= 2; time += 1) {
      const answer = dataOf(await change('withdrawConsent', { userId: ada.id }, grace));
      expect(withdrawConsentOutput.parse(answer)).toEqual({ hasConsent: false });
    }

    expectError(await change('create', waves(grace), grace), 428, NO_CONSENT);
    expect(loopIn(await change('create', waves(ada), ada)).status).toBe('queued');
  });

  it('shows a loop of somebody else as one that does not exist', async () => {
    const { id } = loopIn(await change('create', { image: ada.image, preset: 'slow_zoom' }, ada));

    for (const wanted of [id, randomUUID()]) {
      expectError(await read('get', { id: wanted }, grace), 404, UNKNOWN_LOOP);
      expectError(await change('cancel', { id: wanted }, grace), 404, UNKNOWN_LOOP);
      expectError(await change('discard', { id: wanted }, grace), 404, UNKNOWN_LOOP);
    }

    expect(await listOf(grace)).toEqual([]);
    expect(loopIn(await read('get', { id }, ada)).status).toBe('queued');
  });

  it('makes a loop for the user of the session, whatever the input says', async () => {
    const forged = { image: grace.image, preset: 'slow_zoom', userId: ada.id };

    const { id } = loopIn(await change('create', forged, grace));

    expect((await listOf(grace)).map((loop) => loop.id)).toEqual([id]);
    expect(await listOf(ada)).toEqual([]);
  });

  it('gives back the key of the photo, which can then be shared without the loop', async () => {
    const { id } = loopIn(await change('create', { image: ada.image, preset: 'slow_zoom' }, ada));
    await db
      .update(animation)
      .set({
        ...{ status: 'succeeded', startedAt: new Date(), finishedAt: new Date() },
        ...{ mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.webp' },
      })
      .where(eq(animation.id, id));
    const { imageKey } = loopIn(await change('discard', { id }, ada));

    const response = await request(app.getHttpServer())
      .post('/api/trpc/posts.create')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', ada.cookie)
      .send({ image: imageKey, caption: 'Hi' });

    expect(postSchema.parse(dataOf(response))).toMatchObject({
      image: `/api/uploads/${ada.image}`,
      animation: null,
    });
  });

  it('shares a finished loop once, through `posts.create`', async () => {
    const { id } = loopIn(await change('create', { image: ada.image, preset: 'slow_zoom' }, ada));
    const share = (body: object, as?: Maker) => {
      const call = request(app.getHttpServer())
        .post('/api/trpc/posts.create')
        .set('Origin', TRUSTED_ORIGIN);
      return (as ? call.set('Cookie', as.cookie) : call).send(body);
    };
    expectError(await share({ animationId: id, caption: 'Hi' }, ada), 409, NOT_READY);
    const now = new Date();
    await db
      .update(animation)
      .set({
        ...{ status: 'succeeded', startedAt: now, finishedAt: now },
        ...{ mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.webp' },
      })
      .where(eq(animation.id, id));

    expectError(await share({ animationId: id, caption: 'Hi' }), 401);
    expectError(await share({ animationId: id, caption: 'Hi' }, grace), 404, UNKNOWN_LOOP);
    expectError(await share({ animationId: id, image: ada.image, caption: 'Hi' }, ada), 400);
    const shared = postSchema.parse(dataOf(await share({ animationId: id, caption: 'Hi' }, ada)));
    expect(shared.animation?.video).toBe('/api/uploads/a.mp4');
    expectError(await share({ animationId: id, caption: 'Hi' }, ada), 409, ALREADY_SHARED);
    expect(loopIn(await read('get', { id }, ada))).toMatchObject({ closedReason: 'shared' });
  });

  it('refuses a wrong photo or a wrong style with 400', async () => {
    const { image } = ada;
    const custom = { image, preset: 'custom_prompt' };
    for (const wrong of [
      { image, preset: 'spin' },
      { image },
      custom,
      { ...custom, prompt: 'a'.repeat(201) },
      { image, preset: 'slow_zoom', prompt: 'Waves' },
      { image: 'https://example.com/photo.png', preset: 'slow_zoom' },
    ]) {
      expectError(await change('create', wrong, ada), 400);
    }
    for (const foreign of [grace.image, `${randomUUID()}.webp`]) {
      const input = { image: foreign, preset: 'slow_zoom' };
      expectError(await change('create', input, ada), 400, UNKNOWN_IMAGE);
    }
    expect(await listOf(ada)).toEqual([]);
  });

  it('logs neither the prompt nor the parameters when a loop cannot be stored', async () => {
    await change('consent', { version, isAdult: true }, ada).expect(200);
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    // Every insert of this user fails, with the whole row in the detail of the error.
    const name = `test_${randomUUID().replaceAll('-', '')}`;
    await db.execute(
      sql.raw(
        `alter table animation add constraint ${name} check (user_id <> '${ada.id}') not valid`,
      ),
    );
    try {
      const input = { image: ada.image, preset: 'custom_prompt', prompt: SECRET };
      const response = await change('create', input, ada);

      expectError(response, 500);
      expect(response.text).not.toContain(SECRET);
      expect(logged).toHaveBeenCalledOnce();
      const text = JSON.stringify(logged.mock.calls);
      expect(text).toContain(`Failed query: 23514 (${name})`);
      expect(text).not.toMatch(new RegExp(`${SECRET}|${ada.image}|insert into|params`));
    } finally {
      logged.mockRestore();
      await db.execute(sql.raw(`alter table animation drop constraint ${name}`));
    }
    expect(await db.$count(animation, eq(animation.userId, ada.id))).toBe(0);
  });
});

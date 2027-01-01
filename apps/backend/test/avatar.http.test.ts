import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DATABASE, type Database } from '../src/database/database.tokens.js';
import { upload, user } from '../src/database/schema.js';
import { INVALID_AVATAR } from '../src/auth/avatar.js';
import { createApp } from './support/app.js';
import { freshEmail, PASSWORD, signUp, TRUSTED_ORIGIN } from './support/auth.js';

/** Which pictures Better Auth's own endpoints accept, and where an accepted one shows. */
describe('profile picture', () => {
  let app: INestApplication<App>;
  let db: Database;

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
    db = app.get<Database>(DATABASE);
  });

  afterAll(async () => {
    await app.close();
  });

  async function signedIn() {
    const { response, cookie } = await signUp(app);
    return { id: (response.body as { user: { id: string } }).user.id, cookie };
  }

  /** A key recorded as uploaded by the user, as `POST /api/upload/image` leaves it. */
  async function uploadedBy(userId: string): Promise<string> {
    const key = `${randomUUID()}.webp`;
    await db.insert(upload).values({ key, userId });
    return key;
  }

  const updateUser = (cookie: string, body: object) =>
    http()
      .post('/api/auth/update-user')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', cookie)
      .send(body);

  const me = async (cookie: string) =>
    (await http().get('/api/me').set('Cookie', cookie)).body as { name: string; image: unknown };

  it("accepts the user's own upload and answers its address", async () => {
    const ada = await signedIn();
    const key = await uploadedBy(ada.id);

    expect((await updateUser(ada.cookie, { image: key })).status).toBe(200);

    expect((await me(ada.cookie)).image).toBe(`/api/uploads/${key}`);
  });

  it('shows the picture on the posts of the user, new and old', async () => {
    const ada = await signedIn();
    const share = async (caption: string) => {
      const response = await http()
        .post('/api/trpc/posts.create')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', ada.cookie)
        .send({ image: await uploadedBy(ada.id), caption });
      return (response.body as { result: { data: { user: { image: unknown } } } }).result.data;
    };
    const caption = `Before ${randomUUID()}`;
    expect((await share(caption)).user.image).toBeNull();
    const key = await uploadedBy(ada.id);
    await updateUser(ada.cookie, { image: key });

    expect((await share('After')).user.image).toBe(`/api/uploads/${key}`);
    const feed = await http().get('/api/trpc/posts.findAll').set('Cookie', ada.cookie);
    const { data } = (
      feed.body as { result: { data: { items: { caption: string; user: { image: unknown } }[] } } }
    ).result;
    expect(data.items.find((post) => post.caption === caption)?.user.image).toBe(
      `/api/uploads/${key}`,
    );
  });

  it.each<[string, () => Promise<unknown>]>([
    ["another user's upload", async () => uploadedBy((await signedIn()).id)],
    ['a made-up key', () => Promise.resolve(`${randomUUID()}.webp`)],
    ['an address on another website', () => Promise.resolve('https://evil.example/a.png')],
    ['the address of a stored file', () => Promise.resolve(`/api/uploads/${randomUUID()}.webp`)],
    ['an empty text', () => Promise.resolve('')],
    ['an object', () => Promise.resolve({ key: 'a.webp' })],
    ['a number', () => Promise.resolve(1)],
  ])('refuses %s with 400 and keeps the old picture', async (_name, imageOf) => {
    const ada = await signedIn();
    const key = await uploadedBy(ada.id);
    await updateUser(ada.cookie, { image: key });

    // A name in the same request must not slip through either.
    const response = await updateUser(ada.cookie, { image: await imageOf(), name: 'Changed' });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ message: INVALID_AVATAR });
    expect(await me(ada.cookie)).toMatchObject({
      name: 'Ada Lovelace',
      image: `/api/uploads/${key}`,
    });
  });

  it('needs a session', async () => {
    expect((await updateUser('', { image: 'a.webp' })).status).toBe(401);
  });

  it('still lets a user change only the name, and take the picture away', async () => {
    const ada = await signedIn();
    await updateUser(ada.cookie, { image: await uploadedBy(ada.id) });

    expect((await updateUser(ada.cookie, { name: 'Countess' })).status).toBe(200);
    expect((await me(ada.cookie)).name).toBe('Countess');
    expect((await updateUser(ada.cookie, { image: null })).status).toBe(200);
    expect((await me(ada.cookie)).image).toBeNull();
  });

  it('refuses a sign-up with a picture and creates no user', async () => {
    const email = freshEmail();

    const response = await http()
      .post('/api/auth/sign-up/email')
      .set('Origin', TRUSTED_ORIGIN)
      .send({
        name: 'Mallory',
        email,
        password: PASSWORD,
        isAdult: true,
        image: 'https://evil.example/a.png',
      });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ message: INVALID_AVATAR });
    expect(await db.select().from(user).where(eq(user.email, email))).toEqual([]);
  });

  it('reads a bad value stored earlier as no picture', async () => {
    const ada = await signedIn();
    await db.update(user).set({ image: 'https://evil.example/a.png' }).where(eq(user.id, ada.id));

    expect((await me(ada.cookie)).image).toBeNull();
  });
});

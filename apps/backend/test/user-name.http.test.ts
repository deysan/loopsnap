import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DATABASE, type Database } from '../src/database/database.tokens.js';
import { user } from '../src/database/schema.js';
import { createApp } from './support/app.js';
import { freshEmail, signUp, TRUSTED_ORIGIN } from './support/auth.js';

/** Which names Better Auth's own endpoints accept. */
describe('name of a user', () => {
  let app: INestApplication<App>;
  let db: Database;

  beforeAll(async () => {
    app = await createApp();
    db = app.get<Database>(DATABASE);
  });

  afterAll(async () => {
    await app.close();
  });

  const storedName = async (email: string) =>
    (await db.select({ name: user.name }).from(user).where(eq(user.email, email)))[0]?.name;

  const rename = (cookie: string, name: unknown) =>
    request(app.getHttpServer())
      .post('/api/auth/update-user')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', cookie)
      .send({ name });

  const wrong: [string, string, string][] = [
    ['101 characters', 'n'.repeat(101), 'Name must be at most 100 characters'],
    ['only spaces', '   ', 'Name must be at least 2 characters'],
  ];

  it('may have 100 characters at sign-up, and is stored without the spaces around it', async () => {
    const email = freshEmail();
    const { response } = await signUp(app, { email, name: `  ${'n'.repeat(100)}  ` });

    expect(response.status).toBe(200);
    expect(await storedName(email)).toBe('n'.repeat(100));
  });

  it.each(wrong)(
    'is refused at sign-up with %s, creating no user',
    async (_case, name, message) => {
      const email = freshEmail();
      const { response, cookie } = await signUp(app, { email, name });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ message });
      expect(cookie).toBe('');
      expect(await storedName(email)).toBeUndefined();
    },
  );

  it.each(wrong)('is refused by update-user with %s', async (_case, name, message) => {
    const email = freshEmail();
    const { cookie } = await signUp(app, { email, name: 'Ada Lovelace' });

    const response = await rename(cookie, name);

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ message });
    expect(await storedName(email)).toBe('Ada Lovelace');
    expect((await rename(cookie, ' Ada King ')).status).toBe(200);
    expect(await storedName(email)).toBe('Ada King');
  });

  it.each([null, 1, 'a\0b'])('is refused by update-user when it is %j', async (name) => {
    const email = freshEmail();
    const { cookie } = await signUp(app, { email, name: 'Ada Lovelace' });

    expect((await rename(cookie, name)).status).toBe(400);
    expect(await storedName(email)).toBe('Ada Lovelace');
  });

  it('does not stop a user with an older, longer name from changing something else', async () => {
    const email = freshEmail();
    const { cookie } = await signUp(app, { email });
    await db
      .update(user)
      .set({ name: 'n'.repeat(300) })
      .where(eq(user.email, email));

    const response = await request(app.getHttpServer())
      .post('/api/auth/update-user')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', cookie)
      .send({ image: null });

    expect(response.status).toBe(200);
  });
});

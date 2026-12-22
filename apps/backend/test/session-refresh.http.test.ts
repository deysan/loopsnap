import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DATABASE, type Database } from '../src/database/database.tokens.js';
import { session } from '../src/database/schema.js';
import { createApp } from './support/app.js';
import { sessionCookie, sessionSetCookie, signUp, TRUSTED_ORIGIN } from './support/auth.js';

const DAY = 24 * 60 * 60 * 1000;

/**
 * A session lasts seven days and is due for an extension once it is a day old. Extending means two
 * things that must happen together: a later `expiresAt` in the database and a new cookie in the
 * browser. A row extended alone hides that the cookie is about to run out.
 */
describe('session refresh', () => {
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

  async function expiryOf(userId: string): Promise<number | undefined> {
    const [row] = await db.select().from(session).where(eq(session.userId, userId));
    return row?.expiresAt.getTime();
  }

  /** A signed-in user whose session is two days old, so an extension is due. */
  async function dueSession() {
    const { response, cookie } = await signUp(app);
    const userId = (response.body as { user: { id: string } }).user.id;
    const expiresAt = new Date(Date.now() + 5 * DAY);
    await db.update(session).set({ expiresAt }).where(eq(session.userId, userId));
    return { userId, cookie, expiresAt: expiresAt.getTime() };
  }

  it.each([
    ['GET /api/me', 200, (cookie: string) => http().get('/api/me').set('Cookie', cookie)],
    [
      'an upload',
      // No file: refused, but only after the auth guard has read the session.
      400,
      (cookie: string) =>
        http().post('/api/upload/image').set('Origin', TRUSTED_ORIGIN).set('Cookie', cookie),
    ],
    [
      'a tRPC call',
      200,
      (cookie: string) => http().get('/api/trpc/posts.findAll').set('Cookie', cookie),
    ],
  ])('%s does not extend the session', async (_name, status, send) => {
    const { userId, cookie, expiresAt } = await dueSession();

    const response = await send(cookie);

    expect(response.status).toBe(status);
    expect(sessionSetCookie(response)).toBeUndefined();
    expect(await expiryOf(userId)).toBe(expiresAt);
  });

  it('GET /api/auth/get-session only says that an extension is due', async () => {
    const { userId, cookie, expiresAt } = await dueSession();

    const response = await http().get('/api/auth/get-session').set('Cookie', cookie);

    expect(response.body).toMatchObject({ user: { id: userId }, needsRefresh: true });
    expect(sessionSetCookie(response)).toBeUndefined();
    expect(await expiryOf(userId)).toBe(expiresAt);
  });

  it('POST /api/auth/get-session extends the session and sends the new cookie', async () => {
    const { userId, cookie } = await dueSession();

    const response = await http()
      .post('/api/auth/get-session')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', cookie)
      .send({});

    expect(response.status).toBe(200);
    expect(sessionSetCookie(response)).toMatch(/Max-Age=604800/);
    expect(await expiryOf(userId)).toBeGreaterThan(Date.now() + 6.9 * DAY);
    const me = await http()
      .get('/api/me')
      .set('Cookie', sessionCookie(response) ?? '');
    expect(me.status).toBe(200);
  });

  it('a session that is less than a day old is left alone', async () => {
    const { response, cookie } = await signUp(app);
    const { id } = (response.body as { user: { id: string } }).user;
    const before = await expiryOf(id);

    const check = await http().get('/api/auth/get-session').set('Cookie', cookie);

    expect(check.body).toMatchObject({ needsRefresh: false });
    expect(await expiryOf(id)).toBe(before);
  });
});

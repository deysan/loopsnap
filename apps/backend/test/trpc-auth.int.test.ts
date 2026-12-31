import type { INestApplication } from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { eq } from 'drizzle-orm';
import { AppRouterHost } from 'nestjs-trpc';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { Auth } from '../src/auth/auth.config.js';
import { DATABASE, type Database } from '../src/database/database.tokens.js';
import { session } from '../src/database/schema.js';
import { INTERNAL_ERROR_MESSAGE } from '../src/trpc/error-formatter.js';
import { createApp } from './support/app.js';
import { SESSION_COOKIE, signUp, TRUSTED_ORIGIN } from './support/auth.js';

/** Procedures anyone may call. Adding one here is a decision: everything else needs a session. */
const PUBLIC_PROCEDURES = ['health.ping'];

const DAY = 24 * 60 * 60 * 1000;

describe('tRPC authentication', () => {
  let app: INestApplication<App>;
  let db: Database;

  beforeAll(async () => {
    app = await createApp();
    db = app.get<Database>(DATABASE);
  });

  afterAll(async () => {
    await app.close();
  });

  const readFeed = (cookie?: string) => {
    const call = request(app.getHttpServer()).get('/api/trpc/posts.findAll');
    return cookie === undefined ? call : call.set('Cookie', cookie);
  };

  /** A signed-up user's id and cookie. */
  async function signedIn(): Promise<{ id: string; cookie: string }> {
    const { response, cookie } = await signUp(app);
    expect(cookie).not.toBe('');
    return { id: (response.body as { user: { id: string } }).user.id, cookie };
  }

  function expectUnauthorized(response: request.Response): void {
    expect(response.status).toBe(401);
    expect(response.type).toBe('application/json');
    expect(response.body).toMatchObject({ error: { data: { code: 'UNAUTHORIZED' } } });
    expect(response.text).not.toMatch(/node_modules|\/src\/|\.ts\b|at \w+ \(|stack/);
  }

  // Protection is opt-in per router (`@UseMiddlewares`), so a new router without it would be
  // public. This test finds every procedure in the running app and fails when one is.
  it('refuses every procedure that is not on the public list without a session', async () => {
    const { procedures } = app.get(AppRouterHost).appRouter._def as unknown as {
      procedures: Record<string, { _def: { type: string } }>;
    };
    const paths = Object.keys(procedures);
    expect(paths).toEqual(
      expect.arrayContaining([
        'animations.cancel',
        'animations.consent',
        'animations.create',
        'animations.discard',
        'animations.get',
        'animations.limits',
        'animations.list',
        'comments.create',
        'comments.delete',
        'comments.findByPostId',
        'posts.create',
        'posts.findAll',
        'posts.getSavedPosts',
        'posts.likePost',
        'posts.savePost',
        'users.follow',
        'users.getFollowers',
        'users.getFollowing',
        'users.getSuggestedUsers',
        'users.getUserProfile',
        'users.unfollow',
      ]),
    );

    const open: string[] = [];
    for (const path of paths) {
      const server = request(app.getHttpServer());
      const response =
        procedures[path]?._def.type === 'mutation'
          ? await server.post(`/api/trpc/${path}`).set('Origin', TRUSTED_ORIGIN).send({})
          : await server.get(`/api/trpc/${path}`);
      if (response.status !== 401) open.push(path);
    }

    expect(open).toEqual(PUBLIC_PROCEDURES);
  });

  it('answers a signed-in user', async () => {
    const { cookie } = await signedIn();

    expect((await readFeed(cookie)).status).toBe(200);
  });

  it.each([
    ['no cookie', undefined],
    ['a made-up token', `${SESSION_COOKIE}=made-up-token`],
    ['a made-up signature', `${SESSION_COOKIE}=abc.c2lnbmF0dXJl`],
  ])('refuses %s with a JSON 401', async (_name, cookie) => {
    expectUnauthorized(await readFeed(cookie));
  });

  it('refuses the old cookie after sign-out', async () => {
    const { cookie } = await signedIn();
    expect((await readFeed(cookie)).status).toBe(200);

    const signOut = await request(app.getHttpServer())
      .post('/api/auth/sign-out')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', cookie)
      .send({});
    expect(signOut.status).toBe(200);

    expectUnauthorized(await readFeed(cookie));
  });

  it('refuses an expired session', async () => {
    const { id, cookie } = await signedIn();
    await db
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(session.userId, id));

    expectUnauthorized(await readFeed(cookie));
  });

  // Through the real chain: Better Auth wraps the database error in an error class of its own.
  it('answers a failed session lookup with a generic 500, not a 401', async () => {
    const { cookie } = await signedIn();
    const { internalAdapter } = await app.get<AuthService<Auth>>(AuthService).instance.$context;
    const lookup = vi
      .spyOn(internalAdapter, 'findSession')
      .mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432'));

    try {
      const response = await readFeed(cookie);

      expect(lookup).toHaveBeenCalledOnce();
      expect(response.status).toBe(500);
      expect(response.body).toMatchObject({
        error: { message: INTERNAL_ERROR_MESSAGE, data: { code: 'INTERNAL_SERVER_ERROR' } },
      });
      expect(response.text).not.toMatch(/10\.0\.0\.5|node_modules|\/src\/|stack/);
    } finally {
      lookup.mockRestore();
    }
  });

  // A tRPC answer does not carry Better Auth's new cookie. Extending only the database row would
  // tell the next cookie-setting call that nothing is due, and the browser's cookie would run out
  // under an active user.
  it('does not extend the session, because the new cookie would not reach the browser', async () => {
    const { id, cookie } = await signedIn();
    // Two days old out of seven: past Better Auth's `updateAge` (one day), so a refresh is due.
    const expiresAt = new Date(Date.now() + 5 * DAY);
    await db.update(session).set({ expiresAt }).where(eq(session.userId, id));

    expect((await readFeed(cookie)).status).toBe(200);

    const [row] = await db.select().from(session).where(eq(session.userId, id));
    expect(row?.expiresAt).toEqual(expiresAt);
  });
});

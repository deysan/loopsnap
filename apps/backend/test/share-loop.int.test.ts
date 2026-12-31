import { randomUUID } from 'node:crypto';

import { ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import { type Post, postSchema } from '@repo/trpc/schemas';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NewAnimation } from '../src/animations/animations.schema.js';
import { UNKNOWN_LOOP } from '../src/animations/animations.service.js';
import {
  ALREADY_SHARED,
  closeAsShared,
  NOT_KEPT,
  NOT_READY,
} from '../src/animations/share-loop.js';
import { post, story, upload } from '../src/database/schema.js';
import { PostsService } from '../src/posts/posts.service.js';
import { StoriesCleanup } from '../src/stories/stories.cleanup.js';
import type { TrpcUser } from '../src/trpc/app-context.js';
import { createAnimations } from './support/animations.js';
import { LoopWorld, SECRET } from './support/loops.js';

// Sharing a finished loop as a post, and what the lists of posts show of it.

const START = new Date('2026-12-30T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const FILES = { mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.webp' };
const ADDRESSES = {
  video: '/api/uploads/a.mp4',
  gif: '/api/uploads/a.gif',
  poster: '/api/uploads/a.webp',
};
const waiting = {
  status: 'succeeded',
  startedAt: START,
  finishedAt: START,
  ...FILES,
} satisfies Partial<NewAnimation>;

type Maker = TrpcUser & { photo: string };

let world: LoopWorld;
let posts: PostsService;
let ada: Maker;

const setClock = (ms: number) => vi.useFakeTimers({ toFake: ['Date'], now: START.getTime() + ms });

async function addMaker(): Promise<Maker> {
  const { id, image: photo } = await world.addMaker();
  return { id, name: 'Ada', image: null, photo };
}
const addLoop = (change: Partial<NewAnimation> = waiting) =>
  world.addLoop({ userId: ada.id, sourceImage: ada.photo, createdAt: START, ...change });
const share = (animationId: string, as = ada) => posts.create(as, { animationId, caption: 'Hi' });
const countPosts = () => world.db.$count(post);

/** The class, the status and the message of a refusal. */
async function refusalOf(request: Promise<unknown>) {
  const error: unknown = await request.catch((reason: unknown) => reason);
  if (!(error instanceof HttpException)) throw new Error('expected a refusal', { cause: error });
  return [error.getStatus(), error.message];
}

beforeAll(async () => {
  world = await LoopWorld.create();
  posts = new PostsService(world.db, world.storage);
});

beforeEach(async () => {
  setClock(HOUR);
  ada = await addMaker();
});

afterEach(async () => {
  vi.useRealTimers();
  await world.db.delete(post);
  await world.clear();
});

afterAll(() => world.close());

describe('sharing a loop', () => {
  it('makes a post with its files and closes it', async () => {
    const id = await addLoop();

    const shared = await share(id);

    expect(postSchema.parse(shared)).toEqual(shared);
    expect(shared).toMatchObject({
      image: `/api/uploads/${ada.photo}`,
      animation: ADDRESSES,
      caption: 'Hi',
    });
    expect(await world.db.select().from(post)).toMatchObject([
      { id: shared.id, mediaType: 'animation', animationId: id, image: ada.photo },
    ]);
    expect(await world.loop(id)).toMatchObject({
      closedReason: 'shared',
      closedAt: new Date(START.getTime() + HOUR),
      ...FILES,
    });
  });

  it('shows the loop in the feed, on the profile and in the saved posts, never the prompt', async () => {
    const { id } = await share(await addLoop());
    await posts.savePost(ada.id, id);
    await posts.create(ada, { image: ada.photo, caption: 'A photo' });

    const [feed, profile, saved] = await Promise.all([
      posts.findAll(ada.id),
      posts.findAll((await addMaker()).id, { userId: ada.id }),
      posts.getSavedPosts(ada.id),
    ]);

    const media = ({ items }: { items: Post[] }) =>
      new Map(items.map(({ caption, animation }) => [caption, animation]));
    const both = new Map([
      ['Hi', ADDRESSES],
      ['A photo', null],
    ]);
    expect(media(feed)).toEqual(both);
    expect(media(profile)).toEqual(both);
    expect(media(saved)).toEqual(new Map([['Hi', ADDRESSES]]));
    expect(JSON.stringify([feed, profile, saved])).not.toMatch(
      new RegExp(`${SECRET}|prompt|preset|custom_prompt`),
    );
  });

  it('happens once, however many requests arrive at once', async () => {
    const id = await addLoop();

    const results = await Promise.allSettled(Array.from({ length: 5 }, () => share(id)));

    const refused = results.filter((result) => result.status === 'rejected');
    expect(refused).toHaveLength(4);
    for (const { reason } of refused) {
      expect(reason).toBeInstanceOf(ConflictException);
      expect(reason).toMatchObject({ message: ALREADY_SHARED });
    }
    expect(await countPosts()).toBe(1);
  });

  it('is refused for a loop of somebody else as for one that does not exist', async () => {
    const id = await addLoop();
    const grace = await addMaker();

    expect(await refusalOf(share(id, grace))).toEqual([404, UNKNOWN_LOOP]);
    expect(await refusalOf(share(randomUUID(), grace))).toEqual([404, UNKNOWN_LOOP]);
    await expect(share(id, grace)).rejects.toBeInstanceOf(NotFoundException);

    expect(await countPosts()).toBe(0);
    expect(await world.loop(id)).toMatchObject({ closedAt: null });
  });

  const closed = (closedReason: 'shared' | 'discarded' | 'expired') => ({
    ...waiting,
    closedAt: START,
    closedReason,
  });
  it.each<[string, Partial<NewAnimation>, string]>([
    ['is in the queue', {}, NOT_READY],
    ['is being made', { status: 'processing', startedAt: START }, NOT_READY],
    ['has failed', { status: 'failed', error: 'time_limit', finishedAt: START }, NOT_READY],
    ['was canceled', { status: 'canceled', finishedAt: START }, NOT_READY],
    ['was shared', closed('shared'), ALREADY_SHARED],
    ['was discarded', closed('discarded'), NOT_KEPT],
    ['has expired', closed('expired'), NOT_KEPT],
  ])('is refused when the loop %s', async (_name, state, message) => {
    const id = await addLoop(state);
    // Its photo may be gone, and that is not what the user has to hear.
    await world.db.delete(upload).where(eq(upload.key, ada.photo));

    expect(await refusalOf(share(id))).toEqual([409, message]);
    expect(await countPosts()).toBe(0);
  });

  it('is possible for 24 hours, also without a cleanup', async () => {
    const id = await addLoop();
    setClock(24 * HOUR);
    expect(await refusalOf(share(id))).toEqual([409, NOT_KEPT]);

    setClock(24 * HOUR - 1);
    expect((await share(id)).animation).toEqual(ADDRESSES);
  });

  it('says why when the loop was closed after it was read', async () => {
    const id = await addLoop();
    let sharing: Promise<unknown> | undefined;

    await world.db.transaction(async (tx) => {
      await closeAsShared(tx, ada.id, id, new Date());
      sharing = refusalOf(share(id));
      await vi.waitFor(async () => {
        const { rows } = await world.db.execute(sql`select 1 from pg_locks where not granted`);
        expect(rows).not.toHaveLength(0);
      });
    });

    expect(await sharing).toEqual([409, ALREADY_SHARED]);
  });

  it('works when the styles of fal are off and the budget is used up', async () => {
    const id = await addLoop({ ...waiting, reservedCostUsd: 0.27 });
    const off = createAnimations(world.db, { isFalEnabled: false, budgetUsd: 0 });
    expect(await off.limits(ada.id)).toMatchObject({ isAvailable: false });

    // Sharing asks for none of these: `PostsService` does not even have them.
    expect((await share(id)).animation).toEqual(ADDRESSES);
  });

  it('keeps its photo when the story with the same photo is cleaned up meanwhile', async () => {
    const id = await addLoop();
    await world.storage.save(ada.photo, Buffer.from('photo'));
    await world.db.insert(story).values({
      userId: ada.id,
      image: ada.photo,
      createdAt: START,
      expiresAt: START,
    });
    const cleanup = new StoriesCleanup(world.db, world.storage);
    let cleaning: Promise<void> | undefined;

    await world.db.transaction(async (tx) => {
      await closeAsShared(tx, ada.id, id, new Date());
      cleaning = cleanup.deleteExpired();
      await vi.waitFor(async () => {
        const { rows } = await world.db.execute(sql`select 1 from pg_locks where not granted`);
        expect(rows).not.toHaveLength(0);
      });
      await tx.insert(post).values({
        userId: ada.id,
        image: ada.photo,
        caption: 'Hi',
        mediaType: 'animation',
        animationId: id,
      });
    });
    await cleaning;

    expect(await world.db.$count(story)).toBe(0);
    expect(await world.files()).toEqual([ada.photo]);
    expect(await world.db.$count(upload, eq(upload.key, ada.photo))).toBe(1);
  });
});

import { hashPassword } from 'better-auth/crypto';
import { inArray, lte, sql } from 'drizzle-orm';

import type { Database } from '../database/database.tokens.js';
import { account, comment, follow, like, post, story, upload, user } from '../database/schema.js';
import { STORY_LIFETIME_MS } from '../stories/stories.service.js';
import { createDemoData, DEMO_PASSWORD, type Picture } from './demo-data.js';
import { assertLocalTarget, assertNotManaged, type SeedTarget } from './production-guard.js';

const MINUTE = 60_000;
/** Before anything the demo users did. */
const JOINED_MINUTES_AGO = 30 * 24 * 60;
/** Pictures drawn at the same time. */
const BATCH = 8;

/** How many rows were written. */
export type SeedResult = Record<
  'users' | 'follows' | 'posts' | 'likes' | 'comments' | 'stories',
  number
>;

/**
 * Writes the demo data. Only what is missing is added, found by its fixed id, so a second run
 * changes nothing. Stories that have expired since come back. Rows of other users are never touched.
 *
 * The pictures are stored again each time, which brings back files that were deleted.
 *
 * @param target the settings that `db` was made from.
 * @param storePicture draws the picture and stores it under its key.
 * @throws SeedRefusedError when the target may be production; nothing is written then.
 */
export async function seed(
  target: SeedTarget,
  db: Database,
  storePicture: (picture: Picture) => Promise<void>,
  now = new Date(),
): Promise<SeedResult> {
  // The pool connects at the first query, so this one comes before any connection.
  assertLocalTarget(target);
  await assertNotManaged(db);
  const { users, follows, posts, likes, comments, stories } = createDemoData();
  await assertEmailsFree(db, users);

  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);
  const joined = ago(JOINED_MINUTES_AGO);
  const pictures = [
    ...users.map(({ id, picture }) => ({ userId: id, picture })),
    ...posts,
    ...stories,
  ];

  // Stored first, as for uploads: never a row without its file.
  for (let start = 0; start < pictures.length; start += BATCH) {
    await Promise.all(
      pictures.slice(start, start + BATCH).map(({ picture }) => storePicture(picture)),
    );
  }

  const password = await hashPassword(DEMO_PASSWORD);

  return db.transaction(async (tx) => {
    const addedUsers = await tx
      .insert(user)
      .values(
        users.map(({ id, name, email, bio, picture }) => ({
          id,
          name,
          email,
          bio,
          image: picture.key,
          createdAt: joined,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: user.id });
    await tx
      .insert(account)
      .values(
        users.map(({ id }) => ({
          id: `${id}-credential`,
          accountId: id,
          providerId: 'credential',
          userId: id,
          password,
          createdAt: joined,
        })),
      )
      .onConflictDoNothing();
    await tx
      .insert(upload)
      .values(
        pictures.map(({ userId, picture }) => ({ key: picture.key, userId, createdAt: joined })),
      )
      .onConflictDoNothing();

    const addedFollows = await tx
      .insert(follow)
      .values(follows.map(({ minutesAgo, ...row }) => ({ ...row, createdAt: ago(minutesAgo) })))
      .onConflictDoNothing()
      .returning({ id: follow.followerId });
    const addedPosts = await tx
      .insert(post)
      .values(
        posts.map(({ minutesAgo, picture, ...row }) => ({
          ...row,
          image: picture.key,
          createdAt: ago(minutesAgo),
        })),
      )
      .onConflictDoNothing()
      .returning({ id: post.id });
    const addedLikes = await tx
      .insert(like)
      .values(likes.map(({ minutesAgo, ...row }) => ({ ...row, createdAt: ago(minutesAgo) })))
      .onConflictDoNothing()
      .returning({ id: like.id });
    const addedComments = await tx
      .insert(comment)
      .values(comments.map(({ minutesAgo, ...row }) => ({ ...row, createdAt: ago(minutesAgo) })))
      .onConflictDoNothing()
      .returning({ id: comment.id });
    const addedStories = await tx
      .insert(story)
      .values(
        stories.map(({ minutesAgo, picture, ...row }) => {
          const createdAt = ago(minutesAgo);
          const expiresAt = new Date(createdAt.getTime() + STORY_LIFETIME_MS);
          return { ...row, image: picture.key, createdAt, expiresAt };
        }),
      )
      // An expired one that the hourly cleanup has not deleted yet starts again.
      .onConflictDoUpdate({
        target: story.id,
        set: { createdAt: sql`excluded.created_at`, expiresAt: sql`excluded.expires_at` },
        setWhere: lte(story.expiresAt, now),
      })
      .returning({ id: story.id });

    return {
      users: addedUsers.length,
      follows: addedFollows.length,
      posts: addedPosts.length,
      likes: addedLikes.length,
      comments: addedComments.length,
      stories: addedStories.length,
    };
  });
}

/** Somebody may have signed up with an address of the demo. Their account is not ours to change. */
async function assertEmailsFree(
  db: Database,
  users: { id: string; email: string }[],
): Promise<void> {
  const ids = new Map(users.map(({ id, email }) => [email, id]));
  const taken = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(inArray(user.email, [...ids.keys()]));
  const other = taken.find(({ id, email }) => ids.get(email) !== id);
  if (other) throw new Error(`Another user already has the address ${other.email}`);
}

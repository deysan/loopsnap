import type { PostMediaType, ReportReason } from '@repo/trpc/schemas';
import { relations, sql } from 'drizzle-orm';
import { check, index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';

import { animation } from '../animations/animations.schema.js';
import { user } from '../auth/auth.schema.js';
import { createdAt, primaryId } from '../database/columns.js';
import { oneOf } from '../database/one-of.js';

/** The same list as in `@repo/trpc/schemas`, for the reason given in `animations.schema.ts`. */
export const MEDIA_TYPES = ['image', 'animation'] as const satisfies readonly PostMediaType[];

/** The same list as in `@repo/trpc/schemas`, too. */
export const REPORT_REASONS = [
  'sexual',
  'violence',
  'hate',
  'person_without_consent',
  'other',
] as const satisfies readonly ReportReason[];

/**
 * A photo shared by a user, or a loop made from it. Posts cannot be edited, so there is no
 * `updated_at`. Likes and comments have their own tables; both are counted in SQL, never stored
 * here.
 */
export const post = pgTable(
  'post',
  {
    id: primaryId(),
    // A user's posts go with the user.
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    // Storage key of the photo, not a URL: the storage provider turns it into one, so moving
    // the files (local disk, S3, a CDN) needs no data migration.
    // With a loop it is the photo the user uploaded; the loop has a still picture of its own.
    image: text('image').notNull(),
    caption: text('caption').notNull(),
    mediaType: text('media_type', { enum: MEDIA_TYPES }).notNull().default('image'),
    // No cascade: a loop that a post shows cannot be deleted.
    animationId: uuid('animation_id').references(() => animation.id),
    createdAt: createdAt(),
  },
  // The first two indexes are ascending on purpose: PostgreSQL reads them backwards for
  // `order by created_at desc, id desc`. Drizzle's `.desc()` would write `DESC NULLS LAST`, which
  // does not match a plain `desc` order (nulls first), so the planner could not use it to sort.
  (table) => [
    // The feed, newest first; `id` breaks ties so the order (and later keyset paging) is stable.
    index('post_created_at_id_idx').on(table.createdAt, table.id),
    // A user's profile, newest first. Its leading column also serves the foreign key (lookups
    // and the cascade on user delete), so `user_id` needs no index of its own.
    index('post_user_id_created_at_idx').on(table.userId, table.createdAt),
    // Is a stored file still used by a post? File cleanup asks before it deletes one.
    index('post_image_idx').on(table.image),
    // A post without a caption has `''`. The API sees to that; this keeps captions of spaces out
    // of every other writer. A character class, not `btrim`, which strips only spaces and would let
    // tabs and newlines in.
    check(
      'post_caption_blank_is_empty',
      sql`${table.caption} = '' or ${table.caption} ~ '[^[:space:]]'`,
    ),
    // One loop backs at most one post, however many requests arrive at once.
    unique('post_animation_id_unique').on(table.animationId),
    check('post_media_type_known', oneOf(table.mediaType, MEDIA_TYPES)),
    check(
      'post_animation_matches_media_type',
      sql`(${table.mediaType} = 'animation') = (${table.animationId} is not null)`,
    ),
  ],
);

/** One user's like of one post. Taking the like back deletes the row. */
export const like = pgTable(
  'like',
  {
    id: primaryId(),
    // A like goes with its user and with its post.
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    postId: uuid('post_id')
      .notNull()
      .references(() => post.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [
    // One like per user and post, however many requests arrive at once: `likePost` relies on it.
    // Its leading column also serves the foreign key to `user`.
    unique('like_user_id_post_id_unique').on(table.userId, table.postId),
    // Counting a post's likes, and the cascade when a post is deleted.
    index('like_post_id_idx').on(table.postId),
  ],
);

/** A post one user keeps for later. Only that user may know. Taking it out deletes the row. */
export const savedPost = pgTable(
  'saved_post',
  {
    id: primaryId(),
    // A saved post goes with its user and with its post.
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    postId: uuid('post_id')
      .notNull()
      .references(() => post.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [
    // Once per user and post, however many requests arrive at once: `savePost` relies on it.
    unique('saved_post_user_id_post_id_unique').on(table.userId, table.postId),
    // A user's saved posts, the last one first (read backwards, as the indexes of `post`).
    index('saved_post_user_id_created_at_id_idx').on(table.userId, table.createdAt, table.id),
    // The cascade when a post is deleted.
    index('saved_post_post_id_idx').on(table.postId),
  ],
);

/**
 * A user tells us that somebody else's loop is not all right. It hides nothing: a person reads the
 * reports in this table (docs/runbooks/motion-safety.md).
 */
export const postReport = pgTable(
  'post_report',
  {
    id: primaryId(),
    postId: uuid('post_id')
      .notNull()
      .references(() => post.id, { onDelete: 'cascade' }),
    // Who reports. The author of the post is not told.
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    reason: text('reason', { enum: REPORT_REASONS }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    // One report per user and post, however many requests arrive at once: `reportPost` relies on it.
    // Its leading column also serves the foreign key to `user`.
    unique('post_report_user_id_post_id_unique').on(table.userId, table.postId),
    // The reports of a post, and the cascade when it is deleted.
    index('post_report_post_id_idx').on(table.postId),
    check('post_report_reason_known', oneOf(table.reason, REPORT_REASONS)),
  ],
);

export type Post = typeof post.$inferSelect;
export type NewPost = typeof post.$inferInsert;

/**
 * Relations only tell Drizzle's relational queries (`with`) how to join; the foreign key above is
 * what the database enforces.
 */
export const postRelations = relations(post, ({ one, many }) => ({
  user: one(user, { fields: [post.userId], references: [user.id] }),
  animation: one(animation, { fields: [post.animationId], references: [animation.id] }),
  likes: many(like),
}));

export const likeRelations = relations(like, ({ one }) => ({
  user: one(user, { fields: [like.userId], references: [user.id] }),
  post: one(post, { fields: [like.postId], references: [post.id] }),
}));

/**
 * Here and not next to its table, because this file imports that schema, not the other way round,
 * and a table needs all its relations in one declaration: with a second one, Drizzle's types know
 * neither.
 */
export const animationRelations = relations(animation, ({ one }) => ({
  user: one(user, { fields: [animation.userId], references: [user.id] }),
  post: one(post),
}));

/** The user's side, declared here so the auth schema does not import every feature. */
export const userRelations = relations(user, ({ many }) => ({
  posts: many(post),
  animations: many(animation),
}));

import { sql } from 'drizzle-orm';
import { check, index, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';

import { user } from '../auth/auth.schema.js';
import { createdAt } from '../database/columns.js';

/** `followerId` follows `followingId`. Unfollowing deletes the row. */
export const follow = pgTable(
  'follow',
  {
    // A follow goes with either of its users.
    followerId: text('follower_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    followingId: text('following_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [
    // The pair is the identity of a follow, so nobody follows the same user twice, however many
    // requests arrive at once.
    primaryKey({ name: 'follow_pk', columns: [table.followerId, table.followingId] }),
    // The lists, newest follow first (read backwards, as the indexes of `post`): whom a user
    // follows, and who follows a user. The second one also serves the cascade of that user.
    index('follow_follower_id_created_at_idx').on(
      table.followerId,
      table.createdAt,
      table.followingId,
    ),
    index('follow_following_id_created_at_idx').on(
      table.followingId,
      table.createdAt,
      table.followerId,
    ),
    check('follow_not_self', sql`${table.followerId} <> ${table.followingId}`),
  ],
);

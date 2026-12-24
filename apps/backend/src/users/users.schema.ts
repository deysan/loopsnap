import { relations, sql } from 'drizzle-orm';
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
    // requests arrive at once. Its leading column also finds the users somebody follows.
    primaryKey({ name: 'follow_pk', columns: [table.followerId, table.followingId] }),
    // The other direction: a user's followers, and the cascade when that user is deleted.
    index('follow_following_id_idx').on(table.followingId),
    check('follow_not_self', sql`${table.followerId} <> ${table.followingId}`),
  ],
);

// Two foreign keys point to `user`; the names keep them apart if `user` gets its own side.
export const followRelations = relations(follow, ({ one }) => ({
  follower: one(user, {
    fields: [follow.followerId],
    references: [user.id],
    relationName: 'follow_follower',
  }),
  following: one(user, {
    fields: [follow.followingId],
    references: [user.id],
    relationName: 'follow_following',
  }),
}));

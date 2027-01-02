import { relations, sql } from 'drizzle-orm';
import { check, index, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { user } from '../auth/auth.schema.js';
import { createdAt, primaryId } from '../database/columns.js';
import { post } from '../posts/posts.schema.js';

/** A user's comment on a post. Comments cannot be edited, so there is no `updated_at`. */
export const comment = pgTable(
  'comment',
  {
    id: primaryId(),
    // A comment goes with its author and with its post.
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    postId: uuid('post_id')
      .notNull()
      .references(() => post.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    // A post's comments, oldest first; `id` breaks ties. The leading column also serves the
    // comment count and the cascade when a post is deleted.
    index('comment_post_id_created_at_id_idx').on(table.postId, table.createdAt, table.id),
    // The cascade when a user is deleted.
    index('comment_user_id_idx').on(table.userId),
    // The API validates too, this covers every other writer. A character class, as for post captions.
    check('comment_text_not_blank', sql`${table.text} ~ '[^[:space:]]'`),
  ],
);

export type Comment = typeof comment.$inferSelect;

export const commentRelations = relations(comment, ({ one }) => ({
  user: one(user, { fields: [comment.userId], references: [user.id] }),
  post: one(post, { fields: [comment.postId], references: [post.id] }),
}));

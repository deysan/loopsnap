import { relations } from 'drizzle-orm';
import { index, pgTable, text } from 'drizzle-orm/pg-core';

import { user } from '../auth/auth.schema.js';
import { createdAt } from '../database/columns.js';

/**
 * Who uploaded each stored file. `posts.create` (and later avatars and stories) accepts only a
 * key its caller uploaded, so nobody can attach another user's file, or a made-up key, to a post.
 */
export const upload = pgTable(
  'upload',
  {
    // The storage key (`imageKeySchema`). Random, so it is the natural primary key.
    key: text('key').primaryKey(),
    // A user's upload records go with the user; removing the stored files is a follow-up.
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  // Serves the foreign key (the cascade on user delete) and "this user's uploads" lookups.
  (table) => [index('upload_user_id_idx').on(table.userId)],
);

export type Upload = typeof upload.$inferSelect;

export const uploadRelations = relations(upload, ({ one }) => ({
  user: one(user, { fields: [upload.userId], references: [user.id] }),
}));

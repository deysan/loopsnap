import { relations } from 'drizzle-orm';
import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

import { user } from '../auth/auth.schema.js';
import { createdAt, primaryId } from '../database/columns.js';

/** A photo that its user's followers see until `expires_at`. `StoriesCleanup` deletes it after that. */
export const story = pgTable(
  'story',
  {
    id: primaryId(),
    // A user's stories go with the user.
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    // Storage key of the photo, not a URL, as for posts.
    image: text('image').notNull(),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    // The active stories, and the expired ones for the cleanup.
    index('story_expires_at_idx').on(table.expiresAt),
    // The cascade when a user is deleted.
    index('story_user_id_idx').on(table.userId),
    // The cleanup looks up every story with the same photo.
    index('story_image_idx').on(table.image),
  ],
);

export type Story = typeof story.$inferSelect;

export const storyRelations = relations(story, ({ one }) => ({
  user: one(user, { fields: [story.userId], references: [user.id] }),
}));

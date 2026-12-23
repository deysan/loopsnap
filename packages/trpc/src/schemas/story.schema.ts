import { z } from 'zod';

import { imageKeySchema } from './media.schema.js';

/** Only the photo: the server decides whose story it is and when it expires. */
export const createStoryInput = z.object({ image: imageKeySchema });

export const storySchema = z.object({
  id: z.uuid(),
  /** Address of the photo. */
  image: z.string().min(1),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});

/** The active stories of one user, oldest first. */
export const storyGroupSchema = z.object({
  userId: z.string().min(1),
  username: z.string(),
  /** Address of the profile picture; null when the user has none. */
  avatar: z.string().min(1).nullable(),
  stories: z.array(storySchema).min(1),
});

export const storyGroupListSchema = z.array(storyGroupSchema);

export type CreateStoryInput = z.infer<typeof createStoryInput>;
export type Story = z.infer<typeof storySchema>;
export type StoryGroup = z.infer<typeof storyGroupSchema>;

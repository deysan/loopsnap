import { animationPresetSchema, captionSchema } from '@repo/trpc/schemas';
import { z } from 'zod';

import { storedPhotoSchema } from '@/lib/photo/schemas';

/** An ordinary post: a photo that passes `checkPhoto`, or a stored one. The caption may be empty. */
export const createPostFormSchema = z.object({
  photo: storedPhotoSchema,
  caption: captionSchema,
});

export type CreatePostFormData = z.output<typeof createPostFormSchema>;

/** Everything the user enters in the create-post dialog. The style and the prompt are for a loop. */
export const postDraftSchema = createPostFormSchema.extend({
  preset: animationPresetSchema,
  /** Checked only when a loop is made: an ordinary post does not need it. */
  prompt: z.string(),
});

export type PostDraftValues = z.input<typeof postDraftSchema>;
export type PostDraftData = z.output<typeof postDraftSchema>;

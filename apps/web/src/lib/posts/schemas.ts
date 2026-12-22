import { captionSchema } from '@repo/trpc/schemas';
import { z } from 'zod';

import { photoSchema } from '@/lib/photo/schemas';

/** The create-post dialog: a photo that passes `checkPhoto` and a caption (trimmed, 1–2 200 characters). */
export const createPostFormSchema = z.object({
  photo: photoSchema,
  caption: captionSchema,
});

export type CreatePostFormValues = z.input<typeof createPostFormSchema>;
export type CreatePostFormData = z.output<typeof createPostFormSchema>;

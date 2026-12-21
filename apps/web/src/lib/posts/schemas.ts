import { IMAGE_UPLOAD_MAX_BYTES, IMAGE_UPLOAD_TYPES, captionSchema } from '@repo/trpc/schemas';
import { z } from 'zod';

const MAX_MEGABYTES = IMAGE_UPLOAD_MAX_BYTES / (1024 * 1024);

export const PHOTO_MISSING_MESSAGE = 'Choose a photo.';
export const PHOTO_TYPE_MESSAGE = 'Only JPEG, PNG, WebP or GIF photos can be posted.';
export const PHOTO_TOO_LARGE_MESSAGE = `The photo is too large (at most ${MAX_MEGABYTES} MB).`;

/** The `accept` list of the file chooser. */
export const PHOTO_ACCEPT = IMAGE_UPLOAD_TYPES.join(',');

const acceptedTypes: ReadonlySet<string> = new Set(IMAGE_UPLOAD_TYPES);

/**
 * Why a picked file cannot be the post's photo, or `null` when it can. The browser's file type
 * comes from the name, so this only spares a pointless upload: the backend checks the bytes.
 */
export function checkPhoto(file: File): string | null {
  if (!acceptedTypes.has(file.type)) return PHOTO_TYPE_MESSAGE;
  if (file.size > IMAGE_UPLOAD_MAX_BYTES) return PHOTO_TOO_LARGE_MESSAGE;
  return null;
}

/** The photo field: empty (`null`) until a file is chosen; valid only for a file `checkPhoto` accepts. */
const photoSchema = z
  .custom<File | null>((value) => value === null || value instanceof File)
  .transform((photo, context) => {
    const problem = photo === null ? PHOTO_MISSING_MESSAGE : checkPhoto(photo);
    if (photo === null || problem !== null) {
      context.addIssue({ code: 'custom', message: problem ?? PHOTO_MISSING_MESSAGE });
      return z.NEVER;
    }
    return photo;
  });

/** The create-post dialog: a photo that passes `checkPhoto` and a caption (trimmed, 1–2 200 characters). */
export const createPostFormSchema = z.object({
  photo: photoSchema,
  caption: captionSchema,
});

export type CreatePostFormValues = z.input<typeof createPostFormSchema>;
export type CreatePostFormData = z.output<typeof createPostFormSchema>;

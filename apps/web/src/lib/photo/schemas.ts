import { IMAGE_UPLOAD_MAX_BYTES, IMAGE_UPLOAD_TYPES } from '@repo/trpc/schemas';
import { z } from 'zod';

const MAX_MEGABYTES = IMAGE_UPLOAD_MAX_BYTES / (1024 * 1024);

export const PHOTO_MISSING_MESSAGE = 'Choose a photo.';
export const PHOTO_TYPE_MESSAGE = 'Only JPEG, PNG, WebP or GIF photos can be used.';
export const PHOTO_TOO_LARGE_MESSAGE = `The photo is too large (at most ${MAX_MEGABYTES} MB).`;

/** The `accept` list of the file chooser. */
export const PHOTO_ACCEPT = IMAGE_UPLOAD_TYPES.join(',');

const acceptedTypes: ReadonlySet<string> = new Set(IMAGE_UPLOAD_TYPES);

/**
 * Why a picked file cannot be uploaded as a photo, or `null` when it can. The browser's file type
 * comes from the name, so this only spares a pointless upload: the backend checks the bytes.
 */
export function checkPhoto(file: File): string | null {
  if (!acceptedTypes.has(file.type)) return PHOTO_TYPE_MESSAGE;
  if (file.size > IMAGE_UPLOAD_MAX_BYTES) return PHOTO_TOO_LARGE_MESSAGE;
  return null;
}

/** A form's photo field: empty (`null`) until a file is chosen; valid only for a file `checkPhoto` accepts. */
export const photoSchema = z
  .custom<File | null>((value) => value === null || value instanceof File)
  .transform((photo, context) => {
    const problem = photo === null ? PHOTO_MISSING_MESSAGE : checkPhoto(photo);
    if (photo === null || problem !== null) {
      context.addIssue({ code: 'custom', message: problem ?? PHOTO_MISSING_MESSAGE });
      return z.NEVER;
    }
    return photo;
  });

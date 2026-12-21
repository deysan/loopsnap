import { IMAGE_UPLOAD_MAX_BYTES } from '@repo/trpc/schemas/media';
import type { Options } from 'multer';

/**
 * Multer stops reading the request as soon as one of these is passed. The file limit (5 MiB, the
 * course's) is shared with the web app, which checks a picked file before sending it. A few small
 * text fields are allowed, so a form that also sends, say, a caption still gets a clear answer
 * about its file instead of "too many fields".
 */
export const uploadLimits = {
  fileSize: IMAGE_UPLOAD_MAX_BYTES,
  files: 1,
  fields: 5,
  fieldSize: 1024,
  parts: 6,
} satisfies Options['limits'];

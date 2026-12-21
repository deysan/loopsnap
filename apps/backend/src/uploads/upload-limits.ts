import type { Options } from 'multer';

/** The form field that carries the file, as the course and the acceptance scenarios name it. */
export const UPLOAD_FIELD = 'image';

/** Largest file we read: 5 MiB, the course's limit. */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/**
 * Multer stops reading the request as soon as one of these is passed. A few small text fields
 * are allowed, so a form that also sends, say, a caption still gets a clear answer about its
 * file instead of "too many fields".
 */
export const uploadLimits = {
  fileSize: MAX_UPLOAD_BYTES,
  files: 1,
  fields: 5,
  fieldSize: 1024,
  parts: 6,
} satisfies Options['limits'];

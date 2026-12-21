import { z } from 'zod';

/**
 * Storage key of an uploaded image, as the upload endpoint (T-6.4) returns it: a bare file name
 * such as `0193b6a0-….webp`. No folders, no `..`, no URL and no upper case, so a client cannot
 * point a post at a path or a file outside our storage.
 */
export const imageKeySchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}\.(avif|gif|jpg|png|webp)$/, 'Invalid image');

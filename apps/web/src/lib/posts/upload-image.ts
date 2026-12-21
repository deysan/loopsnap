import { IMAGE_UPLOAD_FIELD, uploadedImageSchema, type UploadedImage } from '@repo/trpc/schemas';
import { z } from 'zod';

import { PHOTO_TOO_LARGE_MESSAGE } from './schemas';

const UPLOAD_PATH = '/api/upload/image';

export const UPLOAD_FAILED_MESSAGE = 'The photo could not be uploaded. Please try again.';
export const UPLOAD_OFFLINE_MESSAGE =
  'Could not reach the server. Check your connection and try again.';
export const SESSION_ENDED_MESSAGE = 'Your session has ended. Sign in again to share a photo.';

/** Nest's JSON error body (`HttpException`): one message, or a list from validation. */
const errorBodySchema = z.object({
  message: z.union([z.string().min(1), z.array(z.string()).min(1)]),
});

/** The upload failed. `message` is ready to show to the user. */
export class UploadImageError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'UploadImageError';
    this.status = status;
  }
}

/**
 * Sends one photo to the backend (`POST /api/upload/image`, `multipart/form-data`) and returns its
 * storage key and address. The request goes to this app's origin and the Next.js rewrite forwards
 * it, so the session cookie and the `Origin` header the backend checks come with it.
 *
 * Rejects with an `UploadImageError` whose message explains the failure.
 */
export async function uploadImage(file: File): Promise<UploadedImage> {
  const body = new FormData();
  body.append(IMAGE_UPLOAD_FIELD, file);

  let response: Response;
  try {
    // No Content-Type header: the browser writes it with the multipart boundary.
    response = await fetch(UPLOAD_PATH, { method: 'POST', body });
  } catch {
    throw new UploadImageError(UPLOAD_OFFLINE_MESSAGE);
  }

  const json: unknown = await response.json().catch(() => undefined);
  if (!response.ok)
    throw new UploadImageError(errorMessage(response.status, json), response.status);

  const image = uploadedImageSchema.safeParse(json);
  if (!image.success) throw new UploadImageError(UPLOAD_FAILED_MESSAGE, response.status);
  return image.data;
}

/**
 * What to tell the user about a refused upload. Our own 400 messages explain the file ("not a
 * supported image", "too large"), so they are shown as they are; other statuses get our wording.
 */
function errorMessage(status: number, json: unknown): string {
  if (status === 413) return PHOTO_TOO_LARGE_MESSAGE;
  if (status === 401) return SESSION_ENDED_MESSAGE;
  if (status === 400) {
    const body = errorBodySchema.safeParse(json);
    if (body.success) {
      const { message } = body.data;
      return typeof message === 'string' ? message : (message[0] ?? UPLOAD_FAILED_MESSAGE);
    }
  }
  return UPLOAD_FAILED_MESSAGE;
}

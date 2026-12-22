import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OFFLINE_MESSAGE, SESSION_ENDED_MESSAGE } from '@/lib/api-messages';

import { PHOTO_TOO_LARGE_MESSAGE } from './schemas';
import { UPLOAD_FAILED_MESSAGE, UploadImageError, uploadImage } from './upload-image';

const KEY = '0193b6a0-7c1e-4000-8000-1a2b3c4d5e6f.webp';
const photo = new File([new Uint8Array([1, 2, 3])], 'photo.png', { type: 'image/png' });
const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function failure(): Promise<UploadImageError> {
  const error: unknown = await uploadImage(photo).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(UploadImageError);
  return error as UploadImageError;
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('uploadImage', () => {
  it('posts the photo as form data under "image" and returns the stored key and address', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { key: KEY, url: `/api/uploads/${KEY}` }));

    await expect(uploadImage(photo)).resolves.toEqual({ key: KEY, url: `/api/uploads/${KEY}` });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0] ?? [];
    expect(path).toBe('/api/upload/image');
    expect(init?.method).toBe('POST');
    // The browser must write the multipart Content-Type with its boundary.
    expect(init?.headers).toBeUndefined();
    const body = init?.body;
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get('image')).toBe(photo);
  });

  it("shows the backend's message for a refused file", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, {
        statusCode: 400,
        message: 'The file is not a supported image (JPEG, PNG, WebP or GIF)',
        error: 'Bad Request',
      }),
    );
    const error = await failure();
    expect(error.message).toBe('The file is not a supported image (JPEG, PNG, WebP or GIF)');
    expect(error.status).toBe(400);
  });

  it('shows the first message when the backend sends a list', async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { message: ['First problem', 'Second'] }));
    expect((await failure()).message).toBe('First problem');
  });

  it('says the photo is too large for a 413', async () => {
    fetchMock.mockResolvedValue(jsonResponse(413, { message: 'File too large' }));
    expect((await failure()).message).toBe(PHOTO_TOO_LARGE_MESSAGE);
  });

  it('asks to sign in again for a 401', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { message: 'Unauthorized' }));
    expect((await failure()).message).toBe(SESSION_ENDED_MESSAGE);
  });

  it.each([
    ['a server error with a non-JSON body', new Response('<html>oops</html>', { status: 502 })],
    ['a 500 with a message', jsonResponse(500, { message: 'Internal server error' })],
    ['a 400 without a message', jsonResponse(400, { error: 'Bad Request' })],
    ['a success with an unexpected body', jsonResponse(201, { key: '../etc/passwd', url: '/x' })],
  ])('gives a generic message for %s', async (_name, response) => {
    fetchMock.mockResolvedValue(response);
    expect((await failure()).message).toBe(UPLOAD_FAILED_MESSAGE);
  });

  it('says the server could not be reached when the request fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const error = await failure();
    expect(error.message).toBe(OFFLINE_MESSAGE);
    expect(error.status).toBeUndefined();
  });
});

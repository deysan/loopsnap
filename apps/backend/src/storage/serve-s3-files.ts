import { pipeline } from 'node:stream/promises';

import {
  type GetObjectCommandOutput,
  type HeadObjectCommandOutput,
  NoSuchKey,
  NotFound,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { Logger } from '@nestjs/common';
import type { Request, RequestHandler, Response } from 'express';

import { CACHE_FOR_GOOD, type S3StorageProvider } from './s3-storage.provider.js';

/** How long S3 may take until it starts to answer. */
const ANSWER_LIMIT_MS = 10_000;

/** Every key we make looks like this. Anything else is no file of ours, and S3 is not asked. */
const SERVED_KEY = /^[a-zA-Z0-9][\w.-]{0,127}$/;
/** One range. For anything else the whole file is a correct answer. */
const ONE_RANGE = /^bytes=(\d+-\d*|-\d+)$/;
const ONE_ETAG = /^(?:W\/)?("[^"]*")$/;

const logger = new Logger('S3Files');

/**
 * Sends the files of the private bucket to browsers, as `useStaticAssets` does for the local folder:
 * before Nest's router, so without a session, and an unknown key goes on to Nest's JSON 404. The
 * bytes flow through; a file is never in memory as a whole.
 *
 * `If-Range` is ignored: it asks whether the file is still the same, and ours never change.
 */
export function serveS3Files(
  storage: S3StorageProvider,
  limitMs = ANSWER_LIMIT_MS,
): RequestHandler {
  return (req, res, next) => {
    const key = req.path.slice(1);
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !SERVED_KEY.test(key)) {
      next();
      return;
    }
    void sendFile(storage, key, req, res, limitMs).then((isFound) => {
      if (!isFound) next();
    });
  };
}

/** Why a request to S3 was ended. */
const LEFT = new Error('The browser left');
const SLOW = new Error('S3 did not answer in time');

/** Answers, or returns false when there is no such file. Never rejects. */
async function sendFile(
  storage: S3StorageProvider,
  key: string,
  req: Request,
  res: Response,
  limitMs: number,
): Promise<boolean> {
  const request = new AbortController();
  const { signal } = request;
  // When the browser leaves, S3 need not send the rest.
  const onClose = () => request.abort(LEFT);
  res.once('close', onClose);
  const timer = setTimeout(() => request.abort(SLOW), limitMs);
  const ifNoneMatch = ONE_ETAG.exec(req.get('if-none-match') ?? '')?.[1];
  // `pipeline` closes the answer when S3 fails, which looks as if the browser had left.
  let isBroken = false;

  try {
    if (req.method === 'HEAD') {
      setHeaders(res, await storage.describe(key, { ifNoneMatch, signal }));
      res.status(200).end();
      return true;
    }
    const range = req.get('range');
    const file = await storage.open(key, {
      range: range !== undefined && ONE_RANGE.test(range) ? range : undefined,
      ifNoneMatch,
      signal,
    });
    // Only the start of the answer has this limit. A slow phone may take longer for the rest.
    clearTimeout(timer);
    file.Body.once('error', () => (isBroken = !signal.aborted));
    setHeaders(res, file);
    res.status(file.ContentRange === undefined ? 200 : 206);
    await pipeline(file.Body, res);
    return true;
  } catch (error) {
    // Browsers leave all the time, and then nobody waits for an answer.
    if (!isBroken && signal.reason === LEFT) return true;
    if (isBroken) {
      // Part of the file may be on its way. The browser sees a cut connection and can try again.
      logger.error(`S3 stopped in the middle of ${key}`);
      return true;
    }
    return answerError(error, key, ifNoneMatch, res);
  } finally {
    clearTimeout(timer);
    res.off('close', onClose);
  }
}

function setHeaders(res: Response, file: GetObjectCommandOutput | HeadObjectCommandOutput): void {
  const headers = {
    'Content-Type': file.ContentType,
    'Content-Length': file.ContentLength,
    'Content-Range': 'ContentRange' in file ? file.ContentRange : undefined,
    ETag: file.ETag,
    'Last-Modified': file.LastModified?.toUTCString(),
  };
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined) res.setHeader(name, value);
  }
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', CACHE_FOR_GOOD);
  // The type is the one we stored; never let a browser guess.
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function answerError(
  error: unknown,
  key: string,
  etag: string | undefined,
  res: Response,
): boolean {
  // By name: a missing bucket is a 404, too, but that is our mistake.
  if (error instanceof NoSuchKey || error instanceof NotFound) return false;

  const status = error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;
  if (status === 304) {
    if (etag !== undefined) res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', CACHE_FOR_GOOD);
    res.status(304).end();
    return true;
  }
  res.setHeader('Cache-Control', 'no-store');
  if (status === 416) {
    res.status(416).end();
    return true;
  }

  // Only the kind of the error: its message can name the bucket and the role.
  const name = error instanceof Error ? error.name : 'unknown error';
  logger.error(`Could not send ${key} from S3: ${name} (${status ?? 'no status'})`);
  res.status(502).json({ statusCode: 502, message: 'The file could not be loaded' });
  return true;
}

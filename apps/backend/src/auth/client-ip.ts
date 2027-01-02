import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { CLIENT_IP_HEADER, PROXY_SECRET_HEADER } from '@repo/trpc/proxy-headers';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';

import type { Env } from '../config/env.js';
import { AUTH_BASE_PATH } from './auth.config.js';
import { type UntrustedReason, UntrustedRequests } from './untrusted-requests.js';

// The check that Better Auth makes, so an address that passes here is not dropped there.
const ipSchema = z.union([z.ipv4(), z.ipv6()]);

/**
 * Lets the client IP that the web app sends count only when the secret of the web app comes with it
 * (T-13.9). Better Auth limits sign-in attempts for each IP, and anybody can reach the API past the web app
 * and invent one. An untrusted request goes on without an IP.
 *
 * Call it before anything that reads or logs headers: both are taken off the request here.
 *
 * @throws Error in production without `PROXY_SECRET`. Not in `envSchema`, which the worker reads, too.
 */
export function checkClientIp(app: NestExpressApplication): void {
  const config = app.get(ConfigService<Env, true>);
  const secret = config.get('PROXY_SECRET', { infer: true });
  const previous = config.get('PROXY_SECRET_PREVIOUS', { infer: true });
  if (secret === undefined && config.get('NODE_ENV', { infer: true }) === 'production') {
    throw new Error(
      'PROXY_SECRET is required in production: the API needs it to recognise the web app',
    );
  }
  const accepted =
    secret === undefined ? [] : [secret, previous].filter((one) => one !== undefined);
  const digests = accepted.map(sha256);
  // Without a secret, in development, every request is untrusted, and that is fine.
  const untrusted =
    secret === undefined ? undefined : new UntrustedRequests(new Logger('ClientIp'));

  app.use((request: Request, _response: Response, next: NextFunction) => {
    const result = trustedIp(takeHeaders(request), digests);
    if ('ip' in result) request.headers[CLIENT_IP_HEADER] = result.ip;
    else if (isAuthPath(request.path)) untrusted?.add(result.reason);
    next();
  });
}

interface SentHeaders {
  secrets: string[];
  ips: string[];
}

/** Takes both headers off the request, everywhere Node keeps them. */
function takeHeaders(request: IncomingMessage): SentHeaders {
  // Not `headers`: there Node joins a header that was sent twice into one text.
  const { headers, headersDistinct, rawHeaders } = request;
  const sent = {
    secrets: headersDistinct[PROXY_SECRET_HEADER] ?? [],
    ips: headersDistinct[CLIENT_IP_HEADER] ?? [],
  };
  for (const name of [PROXY_SECRET_HEADER, CLIENT_IP_HEADER]) {
    delete headers[name];
    delete headersDistinct[name];
  }
  // Names and values take turns in it.
  const isOurs = (name = '') =>
    [PROXY_SECRET_HEADER, CLIENT_IP_HEADER].includes(name.toLowerCase());
  request.rawHeaders = rawHeaders.filter((_, index) => !isOurs(rawHeaders[index - (index % 2)]));
  return sent;
}

function trustedIp(
  { secrets, ips }: SentHeaders,
  accepted: Buffer[],
): { ip: string } | { reason: UntrustedReason } {
  const [secret] = secrets;
  if (secrets.length > 1) return { reason: 'repeated' };
  if (!secret) return { reason: 'missing' };
  // Hashes have one length, which `timingSafeEqual` needs, and the time tells nothing about the secret.
  const digest = sha256(secret);
  if (!accepted.some((one) => timingSafeEqual(one, digest))) return { reason: 'wrong' };
  const ip = ipSchema.safeParse(ips.length === 1 ? ips[0] : undefined);
  return ip.success ? { ip: ip.data } : { reason: 'noIp' };
}

const sha256 = (text: string) => createHash('sha256').update(text).digest();

const isAuthPath = (path: string) =>
  path === AUTH_BASE_PATH || path.startsWith(`${AUTH_BASE_PATH}/`);

import { HttpException, Injectable } from '@nestjs/common';
import { TRPCError, type TRPC_ERROR_CODE_KEY } from '@trpc/server';
import type { MiddlewareOptions, MiddlewareResponse, TRPCMiddleware } from 'nestjs-trpc';

/** The tRPC code for each client-error status tRPC knows; any other 4xx becomes `BAD_REQUEST`. */
const CODE_BY_STATUS: Readonly<Partial<Record<number, TRPC_ERROR_CODE_KEY>>> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  402: 'PAYMENT_REQUIRED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_SUPPORTED',
  408: 'TIMEOUT',
  409: 'CONFLICT',
  412: 'PRECONDITION_FAILED',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'UNPROCESSABLE_CONTENT',
  428: 'PRECONDITION_REQUIRED',
  429: 'TOO_MANY_REQUESTS',
};

/**
 * The tRPC code for a client-error HTTP status, or `undefined` for anything that is not a 4xx:
 * a server error keeps tRPC's `INTERNAL_SERVER_ERROR` and its generic message.
 */
export function trpcCodeForStatus(status: number): TRPC_ERROR_CODE_KEY | undefined {
  if (!Number.isInteger(status) || status < 400 || status > 499) return undefined;
  return CODE_BY_STATUS[status] ?? 'BAD_REQUEST';
}

/**
 * tRPC wraps a foreign error in a `TRPCError` whose `cause` is the original. Checked by name, as
 * tRPC itself does: `nestjs-trpc` loads the CommonJS build of `@trpc/server` and this file the ESM
 * build, so `instanceof TRPCError` is false for the errors tRPC creates.
 */
function isTrpcError(error: unknown): error is Error & { cause?: unknown } {
  return error instanceof Error && error.name === 'TRPCError';
}

/**
 * Gives a Nest `HttpException` thrown inside a procedure its real meaning on tRPC (ADR 0005).
 * tRPC knows only `TRPCError`: anything else, such as `NotFoundException` from a service shared
 * with a controller, would reach the client as a 500. A 4xx exception becomes the matching
 * `TRPCError`, with its message, which services write for the user; everything else passes
 * through unchanged.
 */
@Injectable()
export class HttpExceptionMiddleware implements TRPCMiddleware {
  async use({ next }: MiddlewareOptions): MiddlewareResponse {
    const result = await next();
    if (result.ok) return result;
    const cause = isTrpcError(result.error) ? result.error.cause : result.error;
    if (!(cause instanceof HttpException)) return result;
    const code = trpcCodeForStatus(cause.getStatus());
    if (!code) return result;
    throw new TRPCError({ code, message: cause.message, cause });
  }
}

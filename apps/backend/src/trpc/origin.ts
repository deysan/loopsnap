import type { IncomingMessage } from 'node:http';

import { TRPCError } from '@trpc/server';

import { isTrustedOrigin } from '../common/trusted-origin.js';

/**
 * The origin rule of `isTrustedOrigin` for tRPC, where only a `TRPCError` keeps its status.
 *
 * @throws TRPCError FORBIDDEN (HTTP 403) for an untrusted request.
 */
export function assertTrustedOrigin(
  req: Pick<IncomingMessage, 'method' | 'headers'>,
  uiUrl: string,
): void {
  if (!isTrustedOrigin(req, uiUrl)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Untrusted origin' });
  }
}

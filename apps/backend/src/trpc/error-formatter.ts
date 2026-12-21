import type { TRPCDefaultErrorShape } from '@trpc/server';

/** What the client sees instead of the message of an unexpected error. */
export const INTERNAL_ERROR_MESSAGE = 'Something went wrong. Please try again.';

/**
 * tRPC sends a thrown error's own message to the client, also for unexpected errors (a bare
 * `Error`, a database failure), which can reveal internals. Client errors keep their message:
 * procedures write those for the user. The original goes to the server log (TrpcErrorLogger).
 */
export function formatTrpcError({
  shape,
}: {
  shape: TRPCDefaultErrorShape;
}): TRPCDefaultErrorShape {
  if (shape.data.code !== 'INTERNAL_SERVER_ERROR') return shape;
  return { ...shape, message: INTERNAL_ERROR_MESSAGE };
}

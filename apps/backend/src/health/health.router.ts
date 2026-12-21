import { Query, Router } from 'nestjs-trpc';
import { z } from 'zod';

const pingOutput = z.object({ ok: z.literal(true) });

/**
 * Public, like `GET /api/health`: tells a client that the tRPC endpoint is reachable (the web
 * app's tRPC link checks it in T-6.6). It touches nothing, so it answers even with the database
 * down; `GET /api/health` is the check for the database.
 */
@Router({ alias: 'health' })
export class HealthRouter {
  @Query({ output: pingOutput })
  ping(): z.infer<typeof pingOutput> {
    return { ok: true };
  }
}

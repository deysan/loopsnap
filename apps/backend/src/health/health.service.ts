import { Injectable, NotImplementedException } from '@nestjs/common';

/** How long `GET /api/health` waits for the database before it reports it as down. */
export const HEALTH_TIMEOUT_MS = 2_000;

/** Body of `GET /api/health` with status 200. */
export interface HealthStatus {
  status: 'ok';
  database: 'up';
}

/** Body of `GET /api/health` with status 503 (`ServiceUnavailableException`). */
export interface HealthDownStatus {
  status: 'error';
  database: 'down';
}

@Injectable()
export class HealthService {
  // TODO(human): inject the Drizzle instance (`@Inject(DATABASE)`), run `select 1` within
  // HEALTH_TIMEOUT_MS (`withTimeout`), return `{ status: 'ok', database: 'up' }`; on any error
  // log a warning (message only) and throw ServiceUnavailableException with a HealthDownStatus.
  // See "For the human" in docs/tickets/T-2.3.md.
  check(): Promise<HealthStatus> {
    return Promise.reject(new NotImplementedException('TODO(human): HealthService.check'));
  }
}

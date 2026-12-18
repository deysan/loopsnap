import { Injectable } from '@nestjs/common';

/** Body of `GET /api/health`. T-2.3 adds the database state. */
export interface HealthStatus {
  status: 'ok';
}

@Injectable()
export class HealthService {
  check(): HealthStatus {
    return { status: 'ok' };
  }
}

import { NotImplementedException } from '@nestjs/common';

/** Body of `GET /api/health`. T-2.3 adds the database state. */
export interface HealthStatus {
  status: 'ok';
}

// TODO(human): make this class injectable, so Nest can create it and pass it to the controller.
export class HealthService {
  check(): HealthStatus {
    // TODO(human): report that the service is up.
    throw new NotImplementedException();
  }
}

import { NotImplementedException } from '@nestjs/common';

import type { HealthStatus } from './health.service.js';

// TODO(human): mark this class as a controller for the `health` path (the global `api` prefix is added in app.setup.ts).
// TODO(human): ask Nest for a HealthService through the constructor (import it as a value, not `import type`).
export class HealthController {
  // TODO(human): answer GET requests and return what the service reports.
  check(): HealthStatus {
    throw new NotImplementedException();
  }
}

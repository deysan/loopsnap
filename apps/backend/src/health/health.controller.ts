import { Controller, Get } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';

import { HealthService, type HealthStatus } from './health.service.js';

/**
 * Public: load balancers and uptime checks call it without a session. The global guard still
 * reads a session cookie if one is sent (a database lookup), so with the database down a
 * request with a valid cookie gets 500 from the guard instead of 503; checks send no cookie.
 */
@AllowAnonymous()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  check(): Promise<HealthStatus> {
    return this.healthService.check();
  }
}

import { Module } from '@nestjs/common';

import { HealthController } from './health.controller.js';
import { HealthRouter } from './health.router.js';
import { HealthService } from './health.service.js';

@Module({
  controllers: [HealthController],
  providers: [HealthService, HealthRouter],
})
export class HealthModule {}

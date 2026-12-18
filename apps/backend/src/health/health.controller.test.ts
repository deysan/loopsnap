import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { HealthController } from './health.controller.js';
import { HealthModule } from './health.module.js';
import { HealthService, type HealthStatus } from './health.service.js';

describe('HealthController', () => {
  it('returns what the injected HealthService reports', async () => {
    // A stub in place of the real service proves the controller gets it through DI,
    // which also needs decorator metadata to work under Vitest.
    const reported: HealthStatus = { status: 'ok' };
    const moduleRef = await Test.createTestingModule({ imports: [HealthModule] })
      .overrideProvider(HealthService)
      .useValue({ check: () => reported })
      .compile();

    expect(moduleRef.get(HealthController).check()).toBe(reported);
  });
});

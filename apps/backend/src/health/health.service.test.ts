import { describe, expect, it } from 'vitest';

import { HealthService } from './health.service.js';

describe('HealthService', () => {
  it('reports that the service is up', () => {
    expect(new HealthService().check()).toEqual({ status: 'ok' });
  });
});

import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { DATABASE } from '../database/database.tokens.js';
import { HEALTH_TIMEOUT_MS, type HealthDownStatus, HealthService } from './health.service.js';

const DOWN: HealthDownStatus = { status: 'error', database: 'down' };

/** HealthService built through DI with a stub in place of the Drizzle instance. */
async function serviceWith(execute: () => Promise<unknown>): Promise<HealthService> {
  const moduleRef = await Test.createTestingModule({
    providers: [HealthService, { provide: DATABASE, useValue: { execute: vi.fn(execute) } }],
  }).compile();
  return moduleRef.get(HealthService);
}

async function expectDown(result: Promise<unknown>): Promise<void> {
  const error: unknown = await result.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(ServiceUnavailableException);
  const exception = error as ServiceUnavailableException;
  expect(exception.getStatus()).toBe(503);
  expect(exception.getResponse()).toEqual(DOWN);
}

describe('HealthService', () => {
  let warn: MockInstance<Logger['warn']>;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reports the service and the database as up when the database answers', async () => {
    const service = await serviceWith(() => Promise.resolve({ rows: [{ '?column?': 1 }] }));

    await expect(service.check()).resolves.toEqual({ status: 'ok', database: 'up' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('answers 503 and logs the reason when the query fails', async () => {
    const service = await serviceWith(() => Promise.reject(new Error('connect ECONNREFUSED')));

    await expectDown(service.check());
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toContain('ECONNREFUSED');
  });

  it('answers 503 once the timeout passes when the database does not answer', async () => {
    vi.useFakeTimers();
    const service = await serviceWith(() => new Promise<never>(() => undefined));

    const result = service.check();
    const assertion = expectDown(result);
    await vi.advanceTimersByTimeAsync(HEALTH_TIMEOUT_MS);

    await assertion;
  });
});

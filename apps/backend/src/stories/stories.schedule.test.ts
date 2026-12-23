import { ScheduleModule } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DATABASE } from '../database/database.tokens.js';
import { STORAGE_PROVIDER } from '../storage/storage.provider.js';
import { StoriesCleanup } from './stories.cleanup.js';

const MINUTE = 60 * 1000;

describe('the schedule of StoriesCleanup', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-23T10:30:00.000Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs every hour, and stops with the app', async () => {
    // The real method, on a database without stories: a spy in its place would lose the schedule,
    // which `@Cron` keeps on the method itself.
    const run = vi.fn(() => ({ from: () => ({ where: () => Promise.resolve([]) }) }));
    const moduleRef = await Test.createTestingModule({
      imports: [ScheduleModule.forRoot()],
      providers: [
        StoriesCleanup,
        { provide: DATABASE, useValue: { selectDistinct: run } },
        { provide: STORAGE_PROVIDER, useValue: {} },
      ],
    }).compile();
    const app = await moduleRef.createNestApplication({ logger: false }).init();

    await vi.advanceTimersByTimeAsync(29 * MINUTE);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120 * MINUTE);
    expect(run).toHaveBeenCalledTimes(3);

    await app.close();
    await vi.advanceTimersByTimeAsync(120 * MINUTE);
    expect(run).toHaveBeenCalledTimes(3);
  });
});

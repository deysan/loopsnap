import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, it } from 'vitest';

import { REQUEST_TIMEOUT_MS } from '../providers/fal-animation.provider.js';
import { STOP_TIMEOUT_MS } from './animation-worker.js';
import { LATE_CANCEL_MS } from './loop-runner.js';

/** The longest `stopTimeout` of a task on Fargate. */
const HOST_MS = 120_000;
const COMPOSE = resolve(import.meta.dirname, '../../../../../docker-compose.yml');

it('can end a paid request and cancel it before the host kills the worker', () => {
  expect(STOP_TIMEOUT_MS).toBeGreaterThanOrEqual(REQUEST_TIMEOUT_MS + LATE_CANCEL_MS + 10_000);
  // For pg-boss to put unfinished jobs back, and to close the database.
  expect(HOST_MS - STOP_TIMEOUT_MS).toBeGreaterThanOrEqual(10_000);
});

it('gets the same time from Docker Compose', () => {
  expect(readFileSync(COMPOSE, 'utf8')).toContain(`stop_grace_period: ${HOST_MS / 1000}s`);
});

// The second entry point: makes the loops of Motion, outside the API, so that a long one never slows it
// down (docs/adr/0012-job-queue.md).
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { describeError } from './database/describe-error.js';
import { WorkerModule } from './worker.module.js';

const logger = new Logger('Worker');

try {
  // No HTTP: nothing reaches it from outside.
  const app = await NestFactory.createApplicationContext(WorkerModule, { abortOnError: false });
  app.enableShutdownHooks();
  logger.log('Worker ready');
} catch (error) {
  logger.error(`Startup failed: ${describeError(error)}`);
  process.exitCode = 1;
}

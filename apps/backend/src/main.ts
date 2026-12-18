import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import type { Env } from './config/env.js';

const logger = new Logger('Bootstrap');

try {
  // abortOnError: false makes a failed start throw here instead of calling process.abort().
  const app = configureApp(await NestFactory.create(AppModule, { abortOnError: false }));
  const port = app.get(ConfigService<Env, true>).get('PORT', { infer: true });
  await app.listen(port);
  logger.log(`Backend ready on http://localhost:${port}/api`);
} catch (error) {
  // Nest has already logged the error with a short stack; this adds one summary line and a
  // clean exit code instead of process.abort(). Config errors name the variable and never
  // contain its value (@nestjs/config redacts it).
  logger.error(`Startup failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { configModuleOptions } from './config/env.js';
import { HealthModule } from './health/health.module.js';

@Module({
  imports: [ConfigModule.forRoot(configModuleOptions), HealthModule],
})
export class AppModule {}

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';

import { AnimationsModule } from './animations/animations.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CommentsModule } from './comments/comments.module.js';
import { configModuleOptions } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { PostsModule } from './posts/posts.module.js';
import { StoriesModule } from './stories/stories.module.js';
import { TrpcModule } from './trpc/trpc.module.js';
import { UploadsModule } from './uploads/uploads.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot(configModuleOptions),
    ScheduleModule.forRoot(),
    DatabaseModule,
    AnimationsModule,
    AuthModule,
    CommentsModule,
    HealthModule,
    PostsModule,
    StoriesModule,
    TrpcModule,
    UploadsModule,
    UsersModule,
  ],
})
export class AppModule {}

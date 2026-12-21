import { Module } from '@nestjs/common';

import { PostsRouter } from './posts.router.js';
import { PostsService } from './posts.service.js';

/**
 * Posts: the `posts.*` tRPC procedures and the service behind them. The database comes from the
 * global `DatabaseModule`, so nothing is imported here.
 */
@Module({
  providers: [PostsService, PostsRouter],
  exports: [PostsService],
})
export class PostsModule {}

import { Module } from '@nestjs/common';

import { StorageModule } from '../storage/storage.module.js';
import { PostsRouter } from './posts.router.js';
import { PostsService } from './posts.service.js';

/**
 * Posts: the `posts.*` tRPC procedures and the service behind them. The database comes from the
 * global `DatabaseModule`; storage turns image keys into addresses.
 */
@Module({
  imports: [StorageModule],
  providers: [PostsService, PostsRouter],
  exports: [PostsService],
})
export class PostsModule {}

import { Module } from '@nestjs/common';

import { StorageModule } from '../storage/storage.module.js';
import { StoriesCleanup } from './stories.cleanup.js';
import { StoriesRouter } from './stories.router.js';
import { StoriesService } from './stories.service.js';

/** Stories: the `stories.*` tRPC procedures, the service behind them and the scheduled cleanup. */
@Module({
  imports: [StorageModule],
  providers: [StoriesCleanup, StoriesService, StoriesRouter],
})
export class StoriesModule {}

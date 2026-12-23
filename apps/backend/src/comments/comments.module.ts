import { Module } from '@nestjs/common';

import { StorageModule } from '../storage/storage.module.js';
import { CommentsRouter } from './comments.router.js';
import { CommentsService } from './comments.service.js';

/** Comments: the `comments.*` tRPC procedures and the service behind them. */
@Module({
  imports: [StorageModule],
  providers: [CommentsService, CommentsRouter],
})
export class CommentsModule {}

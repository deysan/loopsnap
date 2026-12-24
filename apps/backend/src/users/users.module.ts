import { Module } from '@nestjs/common';

import { StorageModule } from '../storage/storage.module.js';
import { UsersRouter } from './users.router.js';
import { UsersService } from './users.service.js';

/** Profiles and who follows whom: the `users.*` tRPC procedures and the service behind them. */
@Module({
  imports: [StorageModule],
  providers: [UsersService, UsersRouter],
})
export class UsersModule {}

import { Controller, Get, Inject } from '@nestjs/common';
import type { Me } from '@repo/trpc/schemas';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';

import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import { toMe } from './me.js';

/** The signed-in user. Private like every route: the global auth guard answers 401 first. */
@Controller('me')
export class MeController {
  constructor(@Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider) {}

  @Get()
  me(@Session() session: UserSession): Me {
    return toMe(session.user, this.storage);
  }
}

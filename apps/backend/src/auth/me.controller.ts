import { Controller, Get } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';

import { type Me, toMe } from './me.js';

/** The signed-in user. Private like every route: the global auth guard answers 401 first. */
@Controller('me')
export class MeController {
  @Get()
  me(@Session() session: UserSession): Me {
    return toMe(session.user);
  }
}

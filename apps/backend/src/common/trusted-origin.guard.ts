import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

import type { Env } from '../config/env.js';
import { isTrustedOrigin } from './trusted-origin.js';

/**
 * Refuses a state-changing request whose `Origin` is not the web app (CSRF, see
 * `isTrustedOrigin`). Put it on every Nest route that changes state; it runs after the global
 * auth guard, so a request without a session still gets 401 first.
 */
@Injectable()
export class TrustedOriginGuard implements CanActivate {
  private readonly uiUrl: string;

  constructor(config: ConfigService<Env, true>) {
    this.uiUrl = config.get('UI_URL', { infer: true });
  }

  canActivate(context: ExecutionContext): boolean {
    if (isTrustedOrigin(context.switchToHttp().getRequest<Request>(), this.uiUrl)) return true;
    throw new ForbiddenException('Untrusted origin');
  }
}

import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { parseCookies } from './cookie.util';
import { AuthenticatedContext, SessionService } from './session.service';

export interface AuthenticatedRequest extends Request {
  auth?: AuthenticatedContext;
}

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly sessionService: SessionService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[this.env.SESSION_COOKIE_NAME];

    if (!rawToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const auth = await this.sessionService.validateSession(rawToken);
    if (!auth) {
      throw new UnauthorizedException('Invalid or expired session');
    }

    req.auth = auth;
    return true;
  }
}

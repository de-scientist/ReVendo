import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { parseCookies } from './cookie.util';
import { CsrfService } from './csrf.service';

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly csrfService: CsrfService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const refererHeader = typeof req.headers.referer === 'string' ? req.headers.referer : undefined;

    if (!this.csrfService.isAllowedOrigin(originHeader, refererHeader)) {
      throw new ForbiddenException('Untrusted request origin');
    }

    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[this.env.CSRF_COOKIE_NAME];
    const headerRaw = req.headers['x-csrf-token'];
    const headerToken = typeof headerRaw === 'string' ? headerRaw.trim() : undefined;

    if (!this.csrfService.verifyToken(cookieToken, headerToken)) {
      throw new ForbiddenException('Invalid or missing CSRF token');
    }

    return true;
  }
}

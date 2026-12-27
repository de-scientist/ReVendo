import { ExecutionContext, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/session-auth.guard';
import type { AuthenticatedContext } from '../auth/session.service';

/**
 * Extracts the server-established `AuthenticatedContext` from the request.
 * Throws 401 Unauthorized if `SessionAuthGuard` has not populated `req.auth`.
 */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedContext => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.auth?.user) {
      throw new UnauthorizedException('Authentication required');
    }
    return req.auth;
  },
);

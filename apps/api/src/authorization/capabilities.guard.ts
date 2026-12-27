import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AccountCapability } from '@revendo/contracts';
import type { AuthenticatedRequest } from '../auth/session-auth.guard';
import { redactSensitive } from '../common/logging/redact.util';
import { REQUIRED_CAPABILITIES_KEY } from './capabilities.decorator';

/**
 * Enforces server-derived capability requirements after `SessionAuthGuard`.
 *
 * Guard order: `ThrottlerGuard` -> (`CsrfGuard`) -> `SessionAuthGuard` -> `CapabilitiesGuard`.
 * Never trusts client-supplied roles or capabilities; reads only `req.auth.user.capabilities`
 * populated by `SessionAuthGuard` from PostgreSQL.
 */
@Injectable()
export class CapabilitiesGuard implements CanActivate {
  private readonly logger = new Logger('CapabilitiesGuard');

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const auth = req.auth;

    if (!auth?.user) {
      throw new UnauthorizedException('Authentication required');
    }

    const required = this.reflector.getAllAndOverride<AccountCapability[] | undefined>(
      REQUIRED_CAPABILITIES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (required === undefined) {
      this.logger.warn(
        JSON.stringify(
          redactSensitive({
            event: 'AUTHORIZATION_POLICY_MISSING',
            userId: auth.user.id,
            method: req.method,
            path: req.path,
          }),
        ),
      );
      throw new ForbiddenException('Access denied');
    }

    if (required.length === 0) {
      return true;
    }

    const userCapabilities = auth.user.capabilities;
    const hasAll = required.every((cap) => userCapabilities.includes(cap));

    if (!hasAll) {
      this.logger.warn(
        JSON.stringify(
          redactSensitive({
            event: 'AUTHORIZATION_DENIED',
            userId: auth.user.id,
            requiredCapabilities: required,
            method: req.method,
            path: req.path,
          }),
        ),
      );
      throw new ForbiddenException('Insufficient permissions');
    }

    return true;
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type {
  AuthMessageResponse,
  CsrfTokenResponse,
  PublicUser,
  RecoveryMessageResponse,
} from '@revendo/contracts';
import type { Request, Response } from 'express';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { AuthService, RequestMetadata } from './auth.service';
import {
  buildClearCookieOptions,
  buildCsrfCookieOptions,
  buildSessionCookieOptions,
  parseCookies,
} from './cookie.util';
import { CsrfGuard } from './csrf.guard';
import { CsrfService } from './csrf.service';
import {
  LoginDto,
  PasswordResetCompleteDto,
  PasswordResetRequestDto,
  RegisterDto,
  VerificationEmailResendDto,
  VerifyEmailDto,
} from './dto/auth.dto';
import { AuthenticatedRequest, SessionAuthGuard } from './session-auth.guard';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly csrfService: CsrfService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  @Get('csrf')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  getCsrfToken(@Res({ passthrough: true }) res: Response): CsrfTokenResponse {
    const csrfToken = this.csrfService.issueToken();
    res.cookie(this.env.CSRF_COOKIE_NAME, csrfToken, buildCsrfCookieOptions(this.env));
    return { csrfToken };
  }

  @Post('register')
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  register(@Body() dto: RegisterDto, @Req() req: Request): Promise<AuthMessageResponse> {
    return this.authService.register(dto, extractMeta(req));
  }

  @Post('verify-email')
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verifyEmail(@Body() dto: VerifyEmailDto, @Req() req: Request): Promise<AuthMessageResponse> {
    return this.authService.verifyEmail(dto.token, extractMeta(req));
  }

  @Post('login')
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicUser> {
    const result = await this.authService.login(dto, extractMeta(req));
    res.cookie(
      this.env.SESSION_COOKIE_NAME,
      result.rawSessionToken,
      buildSessionCookieOptions(this.env),
    );
    return result.user;
  }

  @Post('logout')
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthMessageResponse> {
    const cookies = parseCookies(req.headers.cookie);
    const rawSessionToken = cookies[this.env.SESSION_COOKIE_NAME];
    const response = await this.authService.logout(rawSessionToken, extractMeta(req));
    res.clearCookie(this.env.SESSION_COOKIE_NAME, buildClearCookieOptions(this.env));
    return response;
  }

  @Get('me')
  @UseGuards(SessionAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getMe(@Req() req: AuthenticatedRequest): PublicUser {
    return req.auth!.user;
  }

  @Post('password-reset/request')
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  requestPasswordReset(
    @Body() dto: PasswordResetRequestDto,
    @Req() req: Request,
  ): Promise<RecoveryMessageResponse> {
    return this.authService.requestPasswordReset(dto, extractMeta(req));
  }

  @Post('password-reset/complete')
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  completePasswordReset(
    @Body() dto: PasswordResetCompleteDto,
    @Req() req: Request,
  ): Promise<RecoveryMessageResponse> {
    return this.authService.completePasswordReset(dto, extractMeta(req));
  }

  @Post('verification-email/resend')
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  resendVerificationEmail(
    @Body() dto: VerificationEmailResendDto,
    @Req() req: Request,
  ): Promise<RecoveryMessageResponse> {
    return this.authService.resendVerificationEmail(dto, extractMeta(req));
  }
}

function extractMeta(req: Request): RequestMetadata {
  const userAgentHeader = req.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  const ip = typeof req.ip === 'string' ? req.ip.slice(0, 64) : undefined;
  return { ip, userAgent };
}

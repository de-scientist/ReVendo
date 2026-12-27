import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { AccountTokenPurpose, Prisma, UserRole, UserStatus } from '@prisma/client';
import {
  AuthMessageResponse,
  PublicUser,
  normalizeEmail,
  normalizeKenyaPhone,
} from '@revendo/contracts';
import { randomBytes } from 'node:crypto';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { EmailService } from '../email/email.service';
import { IdentityService, SAFE_USER_SELECT } from '../identity/identity.service';
import { PasswordHasherService } from '../identity/password-hasher.service';
import { TokenHasherService } from '../identity/token-hasher.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import { SessionService } from './session.service';

export interface RequestMetadata {
  ip?: string;
  userAgent?: string;
}

export interface LoginResult {
  user: PublicUser;
  rawSessionToken: string;
}

const GENERIC_REGISTER_MESSAGE =
  'If the registration details are eligible, a verification email has been sent.';

const LOGIN_USER_SELECT = {
  ...SAFE_USER_SELECT,
  passwordHash: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger('AuthService');
  private dummyHashPromise: Promise<string> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly identityService: IdentityService,
    private readonly passwordHasher: PasswordHasherService,
    private readonly tokenHasher: TokenHasherService,
    private readonly sessionService: SessionService,
    private readonly emailService: EmailService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  onModuleInit(): void {
    // Pre-warm dummy Argon2id hash so unknown-email login stays constant-cost.
    void this.getDummyHash();
  }

  private getDummyHash(): Promise<string> {
    if (!this.dummyHashPromise) {
      this.dummyHashPromise = this.passwordHasher.hash(randomBytes(32).toString('hex'));
    }
    return this.dummyHashPromise;
  }

  async register(dto: RegisterDto, meta: RequestMetadata = {}): Promise<AuthMessageResponse> {
    const email = normalizeEmail(dto.email);
    const displayName = dto.displayName.trim();
    if (displayName.length < 2) {
      throw new BadRequestException('Display name must be at least 2 characters');
    }

    let phone: string | null = null;
    if (dto.phone !== undefined) {
      const normalizedPhone = normalizeKenyaPhone(dto.phone);
      if (!normalizedPhone) {
        throw new BadRequestException('Use a valid Kenyan phone number in +254 format');
      }
      phone = normalizedPhone;
    }

    const existing = await this.prisma.user.findFirst({
      where: phone ? { OR: [{ email }, { phone }] } : { email },
      select: { id: true },
    });
    if (existing) {
      return { message: GENERIC_REGISTER_MESSAGE };
    }

    const passwordHash = await this.passwordHasher.hash(dto.password);
    const verificationToken = this.tokenHasher.generateToken();
    const expiresAt = new Date(
      Date.now() + this.env.EMAIL_VERIFICATION_TTL_HOURS * 3600 * 1000,
    );

    let createdUser: { id: string; email: string; displayName: string } | null = null;
    try {
      createdUser = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email,
            phone,
            passwordHash,
            displayName,
            role: UserRole.USER,
            status: UserStatus.PENDING_VERIFICATION,
          },
          select: { id: true, email: true, displayName: true },
        });

        await tx.accountToken.create({
          data: {
            userId: user.id,
            purpose: AccountTokenPurpose.EMAIL_VERIFICATION,
            tokenHash: verificationToken.tokenHash,
            expiresAt,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            action: 'USER_REGISTERED',
            entityType: 'User',
            entityId: user.id,
            after: { status: UserStatus.PENDING_VERIFICATION, role: UserRole.USER },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });

        return user;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        // Concurrent duplicate email/phone registration: return generic non-enumerating response.
        return { message: GENERIC_REGISTER_MESSAGE };
      }
      throw error;
    }

    const baseWebOrigin = this.env.WEB_ORIGIN.replace(/\/$/, '');
    const verificationUrl = `${baseWebOrigin}/verify-email?token=${encodeURIComponent(verificationToken.rawToken)}`;

    try {
      await this.emailService.sendVerificationEmail({
        to: createdUser.email,
        displayName: createdUser.displayName,
        verificationUrl,
        expiresAt,
      });
    } catch {
      this.logger.error(`Verification email dispatch threw for userId=${createdUser.id}`);
    }

    return { message: GENERIC_REGISTER_MESSAGE };
  }

  async verifyEmail(rawToken: string, meta: RequestMetadata = {}): Promise<AuthMessageResponse> {
    const token = rawToken.trim();
    if (!token) {
      throw new BadRequestException('Invalid or expired verification token');
    }

    const tokenHash = this.tokenHasher.hashToken(token);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const record = await tx.accountToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          userId: true,
          purpose: true,
          expiresAt: true,
          consumedAt: true,
          revokedAt: true,
          user: {
            select: { id: true, status: true },
          },
        },
      });

      if (
        !record ||
        record.purpose !== AccountTokenPurpose.EMAIL_VERIFICATION ||
        record.revokedAt !== null ||
        record.consumedAt !== null ||
        record.expiresAt <= now
      ) {
        throw new BadRequestException('Invalid or expired verification token');
      }

      if (record.user.status !== UserStatus.PENDING_VERIFICATION) {
        throw new BadRequestException('Account is not eligible for verification');
      }

      const consumed = await tx.accountToken.updateMany({
        where: {
          id: record.id,
          consumedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });

      if (consumed.count !== 1) {
        throw new BadRequestException('Invalid or expired verification token');
      }

      const activated = await tx.user.updateMany({
        where: {
          id: record.userId,
          status: UserStatus.PENDING_VERIFICATION,
        },
        data: {
          status: UserStatus.ACTIVE,
          emailVerifiedAt: now,
        },
      });

      if (activated.count !== 1) {
        throw new BadRequestException('Account is not eligible for verification');
      }

      await tx.auditLog.create({
        data: {
          actorId: record.userId,
          action: 'USER_EMAIL_VERIFIED',
          entityType: 'User',
          entityId: record.userId,
          before: { status: UserStatus.PENDING_VERIFICATION },
          after: { status: UserStatus.ACTIVE },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });

    return { message: 'Email verified successfully. You may now sign in.' };
  }

  async login(dto: LoginDto, meta: RequestMetadata = {}): Promise<LoginResult> {
    const email = normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: LOGIN_USER_SELECT,
    });

    if (!user) {
      const dummyHash = await this.getDummyHash();
      await this.passwordHasher.verify(dummyHash, dto.password);
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordValid = await this.passwordHasher.verify(user.passwordHash, dto.password);
    if (!passwordValid) {
      this.logger.warn(`Failed login attempt for userId=${user.id}: invalid credentials`);
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.status !== UserStatus.ACTIVE) {
      this.logger.warn(`Rejected login for userId=${user.id} with status=${user.status}`);
      await this.prisma.auditLog
        .create({
          data: {
            actorId: user.id,
            action: 'USER_LOGIN_REJECTED',
            entityType: 'User',
            entityId: user.id,
            after: { status: user.status },
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? null,
          },
        })
        .catch(() => undefined);
      throw new UnauthorizedException('Invalid email or password');
    }

    const now = new Date();
    const { rawToken } = await this.prisma.$transaction(async (tx) => {
      const session = await this.sessionService.createSession(tx, {
        userId: user.id,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: now },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: 'USER_LOGIN_SUCCEEDED',
          entityType: 'Session',
          entityId: session.sessionId,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      return session;
    });

    const { passwordHash: _omitted, ...safeRecord } = user;
    void _omitted;
    return {
      user: this.identityService.toPublicUser(safeRecord),
      rawSessionToken: rawToken,
    };
  }

  async logout(rawSessionToken: string | undefined, meta: RequestMetadata = {}): Promise<AuthMessageResponse> {
    if (rawSessionToken) {
      await this.sessionService.revokeSessionByRawToken(rawSessionToken, 'USER_LOGOUT', meta);
    }
    return { message: 'Signed out successfully.' };
  }
}

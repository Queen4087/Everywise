import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { generateOpaqueToken, sha256Hex } from '../../common/utils/crypto.utils';
import {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto';

export interface RequestMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AuthTokensResult {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: {
    id: string;
    email: string;
    fullName: string;
    phone: string | null;
    preferredLocale: string;
    isPlatformAdmin: boolean;
  };
}

@Injectable()
export class AuthService {
  private readonly refreshDays: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) {
    this.refreshDays = this.configService.get<number>('JWT_REFRESH_EXPIRES_DAYS', 30);
  }

  async register(dto: RegisterDto, meta: RequestMeta): Promise<AuthTokensResult> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException({
        errorCode: 'AUTH_EMAIL_IN_USE',
        message: 'An account with this email address already exists.',
      });
    }

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    const user = await this.prisma.user.create({
      data: {
        email,
        phone: dto.phone?.trim() || null,
        passwordHash,
        fullName: dto.fullName.trim(),
        preferredLocale: dto.preferredLocale ?? 'en',
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        preferredLocale: true,
        isPlatformAdmin: true,
      },
    });

    await this.auditService.log({
      actorUserId: user.id,
      action: 'AUTH_REGISTER',
      entityType: 'user',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.issueSessionTokens(user, meta);
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<AuthTokensResult> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        preferredLocale: true,
        isPlatformAdmin: true,
        passwordHash: true,
        status: true,
        deletedAt: true,
      },
    });

    if (!user || user.deletedAt !== null) {
      throw new UnauthorizedException({
        errorCode: 'AUTH_INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedException({
        errorCode: 'AUTH_ACCOUNT_SUSPENDED',
        message: 'This account is suspended or inactive.',
      });
    }

    const passwordValid = await argon2.verify(user.passwordHash, dto.password);
    if (!passwordValid) {
      await this.auditService.log({
        actorUserId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException({
        errorCode: 'AUTH_INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    await this.auditService.log({
      actorUserId: user.id,
      action: 'AUTH_LOGIN',
      entityType: 'user',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.issueSessionTokens(
      {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        preferredLocale: user.preferredLocale,
        isPlatformAdmin: user.isPlatformAdmin,
      },
      meta,
    );
  }

  async refresh(rawRefreshToken: string | undefined, meta: RequestMeta): Promise<AuthTokensResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Refresh token is missing.');
    }

    const tokenHash = sha256Hex(rawRefreshToken);
    const session = await this.prisma.userSession.findFirst({
      where: { refreshTokenHash: tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
            preferredLocale: true,
            isPlatformAdmin: true,
            status: true,
            deletedAt: true,
          },
        },
      },
    });

    if (!session) {
      throw new UnauthorizedException('Invalid refresh token.');
    }

    // Replay / reuse detection: if a rotated/revoked token is presented again, revoke the entire token family
    if (session.revokedAt !== null) {
      await this.prisma.userSession.updateMany({
        where: { tokenFamilyId: session.tokenFamilyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await this.auditService.log({
        actorUserId: session.userId,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        entityType: 'user_session',
        entityId: session.id,
        afterJson: { tokenFamilyId: session.tokenFamilyId },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      throw new UnauthorizedException({
        errorCode: 'AUTH_TOKEN_REUSE_REVOKED',
        message: 'Session revoked due to refresh token reuse detection.',
      });
    }

    if (
      session.expiresAt <= new Date() ||
      session.user.status !== 'ACTIVE' ||
      session.user.deletedAt !== null
    ) {
      throw new UnauthorizedException('Refresh token expired or account inactive.');
    }

    // Rotate refresh token atomically inside the same tokenFamilyId
    const nextRefreshToken = generateOpaqueToken(32);
    const nextHash = sha256Hex(nextRefreshToken);
    const refreshExpiresAt = new Date(Date.now() + this.refreshDays * 24 * 60 * 60 * 1000);

    const newSession = await this.prisma.$transaction(async (tx) => {
      await tx.userSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });

      return tx.userSession.create({
        data: {
          userId: session.userId,
          tokenFamilyId: session.tokenFamilyId,
          refreshTokenHash: nextHash,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ? meta.userAgent.slice(0, 512) : null,
          expiresAt: refreshExpiresAt,
        },
      });
    });

    const accessToken = await this.signAccessToken(
      session.user.id,
      session.user.email,
      newSession.id,
    );

    return {
      accessToken,
      refreshToken: nextRefreshToken,
      refreshExpiresAt,
      user: {
        id: session.user.id,
        email: session.user.email,
        fullName: session.user.fullName,
        phone: session.user.phone,
        preferredLocale: session.user.preferredLocale,
        isPlatformAdmin: session.user.isPlatformAdmin,
      },
    };
  }

  async logout(rawRefreshToken: string | undefined, meta: RequestMeta): Promise<void> {
    if (!rawRefreshToken) return;
    const tokenHash = sha256Hex(rawRefreshToken);
    const session = await this.prisma.userSession.findFirst({
      where: { refreshTokenHash: tokenHash, revokedAt: null },
    });
    if (!session) return;

    await this.prisma.userSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    await this.auditService.log({
      actorUserId: session.userId,
      action: 'AUTH_LOGOUT',
      entityType: 'user_session',
      entityId: session.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  async logoutAll(userId: string, meta: RequestMeta): Promise<number> {
    const result = await this.prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.auditService.log({
      actorUserId: userId,
      action: 'AUTH_LOGOUT_ALL',
      entityType: 'user',
      entityId: userId,
      afterJson: { revokedCount: result.count },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return result.count;
  }

  async forgotPassword(dto: ForgotPasswordDto, meta: RequestMeta) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (user && user.deletedAt === null && user.status === 'ACTIVE') {
      const rawToken = generateOpaqueToken(32);
      const tokenHash = sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      await this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });

      await this.auditService.log({
        actorUserId: user.id,
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        entityType: 'user',
        entityId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }

    // Never leak whether email exists or expose raw reset tokens over HTTP.
    return {
      message:
        'If an account exists for that email, a password reset token has been generated. Note: external email delivery requires configuring an SMTP/email provider.',
      emailDeliveryConfigured: false,
    };
  }

  async resetPassword(dto: ResetPasswordDto, meta: RequestMeta): Promise<void> {
    const tokenHash = sha256Hex(dto.token);
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });

    if (!record || record.usedAt !== null || record.expiresAt <= new Date()) {
      throw new UnauthorizedException({
        errorCode: 'AUTH_INVALID_RESET_TOKEN',
        message: 'Password reset token is invalid or has expired.',
      });
    }

    const passwordHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      });
      await tx.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      });
      await tx.userSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    await this.auditService.log({
      actorUserId: record.userId,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      entityType: 'user',
      entityId: record.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  async listSessions(userId: string) {
    return this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        expiresAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeSession(userId: string, sessionId: string, meta: RequestMeta): Promise<void> {
    const session = await this.prisma.userSession.findFirst({
      where: { id: sessionId, userId },
    });
    if (!session) {
      throw new NotFoundException('Session not found.');
    }

    if (session.revokedAt === null) {
      await this.prisma.userSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      await this.auditService.log({
        actorUserId: userId,
        action: 'AUTH_SESSION_REVOKED',
        entityType: 'user_session',
        entityId: session.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        phone: true,
        fullName: true,
        preferredLocale: true,
        isPlatformAdmin: true,
        status: true,
        createdAt: true,
        memberships: {
          where: {
            status: 'ACTIVE',
            business: { deletedAt: null },
          },
          include: {
            business: {
              select: {
                id: true,
                name: true,
                businessType: true,
                baseCurrency: true,
                countryCode: true,
                timezone: true,
                fiscalYearStartMonth: true,
                isDemo: true,
                onboardingCompleted: true,
              },
            },
            role: {
              include: {
                permissions: {
                  include: { permission: { select: { code: true } } },
                },
              },
            },
            branchAccess: {
              select: { branchId: true },
            },
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    return {
      id: user.id,
      email: user.email,
      phone: user.phone,
      fullName: user.fullName,
      preferredLocale: user.preferredLocale,
      isPlatformAdmin: user.isPlatformAdmin,
      status: user.status,
      createdAt: user.createdAt,
      businesses: user.memberships.map((m) => ({
        memberId: m.id,
        business: m.business,
        role: {
          id: m.role.id,
          code: m.role.code,
          name: m.role.name,
        },
        allBranches: m.allBranches,
        allowedBranchIds: m.branchAccess.map((b) => b.branchId),
        permissions: m.role.permissions.map((rp) => rp.permission.code),
      })),
    };
  }

  private async issueSessionTokens(
    user: AuthTokensResult['user'],
    meta: RequestMeta,
  ): Promise<AuthTokensResult> {
    const refreshToken = generateOpaqueToken(32);
    const refreshTokenHash = sha256Hex(refreshToken);
    const tokenFamilyId = randomUUID();
    const refreshExpiresAt = new Date(Date.now() + this.refreshDays * 24 * 60 * 60 * 1000);

    const session = await this.prisma.userSession.create({
      data: {
        userId: user.id,
        tokenFamilyId,
        refreshTokenHash,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ? meta.userAgent.slice(0, 512) : null,
        expiresAt: refreshExpiresAt,
      },
    });

    const accessToken = await this.signAccessToken(user.id, user.email, session.id);

    return {
      accessToken,
      refreshToken,
      refreshExpiresAt,
      user,
    };
  }

  private async signAccessToken(userId: string, email: string, sessionId: string): Promise<string> {
    return this.jwtService.signAsync({
      sub: userId,
      email,
      sid: sessionId,
    });
  }
}

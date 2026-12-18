import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { sha256Hex } from '../../common/utils/crypto.utils';
import { AuthService } from './auth.service';

describe('AuthService (Argon2id, Refresh Rotation & Reuse Detection)', () => {
  let service: AuthService;
  let prismaMock: {
    user: { findUnique: jest.Mock; create: jest.Mock };
    userSession: {
      create: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let auditMock: { log: jest.Mock };

  beforeEach(async () => {
    prismaMock = {
      user: { findUnique: jest.fn(), create: jest.fn() },
      userSession: {
        create: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn(),
    };
    auditMock = { log: jest.fn().mockResolvedValue(undefined) };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AuditService, useValue: auditMock },
        {
          provide: JwtService,
          useValue: { signAsync: jest.fn().mockResolvedValue('jwt.access.token') },
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue(30) },
        },
      ],
    }).compile();

    service = moduleRef.get(AuthService);
  });

  it('rejects duplicate email registration with ConflictException', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1' });

    await expect(
      service.register(
        {
          fullName: 'Test Owner',
          email: 'owner@diredawa.et',
          password: 'Password123!',
        },
        {},
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('hashes password with Argon2id and issues tokens on register', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockImplementation(async ({ data }) => ({
      id: 'u1',
      email: data.email,
      fullName: data.fullName,
      phone: data.phone,
      preferredLocale: data.preferredLocale,
      isPlatformAdmin: false,
      passwordHash: data.passwordHash,
    }));
    prismaMock.userSession.create.mockResolvedValue({ id: 's1' });

    const res = await service.register(
      {
        fullName: 'Sara Mohammed',
        email: 'Sara@DireDawa.et',
        password: 'StrongPassword123!',
      },
      {},
    );

    const createdData = prismaMock.user.create.mock.calls[0][0].data;
    expect(createdData.email).toBe('sara@diredawa.et');
    expect(createdData.passwordHash).toMatch(/^\$argon2id\$/);
    expect(res.accessToken).toBe('jwt.access.token');
    expect(res.refreshToken).toHaveLength(64);
  });

  it('revokes entire token family when a rotated/revoked refresh token is replayed', async () => {
    const rawToken = 'a'.repeat(64);
    prismaMock.userSession.findFirst.mockResolvedValue({
      id: 'old-session',
      userId: 'u1',
      tokenFamilyId: 'fam-123',
      refreshTokenHash: sha256Hex(rawToken),
      revokedAt: new Date('2026-12-18T00:00:00Z'),
      expiresAt: new Date('2027-01-18T00:00:00Z'),
      user: {
        id: 'u1',
        email: 'u1@everwise.et',
        fullName: 'User One',
        phone: null,
        preferredLocale: 'en',
        isPlatformAdmin: false,
        status: 'ACTIVE',
        deletedAt: null,
      },
    });

    await expect(service.refresh(rawToken, {})).rejects.toThrow(UnauthorizedException);
    expect(prismaMock.userSession.updateMany).toHaveBeenCalledWith({
      where: { tokenFamilyId: 'fam-123', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_REFRESH_REUSE_DETECTED' }),
    );
  });
});

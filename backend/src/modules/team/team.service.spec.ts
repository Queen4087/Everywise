import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { BusinessContext } from '../../common/decorators/auth.decorators';
import { sha256Hex } from '../../common/utils/crypto.utils';
import { TeamService } from './team.service';

describe('TeamService', () => {
  let service: TeamService;
  let prismaMock: {
    businessMember: { findFirst: jest.Mock; count: jest.Mock; delete: jest.Mock };
    invitation: { findUnique: jest.Mock };
  };

  beforeEach(async () => {
    prismaMock = {
      businessMember: { findFirst: jest.fn(), count: jest.fn(), delete: jest.fn() },
      invitation: { findUnique: jest.fn() },
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AuditService, useValue: { log: jest.fn() } },
      ],
    }).compile();

    service = moduleRef.get(TeamService);
  });

  it('prevents removing the last active Business Owner', async () => {
    prismaMock.businessMember.findFirst.mockResolvedValue({
      id: 'mem-owner',
      userId: 'u1',
      businessId: 'biz-1',
      role: { code: 'OWNER' },
    });
    prismaMock.businessMember.count.mockResolvedValue(0);

    const ctx = { businessId: 'biz-1' } as BusinessContext;
    await expect(service.removeMember(ctx, 'mem-owner', 'u1')).rejects.toThrow(BadRequestException);
  });

  it('rejects accepting an invitation addressed to a different email', async () => {
    const rawToken = 'b'.repeat(64);
    prismaMock.invitation.findUnique.mockResolvedValue({
      id: 'inv-1',
      businessId: 'biz-1',
      email: 'accountant@diredawa.et',
      tokenHash: sha256Hex(rawToken),
      revokedAt: null,
      acceptedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      business: { id: 'biz-1', name: 'Dire Dawa General Store', deletedAt: null },
      role: { id: 'r1', code: 'ACCOUNTANT', name: 'Accountant' },
    });

    await expect(
      service.acceptInvitation(
        {
          userId: 'u2',
          email: 'wrong@diredawa.et',
          fullName: 'Wrong User',
          isPlatformAdmin: false,
        },
        { token: rawToken },
      ),
    ).rejects.toThrow(ForbiddenException);
  });
});

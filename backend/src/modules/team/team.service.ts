import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { AuthUser, BusinessContext } from '../../common/decorators/auth.decorators';
import { generateOpaqueToken, sha256Hex } from '../../common/utils/crypto.utils';
import { AcceptInvitationDto, CreateInvitationDto, UpdateMemberDto } from './dto/team.dto';

@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listRoles(businessId: string) {
    return this.prisma.role.findMany({
      where: {
        OR: [{ businessId: null, isSystem: true }, { businessId }],
      },
      include: {
        permissions: {
          include: { permission: { select: { code: true, module: true, description: true } } },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async listMembers(businessId: string) {
    return this.prisma.businessMember.findMany({
      where: { businessId },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true, status: true } },
        role: { select: { id: true, code: true, name: true } },
        branchAccess: {
          include: { branch: { select: { id: true, code: true, name: true } } },
        },
      },
      orderBy: { joinedAt: 'asc' },
    });
  }

  async updateMember(
    ctx: BusinessContext,
    memberId: string,
    actorUserId: string,
    dto: UpdateMemberDto,
  ) {
    const member = await this.prisma.businessMember.findFirst({
      where: { id: memberId, businessId: ctx.businessId },
      include: { role: true },
    });
    if (!member) {
      throw new NotFoundException('Team member not found.');
    }

    if (dto.roleId) {
      const role = await this.resolveRoleForBusiness(dto.roleId, ctx.businessId);
      if (!role) {
        throw new BadRequestException('Invalid roleId for this business.');
      }
      if (member.role.code === 'OWNER' && role.code !== 'OWNER') {
        await this.ensureAnotherActiveOwnerExists(ctx.businessId, member.id);
      }
    }

    if (dto.status === 'SUSPENDED' && member.role.code === 'OWNER') {
      await this.ensureAnotherActiveOwnerExists(ctx.businessId, member.id);
    }

    if (dto.branchIds && dto.branchIds.length > 0) {
      await this.assertBranchesBelongToBusiness(ctx.businessId, dto.branchIds);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextAllBranches = dto.allBranches ?? member.allBranches;
      const updatedMember = await tx.businessMember.update({
        where: { id: memberId },
        data: {
          roleId: dto.roleId,
          allBranches: nextAllBranches,
          status: dto.status,
        },
      });

      if (dto.branchIds !== undefined) {
        await tx.memberBranchAccess.deleteMany({ where: { memberId } });
        if (!nextAllBranches && dto.branchIds.length > 0) {
          await tx.memberBranchAccess.createMany({
            data: dto.branchIds.map((branchId) => ({ memberId, branchId })),
          });
        }
      }

      return updatedMember;
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'TEAM_MEMBER_UPDATED',
      entityType: 'business_member',
      entityId: memberId,
      afterJson: {
        roleId: updated.roleId,
        allBranches: updated.allBranches,
        status: updated.status,
      },
    });

    return this.prisma.businessMember.findUnique({
      where: { id: memberId },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true } },
        role: { select: { id: true, code: true, name: true } },
        branchAccess: { include: { branch: { select: { id: true, code: true, name: true } } } },
      },
    });
  }

  async removeMember(ctx: BusinessContext, memberId: string, actorUserId: string) {
    const member = await this.prisma.businessMember.findFirst({
      where: { id: memberId, businessId: ctx.businessId },
      include: { role: true },
    });
    if (!member) {
      throw new NotFoundException('Team member not found.');
    }

    if (member.role.code === 'OWNER') {
      await this.ensureAnotherActiveOwnerExists(ctx.businessId, member.id);
    }

    await this.prisma.businessMember.delete({ where: { id: memberId } });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'TEAM_MEMBER_REMOVED',
      entityType: 'business_member',
      entityId: memberId,
      beforeJson: { userId: member.userId, roleCode: member.role.code },
    });
  }

  async listInvitations(businessId: string) {
    return this.prisma.invitation.findMany({
      where: { businessId },
      include: {
        role: { select: { id: true, code: true, name: true } },
        invitedBy: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createInvitation(ctx: BusinessContext, actorUserId: string, dto: CreateInvitationDto) {
    const email = dto.email.trim().toLowerCase();
    const role = await this.resolveRoleForBusiness(dto.roleId, ctx.businessId);
    if (!role) {
      throw new BadRequestException('Invalid roleId for this business.');
    }

    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      const existingMember = await this.prisma.businessMember.findUnique({
        where: { businessId_userId: { businessId: ctx.businessId, userId: existingUser.id } },
      });
      if (existingMember) {
        throw new ConflictException({
          errorCode: 'TEAM_ALREADY_MEMBER',
          message: 'This user is already a member of the business.',
        });
      }
    }

    const branchIds = dto.branchIds ?? [];
    if (!dto.allBranches && branchIds.length > 0) {
      await this.assertBranchesBelongToBusiness(ctx.businessId, branchIds);
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    const invitation = await this.prisma.invitation.create({
      data: {
        businessId: ctx.businessId,
        email,
        roleId: role.id,
        allBranches: Boolean(dto.allBranches),
        branchIds: dto.allBranches ? [] : branchIds,
        tokenHash,
        invitedByUserId: actorUserId,
        expiresAt,
      },
      include: {
        role: { select: { id: true, code: true, name: true } },
      },
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'TEAM_INVITATION_CREATED',
      entityType: 'invitation',
      entityId: invitation.id,
      afterJson: { email, roleCode: role.code },
    });

    return {
      invitation: {
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        allBranches: invitation.allBranches,
        branchIds: invitation.branchIds,
        expiresAt: invitation.expiresAt,
        createdAt: invitation.createdAt,
      },
      // Manual share token returned while email delivery integration is unconfigured
      shareableInvitePath: `/accept-invitation?token=${rawToken}`,
      emailDeliveryConfigured: false,
    };
  }

  async revokeInvitation(ctx: BusinessContext, invitationId: string, actorUserId: string) {
    const invitation = await this.prisma.invitation.findFirst({
      where: { id: invitationId, businessId: ctx.businessId },
    });
    if (!invitation) {
      throw new NotFoundException('Invitation not found.');
    }
    if (invitation.acceptedAt) {
      throw new BadRequestException('Cannot revoke an already accepted invitation.');
    }

    await this.prisma.invitation.update({
      where: { id: invitationId },
      data: { revokedAt: new Date() },
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'TEAM_INVITATION_REVOKED',
      entityType: 'invitation',
      entityId: invitationId,
    });
  }

  async acceptInvitation(user: AuthUser, dto: AcceptInvitationDto) {
    const tokenHash = sha256Hex(dto.token);
    const invitation = await this.prisma.invitation.findUnique({
      where: { tokenHash },
      include: {
        business: { select: { id: true, name: true, deletedAt: true } },
        role: { select: { id: true, code: true, name: true } },
      },
    });

    if (
      !invitation ||
      invitation.revokedAt !== null ||
      invitation.acceptedAt !== null ||
      invitation.expiresAt <= new Date() ||
      invitation.business.deletedAt !== null
    ) {
      throw new BadRequestException({
        errorCode: 'INVITATION_INVALID_OR_EXPIRED',
        message: 'Invitation token is invalid, expired, or has already been used.',
      });
    }

    if (user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new ForbiddenException({
        errorCode: 'INVITATION_EMAIL_MISMATCH',
        message: 'This invitation was issued to a different email address.',
      });
    }

    const existingMember = await this.prisma.businessMember.findUnique({
      where: {
        businessId_userId: {
          businessId: invitation.businessId,
          userId: user.userId,
        },
      },
    });
    if (existingMember) {
      throw new ConflictException('You are already a member of this business.');
    }

    const member = await this.prisma.$transaction(async (tx) => {
      const created = await tx.businessMember.create({
        data: {
          businessId: invitation.businessId,
          userId: user.userId,
          roleId: invitation.roleId,
          allBranches: invitation.allBranches,
          status: 'ACTIVE',
        },
      });

      if (!invitation.allBranches && invitation.branchIds.length > 0) {
        await tx.memberBranchAccess.createMany({
          data: invitation.branchIds.map((branchId) => ({
            memberId: created.id,
            branchId,
          })),
        });
      }

      await tx.invitation.update({
        where: { id: invitation.id },
        data: { acceptedAt: new Date() },
      });

      return created;
    });

    await this.auditService.log({
      businessId: invitation.businessId,
      actorUserId: user.userId,
      action: 'TEAM_INVITATION_ACCEPTED',
      entityType: 'business_member',
      entityId: member.id,
      afterJson: { roleCode: invitation.role.code },
    });

    return {
      memberId: member.id,
      business: invitation.business,
      role: invitation.role,
    };
  }

  private async resolveRoleForBusiness(roleId: string, businessId: string) {
    return this.prisma.role.findFirst({
      where: {
        id: roleId,
        OR: [{ businessId: null, isSystem: true }, { businessId }],
      },
    });
  }

  private async assertBranchesBelongToBusiness(businessId: string, branchIds: string[]) {
    const count = await this.prisma.branch.count({
      where: { id: { in: branchIds }, businessId, deletedAt: null },
    });
    if (count !== branchIds.length) {
      throw new BadRequestException('One or more branchIds do not belong to this business.');
    }
  }

  private async ensureAnotherActiveOwnerExists(businessId: string, excludingMemberId: string) {
    const otherOwners = await this.prisma.businessMember.count({
      where: {
        businessId,
        id: { not: excludingMemberId },
        status: 'ACTIVE',
        role: { code: 'OWNER' },
      },
    });
    if (otherOwners === 0) {
      throw new BadRequestException({
        errorCode: 'LAST_OWNER_REQUIRED',
        message: 'A business must retain at least one active Business Owner.',
      });
    }
  }
}

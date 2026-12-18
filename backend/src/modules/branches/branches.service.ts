import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { BusinessContext } from '../../common/decorators/auth.decorators';
import { CreateBranchDto, UpdateBranchDto } from './dto/branch.dto';

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async list(ctx: BusinessContext) {
    return this.prisma.branch.findMany({
      where: {
        businessId: ctx.businessId,
        deletedAt: null,
        ...(!ctx.allBranches ? { id: { in: ctx.allowedBranchIds } } : {}),
      },
      orderBy: [{ isHeadquarters: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async create(ctx: BusinessContext, actorUserId: string, dto: CreateBranchDto) {
    const normalizedCode = dto.code.trim().toUpperCase();
    const existing = await this.prisma.branch.findUnique({
      where: {
        businessId_code: {
          businessId: ctx.businessId,
          code: normalizedCode,
        },
      },
    });
    if (existing) {
      throw new ConflictException({
        errorCode: 'BRANCH_CODE_EXISTS',
        message: `Branch code ${normalizedCode} already exists in this business.`,
      });
    }

    const branch = await this.prisma.$transaction(async (tx) => {
      if (dto.isHeadquarters) {
        await tx.branch.updateMany({
          where: { businessId: ctx.businessId, isHeadquarters: true },
          data: { isHeadquarters: false },
        });
      }
      return tx.branch.create({
        data: {
          businessId: ctx.businessId,
          code: normalizedCode,
          name: dto.name.trim(),
          city: dto.city?.trim() || null,
          region: dto.region?.trim() || null,
          address: dto.address?.trim() || null,
          phone: dto.phone?.trim() || null,
          isHeadquarters: Boolean(dto.isHeadquarters),
          isActive: true,
        },
      });
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'BRANCH_CREATED',
      entityType: 'branch',
      entityId: branch.id,
      afterJson: { code: branch.code, name: branch.name },
    });

    return branch;
  }

  async update(
    ctx: BusinessContext,
    branchId: string,
    actorUserId: string,
    dto: UpdateBranchDto,
  ) {
    const existing = await this.prisma.branch.findFirst({
      where: { id: branchId, businessId: ctx.businessId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Branch not found.');
    }

    const updated = await this.prisma.branch.update({
      where: { id: branchId },
      data: {
        name: dto.name?.trim(),
        city: dto.city !== undefined ? dto.city?.trim() || null : undefined,
        region: dto.region !== undefined ? dto.region?.trim() || null : undefined,
        address: dto.address !== undefined ? dto.address?.trim() || null : undefined,
        phone: dto.phone !== undefined ? dto.phone?.trim() || null : undefined,
        isActive: dto.isActive,
      },
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'BRANCH_UPDATED',
      entityType: 'branch',
      entityId: branchId,
      beforeJson: { name: existing.name, isActive: existing.isActive },
      afterJson: { name: updated.name, isActive: updated.isActive },
    });

    return updated;
  }

  async softDelete(ctx: BusinessContext, branchId: string, actorUserId: string) {
    const existing = await this.prisma.branch.findFirst({
      where: { id: branchId, businessId: ctx.businessId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Branch not found.');
    }

    if (existing.isHeadquarters) {
      throw new BadRequestException({
        errorCode: 'CANNOT_DELETE_HQ_BRANCH',
        message: 'Cannot delete the headquarters branch.',
      });
    }

    await this.prisma.branch.update({
      where: { id: branchId },
      data: { isActive: false, deletedAt: new Date() },
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'BRANCH_DELETED',
      entityType: 'branch',
      entityId: branchId,
      beforeJson: { code: existing.code, name: existing.name },
    });
  }
}

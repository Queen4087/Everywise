import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../database/prisma.service';
import {
  AuthenticatedRequest,
  BUSINESS_ID_PARAM_KEY,
} from '../decorators/auth.decorators';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class BusinessMemberGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException('Authenticated user required.');
    }

    const paramName = this.reflector.getAllAndOverride<string>(BUSINESS_ID_PARAM_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const headerBusinessId = request.headers['x-business-id'];
    const rawParam = paramName ? request.params[paramName] : undefined;
    const paramBusinessId = Array.isArray(rawParam) ? rawParam[0] : rawParam;
    const rawBusinessId = paramName
      ? paramBusinessId
      : typeof headerBusinessId === 'string'
        ? headerBusinessId
        : undefined;

    if (!rawBusinessId) {
      throw new BadRequestException({
        errorCode: 'BUSINESS_CONTEXT_REQUIRED',
        message: 'X-Business-Id header or business identifier parameter is required.',
      });
    }

    if (!UUID_REGEX.test(rawBusinessId)) {
      throw new BadRequestException({
        errorCode: 'INVALID_BUSINESS_ID',
        message: 'Business identifier must be a valid UUID.',
      });
    }

    const membership = await this.prisma.businessMember.findUnique({
      where: {
        businessId_userId: {
          businessId: rawBusinessId,
          userId: user.userId,
        },
      },
      include: {
        business: {
          select: { id: true, deletedAt: true },
        },
        role: {
          include: {
            permissions: {
              include: { permission: true },
            },
          },
        },
        branchAccess: {
          select: { branchId: true },
        },
      },
    });

    if (!membership || membership.status !== 'ACTIVE' || membership.business.deletedAt !== null) {
      throw new ForbiddenException({
        errorCode: 'BUSINESS_ACCESS_DENIED',
        message: 'You do not have active access to this business.',
      });
    }

    const permissions = new Set(
      membership.role.permissions.map((rp) => rp.permission.code),
    );

    request.businessContext = {
      businessId: rawBusinessId,
      memberId: membership.id,
      roleCode: membership.role.code,
      permissions,
      allBranches: membership.allBranches,
      allowedBranchIds: membership.branchAccess.map((ba) => ba.branchId),
    };

    return true;
  }
}

import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedRequest, PERMISSIONS_KEY } from '../decorators/auth.decorators';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const businessContext = request.businessContext;

    if (!businessContext) {
      throw new ForbiddenException('Business context is missing.');
    }

    if (requiredPermissions && requiredPermissions.length > 0) {
      const missing = requiredPermissions.filter(
        (perm) => !businessContext.permissions.has(perm),
      );
      if (missing.length > 0) {
        throw new ForbiddenException({
          errorCode: 'INSUFFICIENT_PERMISSIONS',
          message: `Missing required permission(s): ${missing.join(', ')}`,
        });
      }
    }

    // Enforce branch-level access whenever branchId is explicitly requested in query/body
    if (!businessContext.allBranches) {
      const queryBranchId =
        typeof request.query?.branchId === 'string' ? request.query.branchId : undefined;
      const bodyRecord = request.body as Record<string, unknown> | undefined;
      const bodyBranchId =
        bodyRecord && typeof bodyRecord.branchId === 'string' ? bodyRecord.branchId : undefined;
      const requestedBranchId = queryBranchId ?? bodyBranchId;

      if (
        requestedBranchId &&
        !businessContext.allowedBranchIds.includes(requestedBranchId)
      ) {
        throw new ForbiddenException({
          errorCode: 'BRANCH_ACCESS_DENIED',
          message: 'You do not have access to the requested branch.',
        });
      }
    }

    return true;
  }
}

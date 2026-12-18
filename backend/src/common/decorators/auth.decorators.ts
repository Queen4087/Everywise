import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Request } from 'express';

export const IS_PUBLIC_KEY = 'isPublic';
export const PERMISSIONS_KEY = 'requiredPermissions';
export const BUSINESS_ID_PARAM_KEY = 'businessIdParam';

export interface AuthUser {
  userId: string;
  email: string;
  fullName: string;
  isPlatformAdmin: boolean;
}

export interface BusinessContext {
  businessId: string;
  memberId: string;
  roleCode: string;
  permissions: Set<string>;
  allBranches: boolean;
  allowedBranchIds: string[];
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  businessContext?: BusinessContext;
}

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
export const BusinessIdParam = (paramName = 'id') =>
  SetMetadata(BUSINESS_ID_PARAM_KEY, paramName);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) {
      throw new Error('Authenticated user missing on request context');
    }
    return request.user;
  },
);

export const CurrentBusiness = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): BusinessContext => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.businessContext) {
      throw new Error('Business context missing on request context');
    }
    return request.businessContext;
  },
);

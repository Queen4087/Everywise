import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard';

function mockContext(
  permissions: string[],
  opts: { allBranches?: boolean; allowedBranchIds?: string[]; queryBranchId?: string } = {},
): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({
        query: opts.queryBranchId ? { branchId: opts.queryBranchId } : {},
        body: {},
        businessContext: {
          businessId: 'biz-1',
          memberId: 'mem-1',
          roleCode: 'MANAGER',
          permissions: new Set(permissions),
          allBranches: opts.allBranches ?? false,
          allowedBranchIds: opts.allowedBranchIds ?? ['branch-1'],
        },
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('PermissionsGuard', () => {
  it('allows access when all required permissions and branch access match', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(['branch:read']),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);

    expect(guard.canActivate(mockContext(['branch:read'], { queryBranchId: 'branch-1' }))).toBe(
      true,
    );
  });

  it('denies access when required permission is missing', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(['accounting:journal:post']),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);

    expect(() => guard.canActivate(mockContext(['branch:read']))).toThrow(ForbiddenException);
  });

  it('denies access when user requests an unauthorized branch', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(['branch:read']),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);

    expect(() =>
      guard.canActivate(
        mockContext(['branch:read'], {
          allBranches: false,
          allowedBranchIds: ['branch-1'],
          queryBranchId: 'branch-2',
        }),
      ),
    ).toThrow(ForbiddenException);
  });
});

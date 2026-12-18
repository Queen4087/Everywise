export type LocaleCode = 'en' | 'am' | 'om';

export interface UserProfile {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  preferredLocale: LocaleCode;
  isPlatformAdmin: boolean;
}

export interface BusinessSummary {
  id: string;
  name: string;
  businessType: string;
  baseCurrency: string;
  countryCode: string;
  timezone: string;
  fiscalYearStartMonth: number;
  isDemo: boolean;
  onboardingCompleted: boolean;
}

export interface BusinessMembership {
  memberId: string;
  business: BusinessSummary;
  role: {
    id: string;
    code: string;
    name: string;
  };
  allBranches: boolean;
  allowedBranchIds: string[];
  permissions: string[];
}

export interface MeResponse extends UserProfile {
  status: string;
  createdAt: string;
  businesses: BusinessMembership[];
}

export interface BranchItem {
  id: string;
  businessId: string;
  code: string;
  name: string;
  city: string | null;
  region: string | null;
  address: string | null;
  phone: string | null;
  isHeadquarters: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface TaxConfigItem {
  id: string;
  name: string;
  taxType: 'VAT' | 'WITHHOLDING' | 'TOT' | 'CUSTOM';
  ratePercent: string;
  isInclusiveDefault: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
}

export interface RoleItem {
  id: string;
  code: string;
  name: string;
  isSystem: boolean;
}

export interface TeamMemberItem {
  id: string;
  allBranches: boolean;
  status: 'ACTIVE' | 'SUSPENDED';
  joinedAt: string;
  user: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
  };
  role: {
    id: string;
    code: string;
    name: string;
  };
  branchAccess: Array<{
    branch: {
      id: string;
      code: string;
      name: string;
    };
  }>;
}

export interface InvitationItem {
  id: string;
  email: string;
  allBranches: boolean;
  branchIds: string[];
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  role: {
    id: string;
    code: string;
    name: string;
  };
}

export interface SessionItem {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface AuditLogItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  afterJson: Record<string, unknown> | null;
  createdAt: string;
  actorUser: {
    id: string;
    fullName: string;
    email: string;
  } | null;
}

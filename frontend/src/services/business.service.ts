import { apiClient } from './apiClient';
import type {
  AuditLogItem,
  BranchItem,
  InvitationItem,
  RoleItem,
  TaxConfigItem,
  TeamMemberItem,
} from '@/types/auth.types';

export async function createBusiness(input: {
  name: string;
  businessType: string;
  registrationNo?: string;
  tinNumber?: string;
  countryCode?: string;
  baseCurrency?: string;
  timezone?: string;
  fiscalYearStartMonth?: number;
  hqBranchName?: string;
  city?: string;
  region?: string;
  address?: string;
  phone?: string;
  taxPreset?: 'VAT_15' | 'TOT_2' | 'NON_VAT';
}) {
  const res = await apiClient.post('/businesses', input);
  return res.data as { business: { id: string; name: string } };
}

export async function getBusinessDetails(businessId: string) {
  const res = await apiClient.get(`/businesses/${businessId}`);
  return res.data as {
    id: string;
    name: string;
    businessType: string;
    registrationNo: string | null;
    tinNumber: string | null;
    countryCode: string;
    baseCurrency: string;
    timezone: string;
    fiscalYearStartMonth: number;
    onboardingCompleted: boolean;
    settings: {
      defaultLocale: 'en' | 'am' | 'om';
      calendarDisplay: 'GREGORIAN' | 'ETHIOPIAN_DUAL';
      onboardingDraftJson: Record<string, unknown> | null;
    } | null;
  };
}

export async function updateBusinessDetails(
  businessId: string,
  input: {
    name?: string;
    businessType?: string;
    registrationNo?: string;
    tinNumber?: string;
    timezone?: string;
    fiscalYearStartMonth?: number;
    defaultLocale?: 'en' | 'am' | 'om';
    calendarDisplay?: 'GREGORIAN' | 'ETHIOPIAN_DUAL';
  },
) {
  const res = await apiClient.patch(`/businesses/${businessId}`, input);
  return res.data;
}

export async function saveOnboardingStep(
  businessId: string,
  input: { step: string; skip?: boolean; payload?: Record<string, unknown> },
) {
  const res = await apiClient.post(`/businesses/${businessId}/onboarding`, input);
  return res.data;
}

export async function listTaxConfigs(businessId: string): Promise<TaxConfigItem[]> {
  const res = await apiClient.get<TaxConfigItem[]>(`/businesses/${businessId}/tax-configs`);
  return res.data;
}

export async function createTaxConfig(
  businessId: string,
  input: {
    name: string;
    taxType: 'VAT' | 'WITHHOLDING' | 'TOT' | 'CUSTOM';
    ratePercent: string;
    isInclusiveDefault?: boolean;
    effectiveFrom: string;
  },
): Promise<TaxConfigItem> {
  const res = await apiClient.post<TaxConfigItem>(`/businesses/${businessId}/tax-configs`, input);
  return res.data;
}

export async function listAuditLogs(businessId: string, page = 1, limit = 25) {
  const res = await apiClient.get<{
    data: AuditLogItem[];
    meta: { page: number; totalPages: number; totalItems: number };
  }>(`/businesses/${businessId}/audit-logs`, { params: { page, limit } });
  return res.data;
}

export async function listBranches(): Promise<BranchItem[]> {
  const res = await apiClient.get<BranchItem[]>('/branches');
  return res.data;
}

export async function createBranch(input: {
  code: string;
  name: string;
  city?: string;
  region?: string;
  address?: string;
  phone?: string;
}): Promise<BranchItem> {
  const res = await apiClient.post<BranchItem>('/branches', input);
  return res.data;
}

export async function updateBranch(
  branchId: string,
  input: { name?: string; city?: string; region?: string; address?: string; phone?: string; isActive?: boolean },
): Promise<BranchItem> {
  const res = await apiClient.patch<BranchItem>(`/branches/${branchId}`, input);
  return res.data;
}

export async function deleteBranch(branchId: string): Promise<void> {
  await apiClient.delete(`/branches/${branchId}`);
}

export async function listRoles(): Promise<RoleItem[]> {
  const res = await apiClient.get<RoleItem[]>('/team/roles');
  return res.data;
}

export async function listTeamMembers(): Promise<TeamMemberItem[]> {
  const res = await apiClient.get<TeamMemberItem[]>('/team/members');
  return res.data;
}

export async function updateTeamMember(
  memberId: string,
  input: { roleId?: string; allBranches?: boolean; branchIds?: string[]; status?: 'ACTIVE' | 'SUSPENDED' },
) {
  const res = await apiClient.patch(`/team/members/${memberId}`, input);
  return res.data;
}

export async function removeTeamMember(memberId: string): Promise<void> {
  await apiClient.delete(`/team/members/${memberId}`);
}

export async function listInvitations(): Promise<InvitationItem[]> {
  const res = await apiClient.get<InvitationItem[]>('/invitations');
  return res.data;
}

export async function createInvitation(input: {
  email: string;
  roleId: string;
  allBranches?: boolean;
  branchIds?: string[];
}) {
  const res = await apiClient.post<{
    invitation: InvitationItem;
    shareableInvitePath: string;
    emailDeliveryConfigured: boolean;
  }>('/invitations', input);
  return res.data;
}

export async function revokeInvitation(id: string): Promise<void> {
  await apiClient.delete(`/invitations/${id}`);
}

export async function acceptInvitation(token: string) {
  const res = await apiClient.post('/invitations/accept', { token });
  return res.data;
}

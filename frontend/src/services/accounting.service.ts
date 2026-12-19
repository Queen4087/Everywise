import { apiClient } from './apiClient';
import type {
  AccountItem,
  AccountingPeriodItem,
  AccountType,
  GeneralLedgerResponse,
  JournalEntryItem,
  JournalEntryStatus,
  NormalBalance,
  StatementSummaryResponse,
  TrialBalanceResponse,
} from '@/types/accounting.types';

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `everwise-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function bootstrapAccounting() {
  const res = await apiClient.post<{ accountsCreated: number; periodsCreated: number }>(
    '/accounting/bootstrap',
  );
  return res.data;
}

export async function listAccounts(params?: {
  type?: AccountType;
  search?: string;
  includeInactive?: boolean;
}): Promise<AccountItem[]> {
  const res = await apiClient.get<AccountItem[]>('/accounting/accounts', { params });
  return res.data;
}

export async function createAccount(input: {
  code: string;
  name: string;
  type: AccountType;
  subType?: string;
  normalBalance?: NormalBalance;
  description?: string;
  isControlAccount?: boolean;
}): Promise<AccountItem> {
  const res = await apiClient.post<AccountItem>('/accounting/accounts', input);
  return res.data;
}

export async function updateAccount(
  id: string,
  input: { name?: string; description?: string; isActive?: boolean },
): Promise<AccountItem> {
  const res = await apiClient.patch<AccountItem>(`/accounting/accounts/${id}`, input);
  return res.data;
}

export async function listAccountingPeriods(): Promise<AccountingPeriodItem[]> {
  const res = await apiClient.get<AccountingPeriodItem[]>('/accounting/periods');
  return res.data;
}

export async function generateFiscalYearPeriods(year: number) {
  const res = await apiClient.post<{
    createdCount: number;
    fiscalYearStartMonth: number;
    startYear: number;
  }>('/accounting/periods/generate', { year });
  return res.data;
}

export async function closeAccountingPeriod(id: string) {
  const res = await apiClient.post<AccountingPeriodItem>(`/accounting/periods/${id}/close`);
  return res.data;
}

export async function reopenAccountingPeriod(id: string, reason: string) {
  const res = await apiClient.post<AccountingPeriodItem>(`/accounting/periods/${id}/reopen`, {
    reason,
  });
  return res.data;
}

export async function listJournalEntries(params?: {
  branchId?: string;
  status?: JournalEntryStatus;
  search?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}) {
  const res = await apiClient.get<{
    data: JournalEntryItem[];
    meta: { page: number; limit: number; totalItems: number; totalPages: number };
  }>('/accounting/journal-entries', { params });
  return res.data;
}

export async function createJournalEntry(input: {
  branchId: string;
  entryDate: string;
  description: string;
  isAdjusting?: boolean;
  postImmediately?: boolean;
  lines: Array<{
    accountId: string;
    branchId?: string;
    debitAmount: string;
    creditAmount: string;
    description?: string;
  }>;
}): Promise<JournalEntryItem> {
  const res = await apiClient.post<JournalEntryItem>('/accounting/journal-entries', input, {
    headers: input.postImmediately ? { 'Idempotency-Key': makeIdempotencyKey() } : undefined,
  });
  return res.data;
}

export async function postJournalEntry(id: string): Promise<JournalEntryItem> {
  const res = await apiClient.post<JournalEntryItem>(
    `/accounting/journal-entries/${id}/post`,
    {},
    { headers: { 'Idempotency-Key': makeIdempotencyKey() } },
  );
  return res.data;
}

export async function reverseJournalEntry(
  id: string,
  input: { reason: string; reversalDate?: string },
) {
  const res = await apiClient.post<{ original: JournalEntryItem; reversal: JournalEntryItem }>(
    `/accounting/journal-entries/${id}/reverse`,
    input,
    { headers: { 'Idempotency-Key': makeIdempotencyKey() } },
  );
  return res.data;
}

export async function deleteDraftJournalEntry(id: string) {
  const res = await apiClient.delete<{ deleted: boolean; entryNumber: string }>(
    `/accounting/journal-entries/${id}`,
  );
  return res.data;
}

export async function getGeneralLedger(params: {
  accountId: string;
  branchId?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}): Promise<GeneralLedgerResponse> {
  const res = await apiClient.get<GeneralLedgerResponse>('/accounting/general-ledger', { params });
  return res.data;
}

export async function getTrialBalance(params?: {
  branchId?: string;
  startDate?: string;
  asOfDate?: string;
}): Promise<TrialBalanceResponse> {
  const res = await apiClient.get<TrialBalanceResponse>('/accounting/trial-balance', { params });
  return res.data;
}

export async function getStatementSummary(params?: {
  branchId?: string;
  startDate?: string;
  endDate?: string;
}): Promise<StatementSummaryResponse> {
  const res = await apiClient.get<StatementSummaryResponse>('/accounting/statements/summary', {
    params,
  });
  return res.data;
}

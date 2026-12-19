import { apiClient } from './apiClient';
import type {
  BalanceSheetResponse,
  CashFlowStatementResponse,
  CashFlowSummaryResponse,
  DashboardOverviewResponse,
  ExpenseReportResponse,
  FinancialAccountItem,
  FinancialTransactionItem,
  FinancialTransactionType,
  IncomeStatementResponse,
  PaymentMethodItem,
  ReconciliationItem,
  TaxSummaryResponse,
  TransactionApprovalStatus,
  TransactionCategoryItem,
} from '@/types/finance.types';

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `everwise-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

// ---- Dashboard ----
export async function getDashboardOverview(params?: {
  branchId?: string;
  startDate?: string;
  endDate?: string;
}): Promise<DashboardOverviewResponse> {
  const res = await apiClient.get<DashboardOverviewResponse>('/dashboard/overview', { params });
  return res.data;
}

// ---- Transactions ----
export async function listTransactionCategories(): Promise<TransactionCategoryItem[]> {
  const res = await apiClient.get<TransactionCategoryItem[]>('/transactions/categories');
  return res.data;
}

export async function listTransactions(params?: {
  branchId?: string;
  txType?: FinancialTransactionType;
  status?: TransactionApprovalStatus;
  search?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}) {
  const res = await apiClient.get<{
    data: FinancialTransactionItem[];
    meta: { page: number; limit: number; totalItems: number; totalPages: number };
  }>('/transactions', { params });
  return res.data;
}

export async function createTransaction(input: {
  branchId: string;
  txType: FinancialTransactionType;
  txDate: string;
  amount: string;
  taxAmount?: string;
  interestAmount?: string;
  description: string;
  counterpartyName?: string;
  categoryId?: string;
  paymentMethodId?: string;
  financialAccountId: string;
  targetFinancialAccountId?: string;
  postImmediately?: boolean;
}): Promise<FinancialTransactionItem> {
  const res = await apiClient.post<FinancialTransactionItem>('/transactions', input, {
    headers: input.postImmediately ? { 'Idempotency-Key': makeIdempotencyKey() } : undefined,
  });
  return res.data;
}

export async function postTransaction(id: string): Promise<FinancialTransactionItem> {
  const res = await apiClient.post<FinancialTransactionItem>(
    `/transactions/${id}/post`,
    {},
    { headers: { 'Idempotency-Key': makeIdempotencyKey() } },
  );
  return res.data;
}

export async function approveTransaction(id: string): Promise<FinancialTransactionItem> {
  const res = await apiClient.post<FinancialTransactionItem>(`/transactions/${id}/approve`);
  return res.data;
}

export async function reverseTransaction(id: string, reason: string) {
  const res = await apiClient.post<{
    transaction: FinancialTransactionItem;
    reversalEntryNumber: string;
  }>(
    `/transactions/${id}/reverse`,
    { reason },
    { headers: { 'Idempotency-Key': makeIdempotencyKey() } },
  );
  return res.data;
}

// ---- Cash Flow & Reconciliations ----
export async function bootstrapFinanceDefaults() {
  const res = await apiClient.post('/cash-flow/bootstrap');
  return res.data;
}

export async function listFinancialAccounts(): Promise<FinancialAccountItem[]> {
  const res = await apiClient.get<FinancialAccountItem[]>('/cash-flow/accounts');
  return res.data;
}

export async function listPaymentMethods(): Promise<PaymentMethodItem[]> {
  const res = await apiClient.get<PaymentMethodItem[]>('/cash-flow/payment-methods');
  return res.data;
}

export async function createTransfer(input: {
  branchId: string;
  fromFinancialAccountId: string;
  toFinancialAccountId: string;
  txDate: string;
  amount: string;
  description: string;
}) {
  const res = await apiClient.post('/cash-flow/transfers', input, {
    headers: { 'Idempotency-Key': makeIdempotencyKey() },
  });
  return res.data;
}

export async function getCashFlowSummary(params?: {
  branchId?: string;
  startDate?: string;
  endDate?: string;
}): Promise<CashFlowSummaryResponse> {
  const res = await apiClient.get<CashFlowSummaryResponse>('/cash-flow/summary', { params });
  return res.data;
}

export async function listReconciliations(): Promise<ReconciliationItem[]> {
  const res = await apiClient.get<ReconciliationItem[]>('/cash-flow/reconciliations');
  return res.data;
}

export async function createReconciliation(input: {
  financialAccountId: string;
  statementDate: string;
  statementClosingBalance: string;
  notes?: string;
}): Promise<ReconciliationItem> {
  const res = await apiClient.post<ReconciliationItem>('/cash-flow/reconciliations', input);
  return res.data;
}

export async function completeReconciliation(id: string): Promise<ReconciliationItem> {
  const res = await apiClient.post<ReconciliationItem>(`/cash-flow/reconciliations/${id}/complete`);
  return res.data;
}

// ---- Financial Reports & Exports ----
export async function getIncomeStatement(params?: {
  branchId?: string;
  startDate?: string;
  endDate?: string;
}): Promise<IncomeStatementResponse> {
  const res = await apiClient.get<IncomeStatementResponse>('/reports/income-statement', { params });
  return res.data;
}

export async function getBalanceSheet(params?: {
  branchId?: string;
  asOfDate?: string;
}): Promise<BalanceSheetResponse> {
  const res = await apiClient.get<BalanceSheetResponse>('/reports/balance-sheet', { params });
  return res.data;
}

export async function getCashFlowStatement(params?: {
  branchId?: string;
  startDate?: string;
  endDate?: string;
}): Promise<CashFlowStatementResponse> {
  const res = await apiClient.get<CashFlowStatementResponse>('/reports/cash-flow-statement', { params });
  return res.data;
}

export async function getExpenseReport(params?: {
  branchId?: string;
  startDate?: string;
  endDate?: string;
}): Promise<ExpenseReportResponse> {
  const res = await apiClient.get<ExpenseReportResponse>('/reports/expenses', { params });
  return res.data;
}

export async function getTaxSummary(params?: {
  branchId?: string;
  startDate?: string;
  endDate?: string;
}): Promise<TaxSummaryResponse> {
  const res = await apiClient.get<TaxSummaryResponse>('/reports/tax-summary', { params });
  return res.data;
}

export async function downloadReportExport(input: {
  reportType:
    | 'INCOME_STATEMENT'
    | 'BALANCE_SHEET'
    | 'CASH_FLOW'
    | 'EXPENSES'
    | 'TAX_SUMMARY'
    | 'TRIAL_BALANCE';
  format: 'CSV' | 'XLSX' | 'PDF';
  branchId?: string;
  startDate?: string;
  endDate?: string;
}) {
  const res = await apiClient.post('/reports/export', input, { responseType: 'blob' });
  const disposition = res.headers['content-disposition'] as string | undefined;
  const match = disposition?.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? `everwise-${input.reportType.toLowerCase()}.${input.format.toLowerCase()}`;
  const blobUrl = URL.createObjectURL(res.data as Blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(blobUrl);
}

export type TransactionCategoryKind =
  | 'INCOME'
  | 'EXPENSE'
  | 'TRANSFER'
  | 'EQUITY'
  | 'LOAN'
  | 'ASSET'
  | 'LIABILITY';

export type FinancialAccountType = 'CASH' | 'BANK' | 'MOBILE_MONEY';
export type PaymentMethodType = 'CASH' | 'BANK_TRANSFER' | 'TELEBIRR' | 'CBE_BIRR' | 'OTHER';

export type FinancialTransactionType =
  | 'INCOME'
  | 'EXPENSE'
  | 'CAPITAL_CONTRIBUTION'
  | 'OWNER_WITHDRAWAL'
  | 'LOAN_RECEIVED'
  | 'LOAN_REPAYMENT'
  | 'TRANSFER'
  | 'ASSET_PURCHASE'
  | 'LIABILITY_SETTLEMENT';

export type TransactionApprovalStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'POSTED'
  | 'REJECTED'
  | 'REVERSED';

export interface TransactionCategoryItem {
  id: string;
  name: string;
  kind: TransactionCategoryKind;
  defaultAccountId: string;
  isSystem: boolean;
  defaultAccount: { id: string; code: string; name: string; type: string };
}

export interface FinancialAccountItem {
  id: string;
  name: string;
  accountType: FinancialAccountType;
  providerName: string | null;
  accountNumberMasked: string | null;
  currency: string;
  glAccountId: string;
  isActive: boolean;
  currentBalance: string;
  glAccount: { id: string; code: string; name: string };
}

export interface PaymentMethodItem {
  id: string;
  name: string;
  methodType: PaymentMethodType;
  defaultFinancialAccountId: string | null;
  defaultFinancialAccount: {
    id: string;
    name: string;
    accountType: FinancialAccountType;
    providerName: string | null;
  } | null;
}

export interface FinancialTransactionItem {
  id: string;
  referenceNo: string;
  txType: FinancialTransactionType;
  txDate: string;
  amount: string;
  taxAmount: string;
  interestAmount: string;
  currency: string;
  description: string;
  counterpartyName: string | null;
  approvalStatus: TransactionApprovalStatus;
  rejectionReason: string | null;
  branch: { id: string; code: string; name: string };
  category: { id: string; name: string; kind: TransactionCategoryKind } | null;
  paymentMethod: { id: string; name: string; methodType: PaymentMethodType } | null;
  financialAccount: { id: string; name: string; accountType: FinancialAccountType; providerName: string | null };
  targetFinancialAccount: { id: string; name: string; accountType: FinancialAccountType; providerName: string | null } | null;
  journalEntry: { id: string; entryNumber: string; status: string; entryDate: string } | null;
}

export interface ReconciliationItem {
  id: string;
  statementDate: string;
  statementClosingBalance: string;
  ledgerBalance: string;
  difference: string;
  notes: string | null;
  status: 'IN_PROGRESS' | 'COMPLETED';
  completedAt: string | null;
  financialAccount: { id: string; name: string; accountType: FinancialAccountType; providerName: string | null };
  reconciledByUser: { id: string; fullName: string };
}

export interface CashFlowSummaryResponse {
  startDate: string | null;
  endDate: string | null;
  totalInflows: string;
  totalOutflows: string;
  netCashMovement: string;
  cashBalance: string;
  bankBalance: string;
  mobileMoneyBalance: string;
  totalLiquidCash: string;
}

export interface ReportLine {
  code: string;
  name: string;
  amount: string;
}

export interface IncomeStatementResponse {
  startDate: string | null;
  endDate: string | null;
  revenueLines: ReportLine[];
  cogsLines: ReportLine[];
  operatingExpenseLines: ReportLine[];
  otherExpenseLines: ReportLine[];
  totals: {
    netRevenue: string;
    cogs: string;
    grossProfit: string;
    grossMarginPercent: string | null;
    operatingExpenses: string;
    operatingProfit: string;
    operatingMarginPercent: string | null;
    otherExpenses: string;
    netProfit: string;
    netMarginPercent: string | null;
  };
}

export interface BalanceSheetResponse {
  asOfDate: string | null;
  assets: ReportLine[];
  liabilities: ReportLine[];
  equity: ReportLine[];
  totals: {
    totalAssets: string;
    totalLiabilities: string;
    totalEquity: string;
    totalLiabilitiesAndEquity: string;
    difference: string;
    isBalanced: boolean;
  };
}

export interface CashFlowStatementResponse {
  startDate: string | null;
  endDate: string | null;
  openingCash: string;
  operatingActivities: { inflows: string; outflows: string; netCash: string };
  investingActivities: { inflows: string; outflows: string; netCash: string };
  financingActivities: { inflows: string; outflows: string; netCash: string };
  netCashChange: string;
  closingCash: string;
}

export interface ExpenseReportResponse {
  startDate: string | null;
  endDate: string | null;
  totalExpenses: string;
  items: Array<{ code: string; name: string; amount: string; sharePercent: string }>;
}

export interface TaxSummaryResponse {
  startDate: string | null;
  endDate: string | null;
  inputVatReceivable: string;
  outputVatPayable: string;
  netVatPayable: string;
  withholdingReceivable: string;
  withholdingPayable: string;
  disclaimer: string;
}

export interface DashboardOverviewResponse {
  kpis: {
    netRevenue: string;
    cogs: string;
    grossProfit: string;
    operatingExpenses: string;
    netProfit: string;
    netMarginPercent: string | null;
    cashBalance: string;
    bankBalance: string;
    mobileMoneyBalance: string;
    totalLiquidCash: string;
    receivablesBalance: string;
    payablesBalance: string;
    isBalanceSheetBalanced: boolean;
  };
  monthlyTrend: Array<{
    month: string;
    revenue: string;
    expenses: string;
    profit: string;
  }>;
  expenseBreakdown: Array<{ code: string; name: string; amount: string; sharePercent: string }>;
  recentTransactions: Array<{
    id: string;
    referenceNo: string;
    txType: FinancialTransactionType;
    txDate: string;
    amount: string;
    description: string;
    approvalStatus: TransactionApprovalStatus;
    branch: { id: string; code: string; name: string };
    categoryName: string | null;
    accountName: string;
  }>;
}

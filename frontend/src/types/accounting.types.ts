export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
export type NormalBalance = 'DEBIT' | 'CREDIT';
export type AccountingPeriodStatus = 'OPEN' | 'CLOSED' | 'LOCKED';
export type JournalEntryStatus = 'DRAFT' | 'POSTED' | 'REVERSED';
export type JournalSourceType =
  | 'MANUAL'
  | 'OPENING_BALANCE'
  | 'TRANSACTION'
  | 'SALE'
  | 'PURCHASE'
  | 'PAYMENT'
  | 'INVENTORY_ADJUSTMENT'
  | 'STOCK_TRANSFER'
  | 'REVERSAL'
  | 'CLOSING';

export interface AccountItem {
  id: string;
  businessId: string;
  code: string;
  name: string;
  type: AccountType;
  subType: string | null;
  normalBalance: NormalBalance;
  parentId: string | null;
  description: string | null;
  isSystem: boolean;
  isControlAccount: boolean;
  isActive: boolean;
}

export interface AccountingPeriodItem {
  id: string;
  businessId: string;
  name: string;
  startDate: string;
  endDate: string;
  status: AccountingPeriodStatus;
  closedAt: string | null;
  reopenedAt: string | null;
  reopenReason: string | null;
  entryCount: number;
  closedByUser: { id: string; fullName: string } | null;
  reopenedByUser: { id: string; fullName: string } | null;
}

export interface JournalEntryLineItem {
  id: string;
  lineNumber: number;
  accountId: string;
  account: {
    id: string;
    code: string;
    name: string;
    type: AccountType;
    normalBalance: NormalBalance;
  };
  branchId: string;
  branch: { id: string; code: string; name: string };
  debitAmount: string;
  creditAmount: string;
  description: string | null;
}

export interface JournalEntryItem {
  id: string;
  businessId: string;
  branchId: string;
  branch: { id: string; code: string; name: string };
  periodId: string;
  period: { id: string; name: string; status: AccountingPeriodStatus; startDate: string; endDate: string };
  entryNumber: string;
  entryDate: string;
  description: string;
  sourceType: JournalSourceType;
  sourceId: string | null;
  status: JournalEntryStatus;
  isAdjusting: boolean;
  reversesEntryId: string | null;
  reversesEntry: { id: string; entryNumber: string; entryDate: string } | null;
  reversedByEntryId: string | null;
  reversedByEntry: { id: string; entryNumber: string; entryDate: string } | null;
  reversalReason: string | null;
  totalDebit: string;
  totalCredit: string;
  isBalanced: boolean;
  createdByUser: { id: string; fullName: string; email: string };
  postedByUser: { id: string; fullName: string; email: string } | null;
  postedAt: string | null;
  createdAt: string;
  lines: JournalEntryLineItem[];
}

export interface GeneralLedgerRow {
  lineId: string;
  journalEntryId: string;
  entryNumber: string;
  entryDate: string;
  sourceType: JournalSourceType;
  entryStatus: JournalEntryStatus;
  description: string;
  branch: { id: string; code: string; name: string };
  debitAmount: string;
  creditAmount: string;
  runningBalance: string;
}

export interface GeneralLedgerResponse {
  account: {
    id: string;
    code: string;
    name: string;
    type: AccountType;
    normalBalance: NormalBalance;
  };
  openingBalance: string;
  closingBalance: string;
  totalDebits: string;
  totalCredits: string;
  data: GeneralLedgerRow[];
  meta: { page: number; limit: number; totalItems: number; totalPages: number };
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  periodDebits: string;
  periodCredits: string;
  debitBalance: string;
  creditBalance: string;
}

export interface TrialBalanceResponse {
  startDate: string | null;
  asOfDate: string | null;
  branchId: string | null;
  isConsolidated: boolean;
  accounts: TrialBalanceRow[];
  totalDebits: string;
  totalCredits: string;
  difference: string;
  isBalanced: boolean;
  interBranchClearingBalance: string;
  interBranchBalanced: boolean;
}

export interface StatementSummaryResponse {
  startDate: string | null;
  endDate: string | null;
  branchId: string | null;
  incomeStatement: {
    grossRevenue: string;
    contraRevenue: string;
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
  balanceSheet: {
    totalAssets: string;
    totalLiabilities: string;
    equityBeforeEarnings: string;
    accumulatedNetProfit: string;
    totalEquity: string;
    totalLiabilitiesAndEquity: string;
    difference: string;
    isBalanced: boolean;
  };
}

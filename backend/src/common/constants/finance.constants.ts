import { SYSTEM_ACCOUNT_CODES } from './coa.constants';

export type CategoryKindValue =
  | 'INCOME'
  | 'EXPENSE'
  | 'TRANSFER'
  | 'EQUITY'
  | 'LOAN'
  | 'ASSET'
  | 'LIABILITY';

export type FinancialAccountTypeValue = 'CASH' | 'BANK' | 'MOBILE_MONEY';
export type PaymentMethodTypeValue = 'CASH' | 'BANK_TRANSFER' | 'TELEBIRR' | 'CBE_BIRR' | 'OTHER';

export interface DefaultCategoryTemplate {
  name: string;
  kind: CategoryKindValue;
  glAccountCode: string;
}

export interface DefaultFinancialAccountTemplate {
  name: string;
  accountType: FinancialAccountTypeValue;
  providerName: string;
  glAccountCode: string;
}

export interface DefaultPaymentMethodTemplate {
  name: string;
  methodType: PaymentMethodTypeValue;
  defaultFinancialAccountName: string;
}

export const DEFAULT_TRANSACTION_CATEGORIES: DefaultCategoryTemplate[] = [
  { name: 'Sales Income', kind: 'INCOME', glAccountCode: SYSTEM_ACCOUNT_CODES.SALES_REVENUE },
  { name: 'Service Income', kind: 'INCOME', glAccountCode: SYSTEM_ACCOUNT_CODES.SERVICE_REVENUE },
  { name: 'Other Income', kind: 'INCOME', glAccountCode: SYSTEM_ACCOUNT_CODES.OTHER_INCOME },

  { name: 'Rent', kind: 'EXPENSE', glAccountCode: SYSTEM_ACCOUNT_CODES.RENT_EXPENSE },
  { name: 'Salaries & Wages', kind: 'EXPENSE', glAccountCode: SYSTEM_ACCOUNT_CODES.SALARIES_EXPENSE },
  { name: 'Utilities', kind: 'EXPENSE', glAccountCode: SYSTEM_ACCOUNT_CODES.UTILITIES_EXPENSE },
  { name: 'Transport & Delivery', kind: 'EXPENSE', glAccountCode: SYSTEM_ACCOUNT_CODES.TRANSPORT_EXPENSE },
  { name: 'Marketing & Supplies', kind: 'EXPENSE', glAccountCode: SYSTEM_ACCOUNT_CODES.MARKETING_SUPPLIES },
  { name: 'Bank Fees & Other', kind: 'EXPENSE', glAccountCode: SYSTEM_ACCOUNT_CODES.INTEREST_OTHER_EXPENSE },

  { name: 'Internal Transfer', kind: 'TRANSFER', glAccountCode: SYSTEM_ACCOUNT_CODES.BANK_ACCOUNTS },
  { name: 'Owner Capital Injection', kind: 'EQUITY', glAccountCode: SYSTEM_ACCOUNT_CODES.OWNERS_CAPITAL },
  { name: 'Owner Withdrawal', kind: 'EQUITY', glAccountCode: SYSTEM_ACCOUNT_CODES.OWNERS_DRAWINGS },
  { name: 'Business Loan', kind: 'LOAN', glAccountCode: SYSTEM_ACCOUNT_CODES.LOANS_PAYABLE },
  { name: 'Equipment & Fixed Assets', kind: 'ASSET', glAccountCode: SYSTEM_ACCOUNT_CODES.FIXED_ASSETS },
  { name: 'Accrued Liability Settlement', kind: 'LIABILITY', glAccountCode: SYSTEM_ACCOUNT_CODES.ACCRUED_EXPENSES },
];

export const DEFAULT_FINANCIAL_ACCOUNTS: DefaultFinancialAccountTemplate[] = [
  {
    name: 'Main Cash Register',
    accountType: 'CASH',
    providerName: 'Cash Drawer',
    glAccountCode: SYSTEM_ACCOUNT_CODES.CASH_ON_HAND,
  },
  {
    name: 'Commercial Bank Account',
    accountType: 'BANK',
    providerName: 'Commercial Bank of Ethiopia',
    glAccountCode: SYSTEM_ACCOUNT_CODES.BANK_ACCOUNTS,
  },
  {
    name: 'Telebirr Business Wallet',
    accountType: 'MOBILE_MONEY',
    providerName: 'Telebirr',
    glAccountCode: SYSTEM_ACCOUNT_CODES.MOBILE_MONEY,
  },
  {
    name: 'CBE Birr Wallet',
    accountType: 'MOBILE_MONEY',
    providerName: 'CBE Birr',
    glAccountCode: SYSTEM_ACCOUNT_CODES.MOBILE_MONEY,
  },
];

export const DEFAULT_PAYMENT_METHODS: DefaultPaymentMethodTemplate[] = [
  { name: 'Cash', methodType: 'CASH', defaultFinancialAccountName: 'Main Cash Register' },
  {
    name: 'Bank Transfer',
    methodType: 'BANK_TRANSFER',
    defaultFinancialAccountName: 'Commercial Bank Account',
  },
  {
    name: 'Telebirr',
    methodType: 'TELEBIRR',
    defaultFinancialAccountName: 'Telebirr Business Wallet',
  },
  {
    name: 'CBE Birr',
    methodType: 'CBE_BIRR',
    defaultFinancialAccountName: 'CBE Birr Wallet',
  },
];

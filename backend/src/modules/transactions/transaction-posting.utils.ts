import { UnprocessableEntityException } from '@nestjs/common';
import { FinancialTransactionType } from '@prisma/client';
import Decimal from 'decimal.js';
import { SYSTEM_ACCOUNT_CODES } from '../../common/constants/coa.constants';
import { formatMoneyDb, toDecimal } from '../../common/utils/decimal.utils';
import { RawJournalLineInput } from '../accounting/accounting-engine.service';

export interface BuildTransactionLinesInput {
  txType: FinancialTransactionType;
  branchId: string;
  amount: string;
  taxAmount?: string;
  interestAmount?: string;
  description: string;
  sourceGlAccountId: string;
  targetGlAccountId?: string | null;
  categoryGlAccountId?: string | null;
  systemAccountIdsByCode: Record<string, string>;
}

/**
 * Pure deterministic builder translating each of the 9 Everwise financial transaction types
 * into strictly balanced double-entry journal lines (zero floating-point math).
 */
export function buildJournalLinesForTransaction(
  input: BuildTransactionLinesInput,
): RawJournalLineInput[] {
  const gross = toDecimal(input.amount).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  const tax = toDecimal(input.taxAmount ?? '0').toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  const interest = toDecimal(input.interestAmount ?? '0').toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

  if (gross.lessThanOrEqualTo(0)) {
    throw new UnprocessableEntityException({
      errorCode: 'TRANSACTION_INVALID_AMOUNT',
      message: 'Transaction amount must be greater than zero.',
    });
  }
  if (tax.isNegative() || tax.greaterThanOrEqualTo(gross)) {
    throw new UnprocessableEntityException({
      errorCode: 'TRANSACTION_INVALID_TAX',
      message: 'taxAmount must be non-negative and strictly less than total amount.',
    });
  }
  if (interest.isNegative() || interest.greaterThanOrEqualTo(gross)) {
    throw new UnprocessableEntityException({
      errorCode: 'TRANSACTION_INVALID_INTEREST',
      message: 'interestAmount must be non-negative and strictly less than total amount.',
    });
  }

  const net = gross.minus(tax).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  const sys = (code: string): string => {
    const id = input.systemAccountIdsByCode[code];
    if (!id) {
      throw new UnprocessableEntityException({
        errorCode: 'SYSTEM_ACCOUNT_MISSING',
        message: `Required system GL account ${code} is missing from this business Chart of Accounts.`,
      });
    }
    return id;
  };

  const debit = (accountId: string, amount: Decimal, desc?: string): RawJournalLineInput => ({
    accountId,
    branchId: input.branchId,
    debitAmount: formatMoneyDb(amount),
    creditAmount: '0.0000',
    description: desc ?? input.description,
  });

  const credit = (accountId: string, amount: Decimal, desc?: string): RawJournalLineInput => ({
    accountId,
    branchId: input.branchId,
    debitAmount: '0.0000',
    creditAmount: formatMoneyDb(amount),
    description: desc ?? input.description,
  });

  switch (input.txType) {
    case 'INCOME': {
      const revenueAcct = input.categoryGlAccountId ?? sys(SYSTEM_ACCOUNT_CODES.SALES_REVENUE);
      const lines = [debit(input.sourceGlAccountId, gross), credit(revenueAcct, net)];
      if (tax.greaterThan(0)) {
        lines.push(credit(sys(SYSTEM_ACCOUNT_CODES.OUTPUT_VAT_PAYABLE), tax, `VAT on ${input.description}`));
      }
      return lines;
    }

    case 'EXPENSE': {
      const expenseAcct = input.categoryGlAccountId ?? sys(SYSTEM_ACCOUNT_CODES.MARKETING_SUPPLIES);
      const lines = [debit(expenseAcct, net)];
      if (tax.greaterThan(0)) {
        lines.push(debit(sys(SYSTEM_ACCOUNT_CODES.INPUT_VAT_RECEIVABLE), tax, `Input VAT on ${input.description}`));
      }
      lines.push(credit(input.sourceGlAccountId, gross));
      return lines;
    }

    case 'CAPITAL_CONTRIBUTION': {
      // Owner capital is Equity — never Revenue
      const equityAcct = sys(SYSTEM_ACCOUNT_CODES.OWNERS_CAPITAL);
      return [debit(input.sourceGlAccountId, gross), credit(equityAcct, gross)];
    }

    case 'OWNER_WITHDRAWAL': {
      // Owner drawings are Contra-Equity — never Operating Expense
      const drawingsAcct = sys(SYSTEM_ACCOUNT_CODES.OWNERS_DRAWINGS);
      return [debit(drawingsAcct, gross), credit(input.sourceGlAccountId, gross)];
    }

    case 'LOAN_RECEIVED': {
      // Loans received are Liabilities — never Revenue
      const loanAcct = sys(SYSTEM_ACCOUNT_CODES.LOANS_PAYABLE);
      return [debit(input.sourceGlAccountId, gross), credit(loanAcct, gross)];
    }

    case 'LOAN_REPAYMENT': {
      const principal = gross.minus(interest).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
      const lines: RawJournalLineInput[] = [];
      if (principal.greaterThan(0)) {
        lines.push(debit(sys(SYSTEM_ACCOUNT_CODES.LOANS_PAYABLE), principal, `Loan principal: ${input.description}`));
      }
      if (interest.greaterThan(0)) {
        lines.push(
          debit(sys(SYSTEM_ACCOUNT_CODES.INTEREST_OTHER_EXPENSE), interest, `Loan interest: ${input.description}`),
        );
      }
      lines.push(credit(input.sourceGlAccountId, gross));
      return lines;
    }

    case 'TRANSFER': {
      if (!input.targetGlAccountId) {
        throw new UnprocessableEntityException({
          errorCode: 'TRANSFER_TARGET_REQUIRED',
          message: 'A target financial account is required for TRANSFER transactions.',
        });
      }
      return [debit(input.targetGlAccountId, gross), credit(input.sourceGlAccountId, gross)];
    }

    case 'ASSET_PURCHASE': {
      const assetAcct = input.categoryGlAccountId ?? sys(SYSTEM_ACCOUNT_CODES.FIXED_ASSETS);
      const lines = [debit(assetAcct, net)];
      if (tax.greaterThan(0)) {
        lines.push(debit(sys(SYSTEM_ACCOUNT_CODES.INPUT_VAT_RECEIVABLE), tax, `Input VAT on ${input.description}`));
      }
      lines.push(credit(input.sourceGlAccountId, gross));
      return lines;
    }

    case 'LIABILITY_SETTLEMENT': {
      const liabAcct = input.categoryGlAccountId ?? sys(SYSTEM_ACCOUNT_CODES.ACCRUED_EXPENSES);
      return [debit(liabAcct, gross), credit(input.sourceGlAccountId, gross)];
    }
  }
}

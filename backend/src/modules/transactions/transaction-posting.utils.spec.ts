import { UnprocessableEntityException } from '@nestjs/common';
import { SYSTEM_ACCOUNT_CODES } from '../../common/constants/coa.constants';
import { isBalancedJournal } from '../../common/utils/decimal.utils';
import { buildJournalLinesForTransaction } from './transaction-posting.utils';

describe('buildJournalLinesForTransaction (All 9 Transaction Types)', () => {
  const branchId = '11111111-1111-4111-8111-111111111111';
  const cashGl = 'gl-1010';
  const bankGl = 'gl-1020';
  const mobileGl = 'gl-1030';
  const sysMap: Record<string, string> = Object.fromEntries(
    Object.values(SYSTEM_ACCOUNT_CODES).map((code) => [code, `gl-${code}`]),
  );

  function assertBalanced(lines: ReturnType<typeof buildJournalLinesForTransaction>) {
    expect(
      isBalancedJournal(
        lines.map((l) => l.debitAmount),
        lines.map((l) => l.creditAmount),
      ),
    ).toBe(true);
  }

  it('builds balanced INCOME entry with optional Output VAT', () => {
    const lines = buildJournalLinesForTransaction({
      txType: 'INCOME',
      branchId,
      amount: '11500.0000',
      taxAmount: '1500.0000',
      description: 'Cash sale with VAT',
      sourceGlAccountId: cashGl,
      categoryGlAccountId: 'gl-4010',
      systemAccountIdsByCode: sysMap,
    });
    assertBalanced(lines);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ accountId: 'gl-1010', debitAmount: '11500.0000' });
    expect(lines[1]).toMatchObject({ accountId: 'gl-4010', creditAmount: '10000.0000' });
    expect(lines[2]).toMatchObject({ accountId: 'gl-2100', creditAmount: '1500.0000' });
  });

  it('builds balanced EXPENSE entry with Input VAT', () => {
    const lines = buildJournalLinesForTransaction({
      txType: 'EXPENSE',
      branchId,
      amount: '2300.0000',
      taxAmount: '300.0000',
      description: 'Shop supplies',
      sourceGlAccountId: cashGl,
      categoryGlAccountId: 'gl-6050',
      systemAccountIdsByCode: sysMap,
    });
    assertBalanced(lines);
    expect(lines[0]).toMatchObject({ accountId: 'gl-6050', debitAmount: '2000.0000' });
    expect(lines[1]).toMatchObject({ accountId: 'gl-1300', debitAmount: '300.0000' });
    expect(lines[2]).toMatchObject({ accountId: 'gl-1010', creditAmount: '2300.0000' });
  });

  it('posts CAPITAL_CONTRIBUTION to Equity (3010), never Revenue', () => {
    const lines = buildJournalLinesForTransaction({
      txType: 'CAPITAL_CONTRIBUTION',
      branchId,
      amount: '200000.00',
      description: 'Owner capital injection',
      sourceGlAccountId: bankGl,
      systemAccountIdsByCode: sysMap,
    });
    assertBalanced(lines);
    expect(lines[1]).toMatchObject({ accountId: 'gl-3010', creditAmount: '200000.0000' });
  });

  it('posts OWNER_WITHDRAWAL to Contra-Equity Drawings (3020), never Expense', () => {
    const lines = buildJournalLinesForTransaction({
      txType: 'OWNER_WITHDRAWAL',
      branchId,
      amount: '15000.00',
      description: 'Owner drawing',
      sourceGlAccountId: cashGl,
      systemAccountIdsByCode: sysMap,
    });
    assertBalanced(lines);
    expect(lines[0]).toMatchObject({ accountId: 'gl-3020', debitAmount: '15000.0000' });
  });

  it('posts LOAN_RECEIVED to Liability (2300), never Revenue', () => {
    const lines = buildJournalLinesForTransaction({
      txType: 'LOAN_RECEIVED',
      branchId,
      amount: '100000.00',
      description: 'CBE SME Loan',
      sourceGlAccountId: bankGl,
      systemAccountIdsByCode: sysMap,
    });
    assertBalanced(lines);
    expect(lines[1]).toMatchObject({ accountId: 'gl-2300', creditAmount: '100000.0000' });
  });

  it('splits LOAN_REPAYMENT cleanly into principal (2300) and interest expense (6900)', () => {
    const lines = buildJournalLinesForTransaction({
      txType: 'LOAN_REPAYMENT',
      branchId,
      amount: '11200.00',
      interestAmount: '1200.00',
      description: 'Monthly loan installment',
      sourceGlAccountId: bankGl,
      systemAccountIdsByCode: sysMap,
    });
    assertBalanced(lines);
    expect(lines[0]).toMatchObject({ accountId: 'gl-2300', debitAmount: '10000.0000' });
    expect(lines[1]).toMatchObject({ accountId: 'gl-6900', debitAmount: '1200.0000' });
    expect(lines[2]).toMatchObject({ accountId: 'gl-1020', creditAmount: '11200.0000' });
  });

  it('builds asset-to-asset TRANSFER without touching P&L', () => {
    const lines = buildJournalLinesForTransaction({
      txType: 'TRANSFER',
      branchId,
      amount: '25000.00',
      description: 'Telebirr to Bank settlement',
      sourceGlAccountId: mobileGl,
      targetGlAccountId: bankGl,
      systemAccountIdsByCode: sysMap,
    });
    assertBalanced(lines);
    expect(lines[0]).toMatchObject({ accountId: 'gl-1020', debitAmount: '25000.0000' });
    expect(lines[1]).toMatchObject({ accountId: 'gl-1030', creditAmount: '25000.0000' });
  });

  it('builds ASSET_PURCHASE and LIABILITY_SETTLEMENT balanced entries', () => {
    const assetLines = buildJournalLinesForTransaction({
      txType: 'ASSET_PURCHASE',
      branchId,
      amount: '34500.00',
      taxAmount: '4500.00',
      description: 'New POS terminal',
      sourceGlAccountId: bankGl,
      systemAccountIdsByCode: sysMap,
    });
    assertBalanced(assetLines);
    expect(assetLines[0]).toMatchObject({ accountId: 'gl-1500', debitAmount: '30000.0000' });

    const liabLines = buildJournalLinesForTransaction({
      txType: 'LIABILITY_SETTLEMENT',
      branchId,
      amount: '8000.00',
      description: 'Pay accrued salaries',
      sourceGlAccountId: bankGl,
      systemAccountIdsByCode: sysMap,
    });
    assertBalanced(liabLines);
    expect(liabLines[0]).toMatchObject({ accountId: 'gl-2200', debitAmount: '8000.0000' });
  });

  it('rejects TRANSFER missing target account and invalid tax/interest bounds', () => {
    expect(() =>
      buildJournalLinesForTransaction({
        txType: 'TRANSFER',
        branchId,
        amount: '100',
        description: 'Bad transfer',
        sourceGlAccountId: cashGl,
        systemAccountIdsByCode: sysMap,
      }),
    ).toThrow(UnprocessableEntityException);

    expect(() =>
      buildJournalLinesForTransaction({
        txType: 'EXPENSE',
        branchId,
        amount: '100',
        taxAmount: '100',
        description: 'Tax equals total',
        sourceGlAccountId: cashGl,
        systemAccountIdsByCode: sysMap,
      }),
    ).toThrow(UnprocessableEntityException);
  });
});

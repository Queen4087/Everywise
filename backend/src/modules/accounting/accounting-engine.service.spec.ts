import { UnprocessableEntityException } from '@nestjs/common';
import { DEFAULT_ETHIOPIAN_SME_COA } from '../../common/constants/coa.constants';
import {
  formatMoneyDb,
  formatPercentSafe,
  parseDateOnlyUtc,
  toIsoDateOnly,
} from '../../common/utils/decimal.utils';
import { AccountingEngineService } from './accounting-engine.service';

describe('AccountingEngineService (Double-Entry Invariants)', () => {
  const engine = new AccountingEngineService();
  const branchId = '11111111-1111-4111-8111-111111111111';
  const cashId = '22222222-2222-4222-8222-222222222222';
  const revenueId = '33333333-3333-4333-8333-333333333333';
  const vatId = '44444444-4444-4444-8444-444444444444';

  it('defines the 30-account default Ethiopian SME Chart of Accounts with unique codes', () => {
    expect(DEFAULT_ETHIOPIAN_SME_COA).toHaveLength(30);
    const codes = new Set(DEFAULT_ETHIOPIAN_SME_COA.map((a) => a.code));
    expect(codes.size).toBe(30);
  });

  it('accepts balanced multi-line journal entries with exact 4-decimal precision', () => {
    // Credit Sale with 15% VAT: Dr AR 11,500.00 / Cr Sales 10,000.00 / Cr Output VAT 1,500.00
    const validated = engine.validateAndNormalizeLines(
      [
        { accountId: cashId, debitAmount: '11500.0000', creditAmount: '0' },
        { accountId: revenueId, debitAmount: '0.0000', creditAmount: '10000.00' },
        { accountId: vatId, debitAmount: '0', creditAmount: '1500' },
      ],
      branchId,
    );

    expect(validated.lines).toHaveLength(3);
    expect(formatMoneyDb(validated.totalDebit)).toBe('11500.0000');
    expect(formatMoneyDb(validated.totalCredit)).toBe('11500.0000');
  });

  it('avoids floating-point drift on fractional ETB splits (0.1 + 0.2 === 0.3)', () => {
    const validated = engine.validateAndNormalizeLines(
      [
        { accountId: cashId, debitAmount: '0.3000', creditAmount: '0' },
        { accountId: revenueId, debitAmount: '0', creditAmount: '0.1' },
        { accountId: vatId, debitAmount: '0', creditAmount: '0.2' },
      ],
      branchId,
    );
    expect(formatMoneyDb(validated.totalDebit)).toBe('0.3000');
    expect(formatMoneyDb(validated.totalCredit)).toBe('0.3000');
  });

  it('rejects unbalanced journal entries by even ETB 0.0001', () => {
    expect(() =>
      engine.validateAndNormalizeLines(
        [
          { accountId: cashId, debitAmount: '10000.0000', creditAmount: '0' },
          { accountId: revenueId, debitAmount: '0', creditAmount: '9999.9999' },
        ],
        branchId,
      ),
    ).toThrow(UnprocessableEntityException);
  });

  it('rejects entries with fewer than 2 lines', () => {
    expect(() =>
      engine.validateAndNormalizeLines(
        [{ accountId: cashId, debitAmount: '100.00', creditAmount: '0' }],
        branchId,
      ),
    ).toThrow(UnprocessableEntityException);
  });

  it('rejects zero-value and dual-sided lines', () => {
    expect(() =>
      engine.validateAndNormalizeLines(
        [
          { accountId: cashId, debitAmount: '0', creditAmount: '0' },
          { accountId: revenueId, debitAmount: '0', creditAmount: '100' },
        ],
        branchId,
      ),
    ).toThrow(UnprocessableEntityException);

    expect(() =>
      engine.validateAndNormalizeLines(
        [
          { accountId: cashId, debitAmount: '100', creditAmount: '50' },
          { accountId: revenueId, debitAmount: '0', creditAmount: '50' },
        ],
        branchId,
      ),
    ).toThrow(UnprocessableEntityException);
  });

  it('rejects negative amounts and >4 decimal precision inputs', () => {
    expect(() =>
      engine.validateAndNormalizeLines(
        [
          { accountId: cashId, debitAmount: '-100.00', creditAmount: '0' },
          { accountId: revenueId, debitAmount: '0', creditAmount: '-100.00' },
        ],
        branchId,
      ),
    ).toThrow(UnprocessableEntityException);

    expect(() =>
      engine.validateAndNormalizeLines(
        [
          { accountId: cashId, debitAmount: '100.12345', creditAmount: '0' },
          { accountId: revenueId, debitAmount: '0', creditAmount: '100.12345' },
        ],
        branchId,
      ),
    ).toThrow(UnprocessableEntityException);
  });

  it('computes normal-balance signed deltas correctly for DEBIT and CREDIT accounts', () => {
    expect(engine.computeSignedDelta('DEBIT', '1000.0000', '250.0000').toFixed(4)).toBe('750.0000');
    expect(engine.computeSignedDelta('CREDIT', '250.0000', '1000.0000').toFixed(4)).toBe('750.0000');
    expect(engine.computeSignedDelta('DEBIT', '0', '100.0000').toFixed(4)).toBe('-100.0000');
  });

  it('enforces period lock via requireOpenPeriod', async () => {
    const mockTxClosed = {
      accountingPeriod: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'p1',
          name: 'November 2026',
          status: 'CLOSED',
        }),
      },
    } as never;

    await expect(
      engine.requireOpenPeriod(mockTxClosed, 'biz-1', parseDateOnlyUtc('2026-11-15')),
    ).rejects.toThrow(UnprocessableEntityException);

    const mockTxMissing = {
      accountingPeriod: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as never;

    await expect(
      engine.requireOpenPeriod(mockTxMissing, 'biz-1', parseDateOnlyUtc('2030-01-01')),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('generates 12 monthly periods following Ethiopian fiscal year starting in July (month 7)', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 12 });
    const mockTx = { accountingPeriod: { createMany } } as never;

    const count = await engine.generateFiscalYearPeriods(mockTx, 'biz-1', 7, 2026);
    expect(count).toBe(12);
    const data = createMany.mock.calls[0][0].data as Array<{
      name: string;
      startDate: Date;
      endDate: Date;
    }>;
    expect(data).toHaveLength(12);
    expect(data[0].name).toBe('July 2026');
    expect(toIsoDateOnly(data[0].startDate)).toBe('2026-07-01');
    expect(toIsoDateOnly(data[0].endDate)).toBe('2026-07-31');
    expect(data[11].name).toBe('June 2027');
    expect(toIsoDateOnly(data[11].startDate)).toBe('2027-06-01');
    expect(toIsoDateOnly(data[11].endDate)).toBe('2027-06-30');
  });

  it('formats percentages safely without division-by-zero NaN/Infinity', () => {
    expect(formatPercentSafe('170000', '450000')).toBe('37.78');
    expect(formatPercentSafe('85000', '450000')).toBe('18.89');
    expect(formatPercentSafe('100', '0')).toBeNull();
  });
});

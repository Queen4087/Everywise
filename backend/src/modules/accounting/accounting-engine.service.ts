import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AccountingPeriod,
  AccountType,
  JournalEntryStatus,
  JournalSourceType,
  NormalBalance,
  Prisma,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { DEFAULT_ETHIOPIAN_SME_COA } from '../../common/constants/coa.constants';
import {
  assertValidMoneyString,
  formatMoneyDb,
  parseDateOnlyUtc,
  sumDecimals,
  toDecimal,
  toIsoDateOnly,
} from '../../common/utils/decimal.utils';

export type PrismaTx = Prisma.TransactionClient;

export interface RawJournalLineInput {
  accountId: string;
  branchId?: string;
  debitAmount: string;
  creditAmount: string;
  description?: string;
  partyType?: string;
  partyId?: string;
}

export interface NormalizedJournalLine {
  accountId: string;
  branchId: string;
  lineNumber: number;
  debitAmount: Decimal;
  creditAmount: Decimal;
  description: string | null;
  partyType: string | null;
  partyId: string | null;
}

export interface ValidatedJournalSummary {
  lines: NormalizedJournalLine[];
  totalDebit: Decimal;
  totalCredit: Decimal;
}

export interface CreateJournalInTxParams {
  businessId: string;
  branchId: string;
  entryDate: string;
  description: string;
  sourceType?: JournalSourceType;
  sourceId?: string;
  isAdjusting?: boolean;
  postImmediately?: boolean;
  reversesEntryId?: string;
  createdByUserId: string;
  lines: RawJournalLineInput[];
}

export const JOURNAL_ENTRY_INCLUDE = {
  branch: { select: { id: true, code: true, name: true } },
  period: { select: { id: true, name: true, status: true, startDate: true, endDate: true } },
  createdByUser: { select: { id: true, fullName: true, email: true } },
  postedByUser: { select: { id: true, fullName: true, email: true } },
  reversesEntry: { select: { id: true, entryNumber: true, entryDate: true } },
  reversedByEntry: { select: { id: true, entryNumber: true, entryDate: true } },
  lines: {
    orderBy: { lineNumber: 'asc' as const },
    include: {
      account: { select: { id: true, code: true, name: true, type: true, normalBalance: true } },
      branch: { select: { id: true, code: true, name: true } },
    },
  },
} satisfies Prisma.JournalEntryInclude;

export type LoadedJournalEntry = Prisma.JournalEntryGetPayload<{
  include: typeof JOURNAL_ENTRY_INCLUDE;
}>;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

@Injectable()
export class AccountingEngineService {
  /**
   * Default normal balance for each accounting element type.
   */
  defaultNormalBalanceForType(type: AccountType): NormalBalance {
    return type === 'ASSET' || type === 'EXPENSE' ? 'DEBIT' : 'CREDIT';
  }

  /**
   * Idempotently seed the 30-account Ethiopian SME Chart of Accounts template for a business.
   */
  async seedDefaultChartOfAccounts(tx: PrismaTx, businessId: string): Promise<number> {
    const result = await tx.account.createMany({
      data: DEFAULT_ETHIOPIAN_SME_COA.map((acct) => ({
        businessId,
        code: acct.code,
        name: acct.name,
        type: acct.type,
        subType: acct.subType,
        normalBalance: acct.normalBalance,
        isControlAccount: acct.isControlAccount,
        description: acct.description,
        isSystem: true,
        isActive: true,
      })),
      skipDuplicates: true,
    });
    return result.count;
  }

  /**
   * Idempotently generate 12 monthly accounting periods for a fiscal year starting at (startYear, fiscalYearStartMonth).
   */
  async generateFiscalYearPeriods(
    tx: PrismaTx,
    businessId: string,
    fiscalYearStartMonth: number,
    startYear: number,
  ): Promise<number> {
    const safeStartMonth = Math.min(Math.max(fiscalYearStartMonth, 1), 12);
    const rows: Prisma.AccountingPeriodCreateManyInput[] = [];

    for (let i = 0; i < 12; i++) {
      const totalMonths = safeStartMonth - 1 + i;
      const year = startYear + Math.floor(totalMonths / 12);
      const monthIndex = totalMonths % 12; // 0-based
      const startDate = new Date(Date.UTC(year, monthIndex, 1));
      const endDate = new Date(Date.UTC(year, monthIndex + 1, 0));
      rows.push({
        businessId,
        name: `${MONTH_NAMES[monthIndex]} ${year}`,
        startDate,
        endDate,
        status: 'OPEN',
      });
    }

    const result = await tx.accountingPeriod.createMany({
      data: rows,
      skipDuplicates: true,
    });
    return result.count;
  }

  /**
   * Ensure the 12 monthly periods covering the business's active fiscal year exist.
   */
  async ensureCurrentFiscalYearPeriods(
    tx: PrismaTx,
    businessId: string,
    fiscalYearStartMonth: number,
    referenceDate: Date = new Date(),
  ): Promise<number> {
    const refMonth = referenceDate.getUTCMonth() + 1;
    const refYear = referenceDate.getUTCFullYear();
    const startYear = refMonth < fiscalYearStartMonth ? refYear - 1 : refYear;
    return this.generateFiscalYearPeriods(tx, businessId, fiscalYearStartMonth, startYear);
  }

  /**
   * Pure deterministic validation of double-entry journal lines.
   * Strictly uses Decimal arithmetic — zero floating-point operations.
   */
  validateAndNormalizeLines(
    lines: RawJournalLineInput[],
    defaultBranchId: string,
  ): ValidatedJournalSummary {
    if (!Array.isArray(lines) || lines.length < 2) {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_MIN_LINES',
        message: 'A journal entry must contain at least 2 lines.',
      });
    }

    const normalized: NormalizedJournalLine[] = [];
    const debits: Decimal[] = [];
    const credits: Decimal[] = [];

    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const lineNumber = index + 1;

      let debit: Decimal;
      let credit: Decimal;
      try {
        debit = assertValidMoneyString(line.debitAmount, `lines[${index}].debitAmount`);
        credit = assertValidMoneyString(line.creditAmount, `lines[${index}].creditAmount`);
      } catch (err) {
        throw new UnprocessableEntityException({
          errorCode: 'ACCOUNTING_INVALID_LINE_AMOUNT',
          message: err instanceof Error ? err.message : `Invalid amount on line ${lineNumber}.`,
        });
      }

      if (debit.isNegative() || credit.isNegative()) {
        throw new UnprocessableEntityException({
          errorCode: 'ACCOUNTING_NEGATIVE_LINE_AMOUNT',
          message: `Line ${lineNumber}: Debit and credit amounts cannot be negative.`,
        });
      }

      const hasDebit = debit.greaterThan(0);
      const hasCredit = credit.greaterThan(0);

      if ((hasDebit && hasCredit) || (!hasDebit && !hasCredit)) {
        throw new UnprocessableEntityException({
          errorCode: 'ACCOUNTING_INVALID_LINE_POLARITY',
          message: `Line ${lineNumber}: Exactly one of debitAmount or creditAmount must be greater than zero.`,
        });
      }

      debits.push(debit);
      credits.push(credit);

      normalized.push({
        accountId: line.accountId,
        branchId: line.branchId ?? defaultBranchId,
        lineNumber,
        debitAmount: debit,
        creditAmount: credit,
        description: line.description?.trim() || null,
        partyType: line.partyType?.trim() || null,
        partyId: line.partyId ?? null,
      });
    }

    const totalDebit = sumDecimals(debits).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
    const totalCredit = sumDecimals(credits).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

    if (totalDebit.lessThanOrEqualTo(0)) {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_ZERO_TOTAL',
        message: 'Journal entry total must be greater than zero.',
      });
    }

    if (!totalDebit.equals(totalCredit)) {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_UNBALANCED_JOURNAL',
        message: `Journal entry debits (${formatMoneyDb(totalDebit)}) do not equal credits (${formatMoneyDb(totalCredit)}).`,
      });
    }

    return {
      lines: normalized,
      totalDebit,
      totalCredit,
    };
  }

  /**
   * Look up the accounting period covering entryDate and enforce that it is OPEN.
   */
  async requireOpenPeriod(
    tx: PrismaTx,
    businessId: string,
    entryDate: Date,
  ): Promise<AccountingPeriod> {
    const period = await tx.accountingPeriod.findFirst({
      where: {
        businessId,
        startDate: { lte: entryDate },
        endDate: { gte: entryDate },
      },
    });

    if (!period) {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_PERIOD_NOT_FOUND',
        message: `No accounting period covers ${toIsoDateOnly(entryDate)}. Create or generate the fiscal period first.`,
      });
    }

    if (period.status !== 'OPEN') {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_PERIOD_CLOSED',
        message: `Accounting period "${period.name}" is ${period.status}. Posting is blocked.`,
      });
    }

    return period;
  }

  /**
   * Generate sequential, collision-free entry number JE-YYYYMM-NNNNN inside a PostgreSQL transaction.
   */
  async generateEntryNumber(
    tx: PrismaTx,
    businessId: string,
    entryDate: Date,
  ): Promise<string> {
    const ym = toIsoDateOnly(entryDate).slice(0, 7).replace('-', '');
    const prefix = `JE-${ym}-`;
    const lockKey = `${businessId}:je:${ym}`;

    // Transaction-scoped advisory lock prevents duplicate sequence numbers under concurrent posting
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

    const last = await tx.journalEntry.findFirst({
      where: {
        businessId,
        entryNumber: { startsWith: prefix },
      },
      orderBy: { entryNumber: 'desc' },
      select: { entryNumber: true },
    });

    let nextSeq = 1;
    if (last?.entryNumber) {
      const seqPart = last.entryNumber.slice(prefix.length);
      const parsed = Number.parseInt(seqPart, 10);
      if (Number.isFinite(parsed) && parsed >= 1) {
        nextSeq = parsed + 1;
      }
    }

    return `${prefix}${String(nextSeq).padStart(5, '0')}`;
  }

  /**
   * Verify referenced accounts and branches belong to the business and are active.
   */
  private async validateReferences(
    tx: PrismaTx,
    businessId: string,
    headerBranchId: string,
    lines: NormalizedJournalLine[],
  ): Promise<void> {
    const accountIds = Array.from(new Set(lines.map((l) => l.accountId)));
    const accounts = await tx.account.findMany({
      where: { id: { in: accountIds }, businessId },
      select: { id: true, code: true, isActive: true },
    });

    if (accounts.length !== accountIds.length) {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_INVALID_ACCOUNT',
        message: 'One or more referenced accounts do not belong to this business.',
      });
    }

    const inactive = accounts.filter((a) => !a.isActive);
    if (inactive.length > 0) {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_INACTIVE_ACCOUNT',
        message: `Cannot post to inactive account(s): ${inactive.map((a) => a.code).join(', ')}.`,
      });
    }

    const branchIds = Array.from(new Set([headerBranchId, ...lines.map((l) => l.branchId)]));
    const branches = await tx.branch.findMany({
      where: { id: { in: branchIds }, businessId, deletedAt: null },
      select: { id: true, code: true, isActive: true },
    });

    if (branches.length !== branchIds.length) {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_INVALID_BRANCH',
        message: 'One or more referenced branches do not belong to this business.',
      });
    }

    const inactiveBranches = branches.filter((b) => !b.isActive);
    if (inactiveBranches.length > 0) {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_INACTIVE_BRANCH',
        message: `Cannot post to inactive branch(es): ${inactiveBranches.map((b) => b.code).join(', ')}.`,
      });
    }
  }

  /**
   * Reusable atomic double-entry journal creation & optional immediate posting inside caller's Prisma tx.
   * Called directly by manual journal endpoints and future Transactions / Sales / Purchases / FIFO modules.
   */
  async createJournalEntryInTx(
    tx: PrismaTx,
    params: CreateJournalInTxParams,
  ): Promise<LoadedJournalEntry> {
    const validated = this.validateAndNormalizeLines(params.lines, params.branchId);
    const entryDate = parseDateOnlyUtc(params.entryDate);

    await this.validateReferences(tx, params.businessId, params.branchId, validated.lines);

    const period = await this.requireOpenPeriod(tx, params.businessId, entryDate);
    const entryNumber = await this.generateEntryNumber(tx, params.businessId, entryDate);

    // Always insert as DRAFT first, attach immutable lines, then atomically transition to POSTED
    const created = await tx.journalEntry.create({
      data: {
        businessId: params.businessId,
        branchId: params.branchId,
        periodId: period.id,
        entryNumber,
        entryDate,
        description: params.description.trim(),
        sourceType: params.sourceType ?? 'MANUAL',
        sourceId: params.sourceId ?? null,
        status: 'DRAFT',
        isAdjusting: Boolean(params.isAdjusting),
        reversesEntryId: params.reversesEntryId ?? null,
        createdByUserId: params.createdByUserId,
      },
      select: { id: true },
    });

    await tx.journalEntryLine.createMany({
      data: validated.lines.map((line) => ({
        journalEntryId: created.id,
        accountId: line.accountId,
        branchId: line.branchId,
        lineNumber: line.lineNumber,
        debitAmount: new Prisma.Decimal(formatMoneyDb(line.debitAmount)),
        creditAmount: new Prisma.Decimal(formatMoneyDb(line.creditAmount)),
        description: line.description,
        partyType: line.partyType,
        partyId: line.partyId,
      })),
    });

    if (params.postImmediately) {
      await tx.journalEntry.update({
        where: { id: created.id },
        data: {
          status: 'POSTED',
          postedByUserId: params.createdByUserId,
          postedAt: new Date(),
        },
      });
    }

    return tx.journalEntry.findUniqueOrThrow({
      where: { id: created.id },
      include: JOURNAL_ENTRY_INCLUDE,
    });
  }

  /**
   * Transition an existing DRAFT entry to POSTED after re-checking period lock and balance invariants.
   */
  async postDraftEntryInTx(
    tx: PrismaTx,
    params: { businessId: string; entryId: string; postedByUserId: string },
  ): Promise<LoadedJournalEntry> {
    const entry = await tx.journalEntry.findFirst({
      where: { id: params.entryId, businessId: params.businessId },
      include: { lines: { orderBy: { lineNumber: 'asc' } } },
    });

    if (!entry) {
      throw new NotFoundException('Journal entry not found.');
    }

    if (entry.status !== 'DRAFT') {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_ENTRY_NOT_DRAFT',
        message: `Journal entry ${entry.entryNumber} is already ${entry.status} and cannot be posted.`,
      });
    }

    const validated = this.validateAndNormalizeLines(
      entry.lines.map((l) => ({
        accountId: l.accountId,
        branchId: l.branchId,
        debitAmount: l.debitAmount.toFixed(4),
        creditAmount: l.creditAmount.toFixed(4),
        description: l.description ?? undefined,
        partyType: l.partyType ?? undefined,
        partyId: l.partyId ?? undefined,
      })),
      entry.branchId,
    );

    await this.validateReferences(tx, params.businessId, entry.branchId, validated.lines);
    await this.requireOpenPeriod(tx, params.businessId, entry.entryDate);

    return tx.journalEntry.update({
      where: { id: entry.id },
      data: {
        status: 'POSTED',
        postedByUserId: params.postedByUserId,
        postedAt: new Date(),
      },
      include: JOURNAL_ENTRY_INCLUDE,
    });
  }

  /**
   * Create an atomic reversal counter-entry with debits and credits swapped.
   * Original entry is preserved immutably and linked via reversedByEntryId.
   */
  async reverseJournalEntryInTx(
    tx: PrismaTx,
    params: {
      businessId: string;
      entryId: string;
      actorUserId: string;
      reason: string;
      reversalDate?: string;
    },
  ): Promise<{ original: LoadedJournalEntry; reversal: LoadedJournalEntry }> {
    const original = await tx.journalEntry.findFirst({
      where: { id: params.entryId, businessId: params.businessId },
      include: { lines: { orderBy: { lineNumber: 'asc' } } },
    });

    if (!original) {
      throw new NotFoundException('Journal entry not found.');
    }

    if (original.status === 'DRAFT') {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_CANNOT_REVERSE_DRAFT',
        message: 'Draft entries cannot be reversed; delete the draft instead.',
      });
    }

    if (original.status === 'REVERSED' || original.reversedByEntryId) {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_ALREADY_REVERSED',
        message: `Journal entry ${original.entryNumber} has already been reversed.`,
      });
    }

    const effectiveDate = params.reversalDate ?? toIsoDateOnly(original.entryDate);
    const swappedLines: RawJournalLineInput[] = original.lines.map((line) => ({
      accountId: line.accountId,
      branchId: line.branchId,
      debitAmount: line.creditAmount.toFixed(4),
      creditAmount: line.debitAmount.toFixed(4),
      description: line.description ? `Reversal: ${line.description}` : `Reversal of ${original.entryNumber}`,
      partyType: line.partyType ?? undefined,
      partyId: line.partyId ?? undefined,
    }));

    const reversal = await this.createJournalEntryInTx(tx, {
      businessId: params.businessId,
      branchId: original.branchId,
      entryDate: effectiveDate,
      description: `Reversal of ${original.entryNumber}: ${params.reason.trim()}`,
      sourceType: 'REVERSAL',
      sourceId: original.id,
      isAdjusting: original.isAdjusting,
      postImmediately: true,
      reversesEntryId: original.id,
      createdByUserId: params.actorUserId,
      lines: swappedLines,
    });

    const updatedOriginal = await tx.journalEntry.update({
      where: { id: original.id },
      data: {
        status: 'REVERSED',
        reversedByEntryId: reversal.id,
        reversalReason: params.reason.trim(),
      },
      include: JOURNAL_ENTRY_INCLUDE,
    });

    return { original: updatedOriginal, reversal };
  }

  /**
   * Compute signed balance contribution of (debit, credit) according to account normal balance.
   */
  computeSignedDelta(
    normalBalance: NormalBalance,
    debit: Decimal.Value,
    credit: Decimal.Value,
  ): Decimal {
    const d = toDecimal(debit);
    const c = toDecimal(credit);
    return normalBalance === 'DEBIT' ? d.minus(c) : c.minus(d);
  }

  /**
   * Serialize a journal entry with exact 4-decimal string amounts and YYYY-MM-DD dates.
   */
  serializeJournalEntry(entry: LoadedJournalEntry) {
    const totalDebit = sumDecimals(entry.lines.map((l) => l.debitAmount.toString()));
    const totalCredit = sumDecimals(entry.lines.map((l) => l.creditAmount.toString()));

    return {
      id: entry.id,
      businessId: entry.businessId,
      branchId: entry.branchId,
      branch: entry.branch,
      periodId: entry.periodId,
      period: {
        ...entry.period,
        startDate: toIsoDateOnly(entry.period.startDate),
        endDate: toIsoDateOnly(entry.period.endDate),
      },
      entryNumber: entry.entryNumber,
      entryDate: toIsoDateOnly(entry.entryDate),
      description: entry.description,
      sourceType: entry.sourceType,
      sourceId: entry.sourceId,
      status: entry.status as JournalEntryStatus,
      isAdjusting: entry.isAdjusting,
      reversesEntryId: entry.reversesEntryId,
      reversesEntry: entry.reversesEntry
        ? {
            ...entry.reversesEntry,
            entryDate: toIsoDateOnly(entry.reversesEntry.entryDate),
          }
        : null,
      reversedByEntryId: entry.reversedByEntryId,
      reversedByEntry: entry.reversedByEntry
        ? {
            ...entry.reversedByEntry,
            entryDate: toIsoDateOnly(entry.reversedByEntry.entryDate),
          }
        : null,
      reversalReason: entry.reversalReason,
      totalDebit: formatMoneyDb(totalDebit),
      totalCredit: formatMoneyDb(totalCredit),
      isBalanced: totalDebit.toDecimalPlaces(4).equals(totalCredit.toDecimalPlaces(4)),
      createdByUser: entry.createdByUser,
      postedByUser: entry.postedByUser,
      postedAt: entry.postedAt,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      lines: entry.lines.map((line) => ({
        id: line.id,
        lineNumber: line.lineNumber,
        accountId: line.accountId,
        account: line.account,
        branchId: line.branchId,
        branch: line.branch,
        debitAmount: formatMoneyDb(line.debitAmount.toString()),
        creditAmount: formatMoneyDb(line.creditAmount.toString()),
        description: line.description,
        partyType: line.partyType,
        partyId: line.partyId,
      })),
    };
  }
}

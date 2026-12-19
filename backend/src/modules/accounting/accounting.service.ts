import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import { AuditService } from '../../common/audit/audit.service';
import { SYSTEM_ACCOUNT_CODES } from '../../common/constants/coa.constants';
import { PrismaService } from '../../common/database/prisma.service';
import { BusinessContext } from '../../common/decorators/auth.decorators';
import {
  formatMoneyDb,
  formatPercentSafe,
  parseDateOnlyUtc,
  toDecimal,
  toIsoDateOnly,
} from '../../common/utils/decimal.utils';
import {
  AccountingEngineService,
  JOURNAL_ENTRY_INCLUDE,
} from './accounting-engine.service';
import {
  CreateAccountDto,
  CreateJournalEntryDto,
  CreatePeriodDto,
  GeneralLedgerQueryDto,
  ListAccountsQueryDto,
  ListJournalEntriesQueryDto,
  ListPeriodsQueryDto,
  ReopenPeriodDto,
  ReverseJournalEntryDto,
  StatementSummaryQueryDto,
  TrialBalanceQueryDto,
  UpdateAccountDto,
} from './dto/accounting.dto';

@Injectable()
export class AccountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: AccountingEngineService,
    private readonly auditService: AuditService,
  ) {}

  private resolveBranchFilter(
    ctx: BusinessContext,
    requestedBranchId?: string,
  ): string | { in: string[] } | undefined {
    if (requestedBranchId) {
      if (!ctx.allBranches && !ctx.allowedBranchIds.includes(requestedBranchId)) {
        throw new ForbiddenException({
          errorCode: 'BRANCH_ACCESS_DENIED',
          message: 'You do not have access to the requested branch.',
        });
      }
      return requestedBranchId;
    }
    if (!ctx.allBranches) {
      return { in: ctx.allowedBranchIds };
    }
    return undefined;
  }

  /**
   * Idempotently ensure a business has default Chart of Accounts and active fiscal year periods.
   */
  async bootstrapBusinessAccounting(businessId: string, actorUserId: string) {
    const business = await this.prisma.business.findFirst({
      where: { id: businessId, deletedAt: null },
      select: { id: true, fiscalYearStartMonth: true },
    });
    if (!business) {
      throw new NotFoundException('Business not found.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const accountsCreated = await this.engine.seedDefaultChartOfAccounts(tx, businessId);
      const periodsCreated = await this.engine.ensureCurrentFiscalYearPeriods(
        tx,
        businessId,
        business.fiscalYearStartMonth,
      );
      return { accountsCreated, periodsCreated };
    });

    if (result.accountsCreated > 0 || result.periodsCreated > 0) {
      await this.auditService.log({
        businessId,
        actorUserId,
        action: 'ACCOUNTING_BOOTSTRAPPED',
        entityType: 'business',
        entityId: businessId,
        afterJson: result,
      });
    }

    return result;
  }

  // ==================== Chart of Accounts ====================

  async listAccounts(businessId: string, query: ListAccountsQueryDto) {
    const where: Prisma.AccountWhereInput = {
      businessId,
      ...(query.type ? { type: query.type } : {}),
      ...(query.includeInactive ? {} : { isActive: true }),
      ...(query.search?.trim()
        ? {
            OR: [
              { code: { contains: query.search.trim(), mode: 'insensitive' } },
              { name: { contains: query.search.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.account.findMany({
      where,
      orderBy: [{ code: 'asc' }],
    });
  }

  async createAccount(businessId: string, actorUserId: string, dto: CreateAccountDto) {
    const normalizedCode = dto.code.trim().toUpperCase();
    const existing = await this.prisma.account.findUnique({
      where: { businessId_code: { businessId, code: normalizedCode } },
    });
    if (existing) {
      throw new ConflictException({
        errorCode: 'ACCOUNT_CODE_EXISTS',
        message: `Account code "${normalizedCode}" already exists in this business.`,
      });
    }

    if (dto.parentId) {
      const parent = await this.prisma.account.findFirst({
        where: { id: dto.parentId, businessId },
      });
      if (!parent) {
        throw new BadRequestException('Parent account not found in this business.');
      }
      if (parent.type !== dto.type) {
        throw new BadRequestException('Child account type must match parent account type.');
      }
    }

    const created = await this.prisma.account.create({
      data: {
        businessId,
        code: normalizedCode,
        name: dto.name.trim(),
        type: dto.type,
        subType: dto.subType?.trim() || null,
        normalBalance: dto.normalBalance ?? this.engine.defaultNormalBalanceForType(dto.type),
        parentId: dto.parentId ?? null,
        description: dto.description?.trim() || null,
        isControlAccount: Boolean(dto.isControlAccount),
        isSystem: false,
        isActive: true,
      },
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'ACCOUNT_CREATED',
      entityType: 'account',
      entityId: created.id,
      afterJson: { code: created.code, name: created.name, type: created.type },
    });

    return created;
  }

  async updateAccount(
    businessId: string,
    accountId: string,
    actorUserId: string,
    dto: UpdateAccountDto,
  ) {
    const existing = await this.prisma.account.findFirst({
      where: { id: accountId, businessId },
    });
    if (!existing) {
      throw new NotFoundException('Account not found.');
    }

    if (existing.isSystem && dto.isActive === false) {
      throw new UnprocessableEntityException({
        errorCode: 'SYSTEM_ACCOUNT_PROTECTED',
        message: `System account ${existing.code} (${existing.name}) cannot be deactivated.`,
      });
    }

    if (dto.parentId) {
      if (dto.parentId === accountId) {
        throw new BadRequestException('An account cannot be its own parent.');
      }
      const parent = await this.prisma.account.findFirst({
        where: { id: dto.parentId, businessId },
      });
      if (!parent || parent.type !== existing.type) {
        throw new BadRequestException('Parent account must exist in this business and share the same type.');
      }
    }

    const updated = await this.prisma.account.update({
      where: { id: accountId },
      data: {
        name: dto.name?.trim(),
        subType: dto.subType !== undefined ? dto.subType?.trim() || null : undefined,
        description: dto.description !== undefined ? dto.description?.trim() || null : undefined,
        parentId: dto.parentId !== undefined ? dto.parentId : undefined,
        isActive: dto.isActive,
      },
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'ACCOUNT_UPDATED',
      entityType: 'account',
      entityId: accountId,
      beforeJson: { name: existing.name, isActive: existing.isActive },
      afterJson: { name: updated.name, isActive: updated.isActive },
    });

    return updated;
  }

  // ==================== Accounting Periods ====================

  async listPeriods(businessId: string, query: ListPeriodsQueryDto) {
    const periods = await this.prisma.accountingPeriod.findMany({
      where: {
        businessId,
        ...(query.status ? { status: query.status } : {}),
      },
      include: {
        closedByUser: { select: { id: true, fullName: true } },
        reopenedByUser: { select: { id: true, fullName: true } },
        _count: { select: { journalEntries: true } },
      },
      orderBy: [{ startDate: 'desc' }],
    });

    return periods.map((p) => ({
      ...p,
      startDate: toIsoDateOnly(p.startDate),
      endDate: toIsoDateOnly(p.endDate),
      entryCount: p._count.journalEntries,
    }));
  }

  async createPeriod(businessId: string, actorUserId: string, dto: CreatePeriodDto) {
    const startDate = parseDateOnlyUtc(dto.startDate);
    const endDate = parseDateOnlyUtc(dto.endDate);

    if (startDate > endDate) {
      throw new BadRequestException('startDate must be on or before endDate.');
    }

    const overlapping = await this.prisma.accountingPeriod.findFirst({
      where: {
        businessId,
        AND: [{ startDate: { lte: endDate } }, { endDate: { gte: startDate } }],
      },
    });
    if (overlapping) {
      throw new ConflictException({
        errorCode: 'ACCOUNTING_PERIOD_OVERLAP',
        message: `Date range overlaps with existing period "${overlapping.name}" (${toIsoDateOnly(overlapping.startDate)} to ${toIsoDateOnly(overlapping.endDate)}).`,
      });
    }

    const created = await this.prisma.accountingPeriod.create({
      data: {
        businessId,
        name: dto.name.trim(),
        startDate,
        endDate,
        status: 'OPEN',
      },
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'ACCOUNTING_PERIOD_CREATED',
      entityType: 'accounting_period',
      entityId: created.id,
      afterJson: {
        name: created.name,
        startDate: toIsoDateOnly(created.startDate),
        endDate: toIsoDateOnly(created.endDate),
      },
    });

    return {
      ...created,
      startDate: toIsoDateOnly(created.startDate),
      endDate: toIsoDateOnly(created.endDate),
    };
  }

  async generateFiscalYearPeriods(businessId: string, actorUserId: string, year: number) {
    const business = await this.prisma.business.findFirst({
      where: { id: businessId, deletedAt: null },
      select: { fiscalYearStartMonth: true },
    });
    if (!business) {
      throw new NotFoundException('Business not found.');
    }

    const createdCount = await this.prisma.$transaction((tx) =>
      this.engine.generateFiscalYearPeriods(tx, businessId, business.fiscalYearStartMonth, year),
    );

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'ACCOUNTING_PERIODS_GENERATED',
      entityType: 'business',
      entityId: businessId,
      afterJson: { year, fiscalYearStartMonth: business.fiscalYearStartMonth, createdCount },
    });

    return { createdCount, fiscalYearStartMonth: business.fiscalYearStartMonth, startYear: year };
  }

  async closePeriod(businessId: string, periodId: string, actorUserId: string) {
    const period = await this.prisma.accountingPeriod.findFirst({
      where: { id: periodId, businessId },
    });
    if (!period) {
      throw new NotFoundException('Accounting period not found.');
    }
    if (period.status !== 'OPEN') {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_PERIOD_NOT_OPEN',
        message: `Period "${period.name}" is already ${period.status}.`,
      });
    }

    const draftCount = await this.prisma.journalEntry.count({
      where: { businessId, periodId, status: 'DRAFT' },
    });
    if (draftCount > 0) {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_PERIOD_HAS_DRAFTS',
        message: `Cannot close period "${period.name}" while ${draftCount} draft journal entry(ies) remain unposted.`,
      });
    }

    const updated = await this.prisma.accountingPeriod.update({
      where: { id: periodId },
      data: {
        status: 'CLOSED',
        closedByUserId: actorUserId,
        closedAt: new Date(),
      },
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'ACCOUNTING_PERIOD_CLOSED',
      entityType: 'accounting_period',
      entityId: periodId,
      afterJson: { name: updated.name, status: updated.status },
    });

    return {
      ...updated,
      startDate: toIsoDateOnly(updated.startDate),
      endDate: toIsoDateOnly(updated.endDate),
    };
  }

  async reopenPeriod(
    businessId: string,
    periodId: string,
    actorUserId: string,
    dto: ReopenPeriodDto,
  ) {
    const period = await this.prisma.accountingPeriod.findFirst({
      where: { id: periodId, businessId },
    });
    if (!period) {
      throw new NotFoundException('Accounting period not found.');
    }
    if (period.status === 'OPEN') {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_PERIOD_ALREADY_OPEN',
        message: `Period "${period.name}" is already OPEN.`,
      });
    }
    if (period.status === 'LOCKED') {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_PERIOD_LOCKED',
        message: `Period "${period.name}" is permanently LOCKED and cannot be reopened.`,
      });
    }

    const updated = await this.prisma.accountingPeriod.update({
      where: { id: periodId },
      data: {
        status: 'OPEN',
        reopenedByUserId: actorUserId,
        reopenedAt: new Date(),
        reopenReason: dto.reason.trim(),
      },
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'ACCOUNTING_PERIOD_REOPENED',
      entityType: 'accounting_period',
      entityId: periodId,
      afterJson: { name: updated.name, reason: dto.reason.trim() },
    });

    return {
      ...updated,
      startDate: toIsoDateOnly(updated.startDate),
      endDate: toIsoDateOnly(updated.endDate),
    };
  }

  // ==================== Journal Entries ====================

  async listJournalEntries(ctx: BusinessContext, query: ListJournalEntriesQueryDto) {
    const page = Math.max(query.page ?? 1, 1);
    const take = Math.min(Math.max(query.limit ?? 25, 1), 100);
    const skip = (page - 1) * take;
    const branchFilter = this.resolveBranchFilter(ctx, query.branchId);

    const where: Prisma.JournalEntryWhereInput = {
      businessId: ctx.businessId,
      ...(branchFilter ? { branchId: branchFilter } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.sourceType ? { sourceType: query.sourceType } : {}),
      ...(query.startDate || query.endDate
        ? {
            entryDate: {
              ...(query.startDate ? { gte: parseDateOnlyUtc(query.startDate) } : {}),
              ...(query.endDate ? { lte: parseDateOnlyUtc(query.endDate) } : {}),
            },
          }
        : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { entryNumber: { contains: query.search.trim(), mode: 'insensitive' } },
              { description: { contains: query.search.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, totalItems] = await Promise.all([
      this.prisma.journalEntry.findMany({
        where,
        include: JOURNAL_ENTRY_INCLUDE,
        orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
        skip,
        take,
      }),
      this.prisma.journalEntry.count({ where }),
    ]);

    return {
      data: items.map((entry) => this.engine.serializeJournalEntry(entry)),
      meta: {
        page,
        limit: take,
        totalItems,
        totalPages: Math.ceil(totalItems / take) || 1,
      },
    };
  }

  async getJournalEntryById(ctx: BusinessContext, entryId: string) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, businessId: ctx.businessId },
      include: JOURNAL_ENTRY_INCLUDE,
    });
    if (!entry) {
      throw new NotFoundException('Journal entry not found.');
    }
    if (!ctx.allBranches && !ctx.allowedBranchIds.includes(entry.branchId)) {
      throw new ForbiddenException({
        errorCode: 'BRANCH_ACCESS_DENIED',
        message: 'You do not have access to this branch journal entry.',
      });
    }
    return this.engine.serializeJournalEntry(entry);
  }

  async createJournalEntry(
    ctx: BusinessContext,
    actorUserId: string,
    dto: CreateJournalEntryDto,
  ) {
    if (dto.postImmediately && !ctx.permissions.has('accounting:journal:post')) {
      throw new ForbiddenException({
        errorCode: 'INSUFFICIENT_PERMISSIONS',
        message: 'Missing required permission(s): accounting:journal:post',
      });
    }

    // Verify user has branch access to header and all line branches
    this.resolveBranchFilter(ctx, dto.branchId);
    for (const line of dto.lines) {
      if (line.branchId) {
        this.resolveBranchFilter(ctx, line.branchId);
      }
    }

    const entry = await this.prisma.$transaction((tx) =>
      this.engine.createJournalEntryInTx(tx, {
        businessId: ctx.businessId,
        branchId: dto.branchId,
        entryDate: dto.entryDate,
        description: dto.description,
        sourceType: dto.sourceType,
        sourceId: dto.sourceId,
        isAdjusting: dto.isAdjusting,
        postImmediately: dto.postImmediately,
        createdByUserId: actorUserId,
        lines: dto.lines,
      }),
    );

    const serialized = this.engine.serializeJournalEntry(entry);

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: entry.status === 'POSTED' ? 'JOURNAL_ENTRY_POSTED' : 'JOURNAL_ENTRY_CREATED',
      entityType: 'journal_entry',
      entityId: entry.id,
      afterJson: {
        entryNumber: serialized.entryNumber,
        status: serialized.status,
        totalDebit: serialized.totalDebit,
        entryDate: serialized.entryDate,
      },
    });

    return serialized;
  }

  async postJournalEntry(ctx: BusinessContext, actorUserId: string, entryId: string) {
    const existing = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, businessId: ctx.businessId },
      select: { branchId: true },
    });
    if (!existing) {
      throw new NotFoundException('Journal entry not found.');
    }
    this.resolveBranchFilter(ctx, existing.branchId);

    const posted = await this.prisma.$transaction((tx) =>
      this.engine.postDraftEntryInTx(tx, {
        businessId: ctx.businessId,
        entryId,
        postedByUserId: actorUserId,
      }),
    );

    const serialized = this.engine.serializeJournalEntry(posted);

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'JOURNAL_ENTRY_POSTED',
      entityType: 'journal_entry',
      entityId: posted.id,
      afterJson: {
        entryNumber: serialized.entryNumber,
        totalDebit: serialized.totalDebit,
        entryDate: serialized.entryDate,
      },
    });

    return serialized;
  }

  async reverseJournalEntry(
    ctx: BusinessContext,
    actorUserId: string,
    entryId: string,
    dto: ReverseJournalEntryDto,
  ) {
    const existing = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, businessId: ctx.businessId },
      select: { branchId: true },
    });
    if (!existing) {
      throw new NotFoundException('Journal entry not found.');
    }
    this.resolveBranchFilter(ctx, existing.branchId);

    const { original, reversal } = await this.prisma.$transaction((tx) =>
      this.engine.reverseJournalEntryInTx(tx, {
        businessId: ctx.businessId,
        entryId,
        actorUserId,
        reason: dto.reason,
        reversalDate: dto.reversalDate,
      }),
    );

    const serializedOriginal = this.engine.serializeJournalEntry(original);
    const serializedReversal = this.engine.serializeJournalEntry(reversal);

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'JOURNAL_ENTRY_REVERSED',
      entityType: 'journal_entry',
      entityId: original.id,
      afterJson: {
        originalEntryNumber: serializedOriginal.entryNumber,
        reversalEntryNumber: serializedReversal.entryNumber,
        reason: dto.reason.trim(),
      },
    });

    return {
      original: serializedOriginal,
      reversal: serializedReversal,
    };
  }

  async deleteDraftEntry(ctx: BusinessContext, actorUserId: string, entryId: string) {
    const existing = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, businessId: ctx.businessId },
      select: { id: true, status: true, entryNumber: true, branchId: true },
    });
    if (!existing) {
      throw new NotFoundException('Journal entry not found.');
    }
    this.resolveBranchFilter(ctx, existing.branchId);

    if (existing.status !== 'DRAFT') {
      throw new UnprocessableEntityException({
        errorCode: 'ACCOUNTING_ENTRY_IMMUTABLE',
        message: `Journal entry ${existing.entryNumber} is ${existing.status} and cannot be deleted. Use reversal instead.`,
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.journalEntryLine.deleteMany({ where: { journalEntryId: entryId } });
      await tx.journalEntry.delete({ where: { id: entryId } });
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'JOURNAL_ENTRY_DRAFT_DELETED',
      entityType: 'journal_entry',
      entityId: entryId,
      beforeJson: { entryNumber: existing.entryNumber },
    });

    return { deleted: true, entryNumber: existing.entryNumber };
  }

  // ==================== General Ledger, Trial Balance & Statement Foundation ====================

  async getGeneralLedger(ctx: BusinessContext, query: GeneralLedgerQueryDto) {
    const account = await this.prisma.account.findFirst({
      where: { id: query.accountId, businessId: ctx.businessId },
    });
    if (!account) {
      throw new NotFoundException('Account not found.');
    }

    const branchFilter = this.resolveBranchFilter(ctx, query.branchId);
    const postedStatuses = { in: ['POSTED', 'REVERSED'] as ('POSTED' | 'REVERSED')[] };

    // Opening balance = sum of all posted lines strictly before startDate
    let openingBalance = new Decimal(0);
    if (query.startDate) {
      const priorAgg = await this.prisma.journalEntryLine.aggregate({
        where: {
          accountId: account.id,
          ...(branchFilter ? { branchId: branchFilter } : {}),
          journalEntry: {
            businessId: ctx.businessId,
            status: postedStatuses,
            entryDate: { lt: parseDateOnlyUtc(query.startDate) },
          },
        },
        _sum: { debitAmount: true, creditAmount: true },
      });
      openingBalance = this.engine.computeSignedDelta(
        account.normalBalance,
        priorAgg._sum.debitAmount?.toString() ?? '0',
        priorAgg._sum.creditAmount?.toString() ?? '0',
      );
    }

    const lineWhere: Prisma.JournalEntryLineWhereInput = {
      accountId: account.id,
      ...(branchFilter ? { branchId: branchFilter } : {}),
      journalEntry: {
        businessId: ctx.businessId,
        status: postedStatuses,
        ...(query.startDate || query.endDate
          ? {
              entryDate: {
                ...(query.startDate ? { gte: parseDateOnlyUtc(query.startDate) } : {}),
                ...(query.endDate ? { lte: parseDateOnlyUtc(query.endDate) } : {}),
              },
            }
          : {}),
      },
    };

    const allLines = await this.prisma.journalEntryLine.findMany({
      where: lineWhere,
      include: {
        branch: { select: { id: true, code: true, name: true } },
        journalEntry: {
          select: {
            id: true,
            entryNumber: true,
            entryDate: true,
            description: true,
            sourceType: true,
            status: true,
          },
        },
      },
      orderBy: [
        { journalEntry: { entryDate: 'asc' } },
        { journalEntry: { createdAt: 'asc' } },
        { lineNumber: 'asc' },
      ],
    });

    let running = openingBalance;
    let totalDebits = new Decimal(0);
    let totalCredits = new Decimal(0);

    const computedRows = allLines.map((line) => {
      const debit = toDecimal(line.debitAmount.toString());
      const credit = toDecimal(line.creditAmount.toString());
      totalDebits = totalDebits.plus(debit);
      totalCredits = totalCredits.plus(credit);
      running = running.plus(this.engine.computeSignedDelta(account.normalBalance, debit, credit));

      return {
        lineId: line.id,
        journalEntryId: line.journalEntry.id,
        entryNumber: line.journalEntry.entryNumber,
        entryDate: toIsoDateOnly(line.journalEntry.entryDate),
        sourceType: line.journalEntry.sourceType,
        entryStatus: line.journalEntry.status,
        description: line.description ?? line.journalEntry.description,
        branch: line.branch,
        debitAmount: formatMoneyDb(debit),
        creditAmount: formatMoneyDb(credit),
        runningBalance: formatMoneyDb(running),
      };
    });

    const page = Math.max(query.page ?? 1, 1);
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const startIdx = (page - 1) * limit;
    const pagedRows = computedRows.slice(startIdx, startIdx + limit);

    return {
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        type: account.type,
        normalBalance: account.normalBalance,
      },
      openingBalance: formatMoneyDb(openingBalance),
      closingBalance: formatMoneyDb(running),
      totalDebits: formatMoneyDb(totalDebits),
      totalCredits: formatMoneyDb(totalCredits),
      data: pagedRows,
      meta: {
        page,
        limit,
        totalItems: computedRows.length,
        totalPages: Math.ceil(computedRows.length / limit) || 1,
      },
    };
  }

  async getTrialBalance(ctx: BusinessContext, query: TrialBalanceQueryDto) {
    const branchFilter = this.resolveBranchFilter(ctx, query.branchId);
    const isConsolidated = !query.branchId && ctx.allBranches;

    const accounts = await this.prisma.account.findMany({
      where: { businessId: ctx.businessId },
      orderBy: { code: 'asc' },
    });

    const grouped = await this.prisma.journalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        ...(branchFilter ? { branchId: branchFilter } : {}),
        journalEntry: {
          businessId: ctx.businessId,
          status: { in: ['POSTED', 'REVERSED'] },
          ...(query.startDate || query.asOfDate
            ? {
                entryDate: {
                  ...(query.startDate ? { gte: parseDateOnlyUtc(query.startDate) } : {}),
                  ...(query.asOfDate ? { lte: parseDateOnlyUtc(query.asOfDate) } : {}),
                },
              }
            : {}),
        },
      },
      _sum: { debitAmount: true, creditAmount: true },
    });

    const totalsByAccount = new Map(grouped.map((g) => [g.accountId, g._sum]));

    let grandTotalDebits = new Decimal(0);
    let grandTotalCredits = new Decimal(0);
    let interBranchClearingBalance = new Decimal(0);

    const rows = accounts
      .map((acct) => {
        const sum = totalsByAccount.get(acct.id);
        const rawDebit = toDecimal(sum?.debitAmount?.toString() ?? '0');
        const rawCredit = toDecimal(sum?.creditAmount?.toString() ?? '0');
        const netDebit = rawDebit.minus(rawCredit);

        const debitBalance = netDebit.greaterThan(0) ? netDebit : new Decimal(0);
        const creditBalance = netDebit.lessThan(0) ? netDebit.abs() : new Decimal(0);

        grandTotalDebits = grandTotalDebits.plus(debitBalance);
        grandTotalCredits = grandTotalCredits.plus(creditBalance);

        if (acct.code === SYSTEM_ACCOUNT_CODES.INTER_BRANCH_CLEARING) {
          interBranchClearingBalance = netDebit;
        }

        return {
          accountId: acct.id,
          code: acct.code,
          name: acct.name,
          type: acct.type,
          normalBalance: acct.normalBalance,
          periodDebits: formatMoneyDb(rawDebit),
          periodCredits: formatMoneyDb(rawCredit),
          debitBalance: formatMoneyDb(debitBalance),
          creditBalance: formatMoneyDb(creditBalance),
        };
      })
      .filter((row) => row.periodDebits !== '0.0000' || row.periodCredits !== '0.0000');

    const difference = grandTotalDebits.minus(grandTotalCredits).toDecimalPlaces(4);

    return {
      startDate: query.startDate ?? null,
      asOfDate: query.asOfDate ?? null,
      branchId: query.branchId ?? null,
      isConsolidated,
      accounts: rows,
      totalDebits: formatMoneyDb(grandTotalDebits),
      totalCredits: formatMoneyDb(grandTotalCredits),
      difference: formatMoneyDb(difference),
      isBalanced: difference.isZero(),
      interBranchClearingBalance: formatMoneyDb(interBranchClearingBalance),
      interBranchBalanced: !isConsolidated || interBranchClearingBalance.toDecimalPlaces(4).isZero(),
    };
  }

  /**
   * Authoritative Statement Foundation tying Income Statement & Balance Sheet directly to posted GL lines.
   * Ensures Assets === Liabilities + Equity + Current Period Net Profit.
   */
  async getStatementSummary(ctx: BusinessContext, query: StatementSummaryQueryDto) {
    const branchFilter = this.resolveBranchFilter(ctx, query.branchId);
    const postedFilter: Prisma.JournalEntryWhereInput = {
      businessId: ctx.businessId,
      status: { in: ['POSTED', 'REVERSED'] },
    };

    const accounts = await this.prisma.account.findMany({
      where: { businessId: ctx.businessId },
      orderBy: { code: 'asc' },
    });

    // Income statement lines filtered by [startDate, endDate]
    const isGrouped = await this.prisma.journalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        ...(branchFilter ? { branchId: branchFilter } : {}),
        journalEntry: {
          ...postedFilter,
          ...(query.startDate || query.endDate
            ? {
                entryDate: {
                  ...(query.startDate ? { gte: parseDateOnlyUtc(query.startDate) } : {}),
                  ...(query.endDate ? { lte: parseDateOnlyUtc(query.endDate) } : {}),
                },
              }
            : {}),
        },
      },
      _sum: { debitAmount: true, creditAmount: true },
    });
    const isMap = new Map(isGrouped.map((g) => [g.accountId, g._sum]));

    // Balance sheet lines are cumulative as of endDate (or all time when omitted)
    const bsGrouped = await this.prisma.journalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        ...(branchFilter ? { branchId: branchFilter } : {}),
        journalEntry: {
          ...postedFilter,
          ...(query.endDate ? { entryDate: { lte: parseDateOnlyUtc(query.endDate) } } : {}),
        },
      },
      _sum: { debitAmount: true, creditAmount: true },
    });
    const bsMap = new Map(bsGrouped.map((g) => [g.accountId, g._sum]));

    let grossRevenue = new Decimal(0);
    let contraRevenue = new Decimal(0);
    let cogs = new Decimal(0);
    let operatingExpenses = new Decimal(0);
    let otherExpenses = new Decimal(0);

    let totalAssets = new Decimal(0);
    let totalLiabilities = new Decimal(0);
    let totalEquityBeforeEarnings = new Decimal(0);
    let cumulativeRevenueMinusExpense = new Decimal(0);

    for (const acct of accounts) {
      // Income Statement accumulation (Credit - Debit for REVENUE; Debit - Credit for EXPENSE)
      const isSum = isMap.get(acct.id);
      const isDebit = toDecimal(isSum?.debitAmount?.toString() ?? '0');
      const isCredit = toDecimal(isSum?.creditAmount?.toString() ?? '0');

      if (acct.type === 'REVENUE') {
        const netCredit = isCredit.minus(isDebit);
        if (acct.normalBalance === 'DEBIT') {
          // Contra-revenue such as 4090 Sales Returns & Discounts
          contraRevenue = contraRevenue.plus(isDebit.minus(isCredit));
        } else {
          grossRevenue = grossRevenue.plus(netCredit);
        }
      } else if (acct.type === 'EXPENSE') {
        const netExpense = isDebit.minus(isCredit);
        if (acct.subType === 'COGS' || acct.code === SYSTEM_ACCOUNT_CODES.COGS || acct.code === SYSTEM_ACCOUNT_CODES.INVENTORY_SHRINKAGE) {
          cogs = cogs.plus(netExpense);
        } else if (acct.subType === 'OTHER_EXPENSE' || acct.code.startsWith('69')) {
          otherExpenses = otherExpenses.plus(netExpense);
        } else {
          operatingExpenses = operatingExpenses.plus(netExpense);
        }
      }

      // Balance Sheet accumulation (cumulative as of endDate)
      const bsSum = bsMap.get(acct.id);
      const bsDebit = toDecimal(bsSum?.debitAmount?.toString() ?? '0');
      const bsCredit = toDecimal(bsSum?.creditAmount?.toString() ?? '0');

      if (acct.type === 'ASSET') {
        totalAssets = totalAssets.plus(bsDebit.minus(bsCredit));
      } else if (acct.type === 'LIABILITY') {
        totalLiabilities = totalLiabilities.plus(bsCredit.minus(bsDebit));
      } else if (acct.type === 'EQUITY') {
        totalEquityBeforeEarnings = totalEquityBeforeEarnings.plus(bsCredit.minus(bsDebit));
      } else if (acct.type === 'REVENUE') {
        cumulativeRevenueMinusExpense = cumulativeRevenueMinusExpense.plus(bsCredit.minus(bsDebit));
      } else if (acct.type === 'EXPENSE') {
        cumulativeRevenueMinusExpense = cumulativeRevenueMinusExpense.minus(bsDebit.minus(bsCredit));
      }
    }

    const netRevenue = grossRevenue.minus(contraRevenue);
    const grossProfit = netRevenue.minus(cogs);
    const operatingProfit = grossProfit.minus(operatingExpenses);
    const netProfit = operatingProfit.minus(otherExpenses);

    const totalEquity = totalEquityBeforeEarnings.plus(cumulativeRevenueMinusExpense);
    const totalLiabilitiesAndEquity = totalLiabilities.plus(totalEquity);
    const balanceSheetDiff = totalAssets.minus(totalLiabilitiesAndEquity).toDecimalPlaces(4);

    return {
      startDate: query.startDate ?? null,
      endDate: query.endDate ?? null,
      branchId: query.branchId ?? null,
      incomeStatement: {
        grossRevenue: formatMoneyDb(grossRevenue),
        contraRevenue: formatMoneyDb(contraRevenue),
        netRevenue: formatMoneyDb(netRevenue),
        cogs: formatMoneyDb(cogs),
        grossProfit: formatMoneyDb(grossProfit),
        grossMarginPercent: formatPercentSafe(grossProfit, netRevenue),
        operatingExpenses: formatMoneyDb(operatingExpenses),
        operatingProfit: formatMoneyDb(operatingProfit),
        operatingMarginPercent: formatPercentSafe(operatingProfit, netRevenue),
        otherExpenses: formatMoneyDb(otherExpenses),
        netProfit: formatMoneyDb(netProfit),
        netMarginPercent: formatPercentSafe(netProfit, netRevenue),
      },
      balanceSheet: {
        totalAssets: formatMoneyDb(totalAssets),
        totalLiabilities: formatMoneyDb(totalLiabilities),
        equityBeforeEarnings: formatMoneyDb(totalEquityBeforeEarnings),
        accumulatedNetProfit: formatMoneyDb(cumulativeRevenueMinusExpense),
        totalEquity: formatMoneyDb(totalEquity),
        totalLiabilitiesAndEquity: formatMoneyDb(totalLiabilitiesAndEquity),
        difference: formatMoneyDb(balanceSheetDiff),
        isBalanced: balanceSheetDiff.isZero(),
      },
    };
  }
}

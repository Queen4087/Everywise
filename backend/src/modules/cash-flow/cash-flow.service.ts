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
  parseDateOnlyUtc,
  toDecimal,
  toIsoDateOnly,
} from '../../common/utils/decimal.utils';
import { AccountingEngineService } from '../accounting/accounting-engine.service';
import { TransactionsService } from '../transactions/transactions.service';
import {
  CashFlowSummaryQueryDto,
  CreateFinancialAccountDto,
  CreatePaymentMethodDto,
  CreateReconciliationDto,
  CreateTransferDto,
  UpdateFinancialAccountDto,
} from './dto/cash-flow.dto';
import { FinanceBootstrapService } from './finance-bootstrap.service';

@Injectable()
export class CashFlowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountingEngine: AccountingEngineService,
    private readonly financeBootstrap: FinanceBootstrapService,
    private readonly transactionsService: TransactionsService,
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
   * Idempotently seed default CoA, fiscal periods, categories, financial accounts, and payment methods.
   */
  async bootstrap(businessId: string, actorUserId: string) {
    const business = await this.prisma.business.findFirst({
      where: { id: businessId, deletedAt: null },
      select: { id: true, baseCurrency: true, fiscalYearStartMonth: true },
    });
    if (!business) throw new NotFoundException('Business not found.');

    const res = await this.prisma.$transaction(async (tx) => {
      await this.accountingEngine.seedDefaultChartOfAccounts(tx, businessId);
      await this.accountingEngine.ensureCurrentFiscalYearPeriods(
        tx,
        businessId,
        business.fiscalYearStartMonth,
      );
      return this.financeBootstrap.seedBusinessFinanceDefaults(
        tx,
        businessId,
        business.baseCurrency,
      );
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'FINANCE_DEFAULTS_BOOTSTRAPPED',
      entityType: 'business',
      entityId: businessId,
      afterJson: res,
    });

    return res;
  }

  private async computeSubLedgerBalanceForAccount(
    businessId: string,
    financialAccountId: string,
    asOfDate?: Date,
  ): Promise<Decimal> {
    const dateFilter = asOfDate ? { txDate: { lte: asOfDate } } : {};
    const posted = await this.prisma.financialTransaction.findMany({
      where: {
        businessId,
        approvalStatus: 'POSTED',
        ...dateFilter,
        OR: [{ financialAccountId }, { targetFinancialAccountId: financialAccountId }],
      },
      select: {
        txType: true,
        amount: true,
        financialAccountId: true,
        targetFinancialAccountId: true,
      },
    });

    let balance = new Decimal(0);
    for (const tx of posted) {
      const amt = toDecimal(tx.amount.toString());
      if (tx.txType === 'TRANSFER') {
        if (tx.financialAccountId === financialAccountId) balance = balance.minus(amt);
        if (tx.targetFinancialAccountId === financialAccountId) balance = balance.plus(amt);
      } else if (
        tx.txType === 'INCOME' ||
        tx.txType === 'CAPITAL_CONTRIBUTION' ||
        tx.txType === 'LOAN_RECEIVED'
      ) {
        balance = balance.plus(amt);
      } else {
        balance = balance.minus(amt);
      }
    }
    return balance.toDecimalPlaces(4);
  }

  async listFinancialAccounts(ctx: BusinessContext) {
    const accounts = await this.prisma.financialAccount.findMany({
      where: { businessId: ctx.businessId },
      include: {
        glAccount: { select: { id: true, code: true, name: true } },
        branch: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ accountType: 'asc' }, { name: 'asc' }],
    });

    const withBalances = await Promise.all(
      accounts.map(async (acct) => {
        const subLedger = await this.computeSubLedgerBalanceForAccount(ctx.businessId, acct.id);
        return {
          ...acct,
          currentBalance: formatMoneyDb(subLedger),
        };
      }),
    );

    return withBalances;
  }

  async createFinancialAccount(
    ctx: BusinessContext,
    actorUserId: string,
    dto: CreateFinancialAccountDto,
  ) {
    const glAcct = await this.prisma.account.findFirst({
      where: { id: dto.glAccountId, businessId: ctx.businessId, type: 'ASSET', isActive: true },
    });
    if (!glAcct) {
      throw new BadRequestException('GL account must be an active ASSET account in this business.');
    }

    const business = await this.prisma.business.findUnique({
      where: { id: ctx.businessId },
      select: { baseCurrency: true },
    });

    const created = await this.prisma.financialAccount.create({
      data: {
        businessId: ctx.businessId,
        branchId: dto.branchId ?? null,
        name: dto.name.trim(),
        accountType: dto.accountType,
        providerName: dto.providerName?.trim() || null,
        accountNumberMasked: dto.accountNumberMasked?.trim() || null,
        currency: business?.baseCurrency ?? 'ETB',
        glAccountId: dto.glAccountId,
        isActive: true,
      },
      include: {
        glAccount: { select: { id: true, code: true, name: true } },
      },
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'FINANCIAL_ACCOUNT_CREATED',
      entityType: 'financial_account',
      entityId: created.id,
      afterJson: { name: created.name, accountType: created.accountType },
    });

    return { ...created, currentBalance: '0.0000' };
  }

  async updateFinancialAccount(
    ctx: BusinessContext,
    id: string,
    actorUserId: string,
    dto: UpdateFinancialAccountDto,
  ) {
    const existing = await this.prisma.financialAccount.findFirst({
      where: { id, businessId: ctx.businessId },
    });
    if (!existing) throw new NotFoundException('Financial account not found.');

    const updated = await this.prisma.financialAccount.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        providerName: dto.providerName !== undefined ? dto.providerName?.trim() || null : undefined,
        accountNumberMasked:
          dto.accountNumberMasked !== undefined ? dto.accountNumberMasked?.trim() || null : undefined,
        isActive: dto.isActive,
      },
      include: {
        glAccount: { select: { id: true, code: true, name: true } },
      },
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'FINANCIAL_ACCOUNT_UPDATED',
      entityType: 'financial_account',
      entityId: id,
    });

    return updated;
  }

  async listPaymentMethods(ctx: BusinessContext) {
    return this.prisma.paymentMethod.findMany({
      where: { businessId: ctx.businessId, isActive: true },
      include: {
        defaultFinancialAccount: {
          select: { id: true, name: true, accountType: true, providerName: true },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async createPaymentMethod(ctx: BusinessContext, actorUserId: string, dto: CreatePaymentMethodDto) {
    const existing = await this.prisma.paymentMethod.findUnique({
      where: { businessId_name: { businessId: ctx.businessId, name: dto.name.trim() } },
    });
    if (existing) {
      throw new ConflictException(`Payment method "${dto.name.trim()}" already exists.`);
    }

    if (dto.defaultFinancialAccountId) {
      const fa = await this.prisma.financialAccount.findFirst({
        where: { id: dto.defaultFinancialAccountId, businessId: ctx.businessId, isActive: true },
      });
      if (!fa) throw new BadRequestException('Default financial account not found.');
    }

    const created = await this.prisma.paymentMethod.create({
      data: {
        businessId: ctx.businessId,
        name: dto.name.trim(),
        methodType: dto.methodType,
        defaultFinancialAccountId: dto.defaultFinancialAccountId ?? null,
      },
      include: {
        defaultFinancialAccount: {
          select: { id: true, name: true, accountType: true, providerName: true },
        },
      },
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'PAYMENT_METHOD_CREATED',
      entityType: 'payment_method',
      entityId: created.id,
      afterJson: { name: created.name, methodType: created.methodType },
    });

    return created;
  }

  async createTransfer(ctx: BusinessContext, actorUserId: string, dto: CreateTransferDto) {
    return this.transactionsService.createTransaction(ctx, actorUserId, {
      branchId: dto.branchId,
      txType: 'TRANSFER',
      txDate: dto.txDate,
      amount: dto.amount,
      description: dto.description,
      financialAccountId: dto.fromFinancialAccountId,
      targetFinancialAccountId: dto.toFinancialAccountId,
      postImmediately: true,
    });
  }

  async listReconciliations(ctx: BusinessContext) {
    const rows = await this.prisma.accountReconciliation.findMany({
      where: { businessId: ctx.businessId },
      include: {
        financialAccount: { select: { id: true, name: true, accountType: true, providerName: true } },
        reconciledByUser: { select: { id: true, fullName: true } },
      },
      orderBy: [{ statementDate: 'desc' }, { createdAt: 'desc' }],
    });

    return rows.map((r) => ({
      ...r,
      statementDate: toIsoDateOnly(r.statementDate),
      statementClosingBalance: formatMoneyDb(r.statementClosingBalance.toString()),
      ledgerBalance: formatMoneyDb(r.ledgerBalance.toString()),
      difference: formatMoneyDb(r.difference.toString()),
    }));
  }

  async createReconciliation(
    ctx: BusinessContext,
    actorUserId: string,
    dto: CreateReconciliationDto,
  ) {
    const acct = await this.prisma.financialAccount.findFirst({
      where: { id: dto.financialAccountId, businessId: ctx.businessId },
    });
    if (!acct) throw new NotFoundException('Financial account not found.');

    const statementDate = parseDateOnlyUtc(dto.statementDate);
    const ledgerBalance = await this.computeSubLedgerBalanceForAccount(
      ctx.businessId,
      acct.id,
      statementDate,
    );
    const statementClosing = toDecimal(dto.statementClosingBalance).toDecimalPlaces(4);
    const difference = statementClosing.minus(ledgerBalance).toDecimalPlaces(4);

    const created = await this.prisma.accountReconciliation.create({
      data: {
        businessId: ctx.businessId,
        financialAccountId: acct.id,
        statementDate,
        statementClosingBalance: new Prisma.Decimal(formatMoneyDb(statementClosing)),
        ledgerBalance: new Prisma.Decimal(formatMoneyDb(ledgerBalance)),
        difference: new Prisma.Decimal(formatMoneyDb(difference)),
        notes: dto.notes?.trim() || null,
        status: 'IN_PROGRESS',
        reconciledByUserId: actorUserId,
      },
      include: {
        financialAccount: { select: { id: true, name: true, accountType: true, providerName: true } },
        reconciledByUser: { select: { id: true, fullName: true } },
      },
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'RECONCILIATION_STARTED',
      entityType: 'account_reconciliation',
      entityId: created.id,
      afterJson: {
        account: acct.name,
        difference: formatMoneyDb(difference),
      },
    });

    return {
      ...created,
      statementDate: toIsoDateOnly(created.statementDate),
      statementClosingBalance: formatMoneyDb(created.statementClosingBalance.toString()),
      ledgerBalance: formatMoneyDb(created.ledgerBalance.toString()),
      difference: formatMoneyDb(created.difference.toString()),
    };
  }

  async completeReconciliation(ctx: BusinessContext, id: string, actorUserId: string) {
    const existing = await this.prisma.accountReconciliation.findFirst({
      where: { id, businessId: ctx.businessId },
    });
    if (!existing) throw new NotFoundException('Reconciliation record not found.');
    if (existing.status === 'COMPLETED') {
      throw new UnprocessableEntityException('Reconciliation is already completed.');
    }

    const updated = await this.prisma.accountReconciliation.update({
      where: { id },
      data: { status: 'COMPLETED', completedAt: new Date() },
      include: {
        financialAccount: { select: { id: true, name: true, accountType: true, providerName: true } },
        reconciledByUser: { select: { id: true, fullName: true } },
      },
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'RECONCILIATION_COMPLETED',
      entityType: 'account_reconciliation',
      entityId: id,
    });

    return {
      ...updated,
      statementDate: toIsoDateOnly(updated.statementDate),
      statementClosingBalance: formatMoneyDb(updated.statementClosingBalance.toString()),
      ledgerBalance: formatMoneyDb(updated.ledgerBalance.toString()),
      difference: formatMoneyDb(updated.difference.toString()),
    };
  }

  /**
   * Authoritative GL-backed Cash Flow Summary tied strictly to posted journal lines on 1010/1020/1030.
   */
  async getSummary(ctx: BusinessContext, query: CashFlowSummaryQueryDto) {
    const branchFilter = this.resolveBranchFilter(ctx, query.branchId);
    const liquidCodes = [
      SYSTEM_ACCOUNT_CODES.CASH_ON_HAND,
      SYSTEM_ACCOUNT_CODES.BANK_ACCOUNTS,
      SYSTEM_ACCOUNT_CODES.MOBILE_MONEY,
    ];

    const liquidAccounts = await this.prisma.account.findMany({
      where: { businessId: ctx.businessId, code: { in: liquidCodes } },
      select: { id: true, code: true, name: true },
    });
    const codeById = new Map(liquidAccounts.map((a) => [a.id, a.code]));
    const liquidIds = liquidAccounts.map((a) => a.id);

    const periodGrouped = await this.prisma.journalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        accountId: { in: liquidIds },
        ...(branchFilter ? { branchId: branchFilter } : {}),
        journalEntry: {
          businessId: ctx.businessId,
          status: { in: ['POSTED', 'REVERSED'] },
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

    let totalInflows = new Decimal(0);
    let totalOutflows = new Decimal(0);
    for (const g of periodGrouped) {
      totalInflows = totalInflows.plus(toDecimal(g._sum.debitAmount?.toString() ?? '0'));
      totalOutflows = totalOutflows.plus(toDecimal(g._sum.creditAmount?.toString() ?? '0'));
    }

    const cumulativeGrouped = await this.prisma.journalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        accountId: { in: liquidIds },
        ...(branchFilter ? { branchId: branchFilter } : {}),
        journalEntry: {
          businessId: ctx.businessId,
          status: { in: ['POSTED', 'REVERSED'] },
          ...(query.endDate ? { entryDate: { lte: parseDateOnlyUtc(query.endDate) } } : {}),
        },
      },
      _sum: { debitAmount: true, creditAmount: true },
    });

    const balancesByCode: Record<string, Decimal> = {
      '1010': new Decimal(0),
      '1020': new Decimal(0),
      '1030': new Decimal(0),
    };
    for (const g of cumulativeGrouped) {
      const code = codeById.get(g.accountId);
      if (!code) continue;
      const dr = toDecimal(g._sum.debitAmount?.toString() ?? '0');
      const cr = toDecimal(g._sum.creditAmount?.toString() ?? '0');
      balancesByCode[code] = balancesByCode[code].plus(dr.minus(cr));
    }

    const totalLiquidCash = balancesByCode['1010']
      .plus(balancesByCode['1020'])
      .plus(balancesByCode['1030']);

    return {
      startDate: query.startDate ?? null,
      endDate: query.endDate ?? null,
      totalInflows: formatMoneyDb(totalInflows),
      totalOutflows: formatMoneyDb(totalOutflows),
      netCashMovement: formatMoneyDb(totalInflows.minus(totalOutflows)),
      cashBalance: formatMoneyDb(balancesByCode['1010']),
      bankBalance: formatMoneyDb(balancesByCode['1020']),
      mobileMoneyBalance: formatMoneyDb(balancesByCode['1030']),
      totalLiquidCash: formatMoneyDb(totalLiquidCash),
    };
  }
}

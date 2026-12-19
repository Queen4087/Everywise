import { ForbiddenException, Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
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
import { ReportsService } from '../reports/reports.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reportsService: ReportsService,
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
   * Authoritative Overview Dashboard KPIs derived 100% from posted GL lines.
   * Zero hardcoded placeholder financial figures.
   */
  async getOverview(
    ctx: BusinessContext,
    params: { branchId?: string; startDate?: string; endDate?: string },
  ) {
    const branchFilter = this.resolveBranchFilter(ctx, params.branchId);
    const hasReportsPerm = ctx.permissions.has('reports:read') || ctx.permissions.has('accounting:statements:read');

    const [incomeStatement, balanceSheet, expenseReport, recentTransactions, accounts] =
      await Promise.all([
        hasReportsPerm
          ? this.reportsService.getIncomeStatement(ctx, params)
          : Promise.resolve(null),
        hasReportsPerm
          ? this.reportsService.getBalanceSheet(ctx, {
              branchId: params.branchId,
              asOfDate: params.endDate,
            })
          : Promise.resolve(null),
        hasReportsPerm ? this.reportsService.getExpenseReport(ctx, params) : Promise.resolve(null),
        this.prisma.financialTransaction.findMany({
          where: {
            businessId: ctx.businessId,
            ...(branchFilter ? { branchId: branchFilter } : {}),
          },
          include: {
            branch: { select: { id: true, code: true, name: true } },
            category: { select: { name: true } },
            financialAccount: { select: { name: true, accountType: true } },
          },
          orderBy: [{ txDate: 'desc' }, { createdAt: 'desc' }],
          take: 8,
        }),
        this.prisma.account.findMany({
          where: {
            businessId: ctx.businessId,
            code: {
              in: [
                SYSTEM_ACCOUNT_CODES.CASH_ON_HAND,
                SYSTEM_ACCOUNT_CODES.BANK_ACCOUNTS,
                SYSTEM_ACCOUNT_CODES.MOBILE_MONEY,
                SYSTEM_ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
                SYSTEM_ACCOUNT_CODES.ACCOUNTS_PAYABLE,
              ],
            },
          },
          select: { id: true, code: true },
        }),
      ]);

    const keyBal: Record<string, Decimal> = {
      '1010': new Decimal(0),
      '1020': new Decimal(0),
      '1030': new Decimal(0),
      '1100': new Decimal(0),
      '2010': new Decimal(0),
    };

    if (accounts.length > 0) {
      const codeById = new Map(accounts.map((a) => [a.id, a.code]));
      const grouped = await this.prisma.journalEntryLine.groupBy({
        by: ['accountId'],
        where: {
          accountId: { in: accounts.map((a) => a.id) },
          ...(branchFilter ? { branchId: branchFilter } : {}),
          journalEntry: {
            businessId: ctx.businessId,
            status: { in: ['POSTED', 'REVERSED'] },
            ...(params.endDate ? { entryDate: { lte: parseDateOnlyUtc(params.endDate) } } : {}),
          },
        },
        _sum: { debitAmount: true, creditAmount: true },
      });

      for (const g of grouped) {
        const code = codeById.get(g.accountId);
        if (!code) continue;
        const dr = toDecimal(g._sum.debitAmount?.toString() ?? '0');
        const cr = toDecimal(g._sum.creditAmount?.toString() ?? '0');
        keyBal[code] = code === '2010' ? cr.minus(dr) : dr.minus(cr);
      }
    }

    const totalLiquidCash = keyBal['1010'].plus(keyBal['1020']).plus(keyBal['1030']);

    // Monthly Revenue vs Expenses vs Profit trend over last 6 months (or filtered range)
    const monthlyTrend: Array<{
      month: string;
      revenue: string;
      expenses: string;
      profit: string;
    }> = [];

    if (hasReportsPerm) {
      const trendLines = await this.prisma.journalEntryLine.findMany({
        where: {
          ...(branchFilter ? { branchId: branchFilter } : {}),
          account: { type: { in: ['REVENUE', 'EXPENSE'] } },
          journalEntry: {
            businessId: ctx.businessId,
            status: { in: ['POSTED', 'REVERSED'] },
            ...(params.startDate || params.endDate
              ? {
                  entryDate: {
                    ...(params.startDate ? { gte: parseDateOnlyUtc(params.startDate) } : {}),
                    ...(params.endDate ? { lte: parseDateOnlyUtc(params.endDate) } : {}),
                  },
                }
              : {}),
          },
        },
        select: {
          debitAmount: true,
          creditAmount: true,
          account: { select: { type: true } },
          journalEntry: { select: { entryDate: true } },
        },
      });

      const buckets = new Map<string, { revenue: Decimal; expenses: Decimal }>();
      for (const line of trendLines) {
        const ym = toIsoDateOnly(line.journalEntry.entryDate).slice(0, 7);
        const existing = buckets.get(ym) ?? {
          revenue: new Decimal(0),
          expenses: new Decimal(0),
        };
        const dr = toDecimal(line.debitAmount.toString());
        const cr = toDecimal(line.creditAmount.toString());
        if (line.account.type === 'REVENUE') {
          existing.revenue = existing.revenue.plus(cr.minus(dr));
        } else {
          existing.expenses = existing.expenses.plus(dr.minus(cr));
        }
        buckets.set(ym, existing);
      }

      for (const month of Array.from(buckets.keys()).sort()) {
        const b = buckets.get(month)!;
        monthlyTrend.push({
          month,
          revenue: formatMoneyDb(b.revenue),
          expenses: formatMoneyDb(b.expenses),
          profit: formatMoneyDb(b.revenue.minus(b.expenses)),
        });
      }
    }

    const totalRevenue = incomeStatement?.totals.netRevenue ?? '0.0000';
    const netProfit = incomeStatement?.totals.netProfit ?? '0.0000';

    return {
      kpis: {
        netRevenue: totalRevenue,
        cogs: incomeStatement?.totals.cogs ?? '0.0000',
        grossProfit: incomeStatement?.totals.grossProfit ?? '0.0000',
        operatingExpenses: incomeStatement?.totals.operatingExpenses ?? '0.0000',
        netProfit,
        netMarginPercent: formatPercentSafe(netProfit, totalRevenue),
        cashBalance: formatMoneyDb(keyBal['1010']),
        bankBalance: formatMoneyDb(keyBal['1020']),
        mobileMoneyBalance: formatMoneyDb(keyBal['1030']),
        totalLiquidCash: formatMoneyDb(totalLiquidCash),
        receivablesBalance: formatMoneyDb(keyBal['1100']),
        payablesBalance: formatMoneyDb(keyBal['2010']),
        isBalanceSheetBalanced: balanceSheet?.totals.isBalanced ?? true,
      },
      monthlyTrend,
      expenseBreakdown: expenseReport?.items.slice(0, 6) ?? [],
      recentTransactions: recentTransactions.map((tx) => ({
        id: tx.id,
        referenceNo: tx.referenceNo,
        txType: tx.txType,
        txDate: toIsoDateOnly(tx.txDate),
        amount: formatMoneyDb(tx.amount.toString()),
        description: tx.description,
        approvalStatus: tx.approvalStatus,
        branch: tx.branch,
        categoryName: tx.category?.name ?? null,
        accountName: tx.financialAccount.name,
      })),
    };
  }
}

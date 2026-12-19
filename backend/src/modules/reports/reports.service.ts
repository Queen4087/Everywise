import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import Decimal from 'decimal.js';
import { SYSTEM_ACCOUNT_CODES } from '../../common/constants/coa.constants';
import { PrismaService } from '../../common/database/prisma.service';
import { BusinessContext } from '../../common/decorators/auth.decorators';
import {
  formatMoneyDb,
  formatPercentSafe,
  parseDateOnlyUtc,
  toDecimal,
} from '../../common/utils/decimal.utils';
import { AccountingService } from '../accounting/accounting.service';
import {
  BalanceSheetQueryDto,
  ExportFormat,
  ExportReportDto,
  ReportDateRangeQueryDto,
  ReportType,
} from './dto/reports.dto';
import { ExportTablePayload, ReportExportService } from './report-export.service';

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountingService: AccountingService,
    private readonly exportService: ReportExportService,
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

  async getIncomeStatement(ctx: BusinessContext, query: ReportDateRangeQueryDto) {
    const branchFilter = this.resolveBranchFilter(ctx, query.branchId);
    const accounts = await this.prisma.account.findMany({
      where: { businessId: ctx.businessId, type: { in: ['REVENUE', 'EXPENSE'] } },
      orderBy: { code: 'asc' },
    });

    const grouped = await this.prisma.journalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        accountId: { in: accounts.map((a) => a.id) },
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
    const byAcct = new Map(grouped.map((g) => [g.accountId, g._sum]));

    const revenueLines: Array<{ code: string; name: string; amount: string }> = [];
    const cogsLines: Array<{ code: string; name: string; amount: string }> = [];
    const opexLines: Array<{ code: string; name: string; amount: string }> = [];
    const otherExpenseLines: Array<{ code: string; name: string; amount: string }> = [];

    let netRevenue = new Decimal(0);
    let totalCogs = new Decimal(0);
    let totalOpex = new Decimal(0);
    let totalOtherExpenses = new Decimal(0);

    for (const acct of accounts) {
      const s = byAcct.get(acct.id);
      const dr = toDecimal(s?.debitAmount?.toString() ?? '0');
      const cr = toDecimal(s?.creditAmount?.toString() ?? '0');

      if (acct.type === 'REVENUE') {
        const net = cr.minus(dr);
        if (net.isZero()) continue;
        revenueLines.push({ code: acct.code, name: acct.name, amount: formatMoneyDb(net) });
        netRevenue = netRevenue.plus(net);
      } else {
        const net = dr.minus(cr);
        if (net.isZero()) continue;
        const line = { code: acct.code, name: acct.name, amount: formatMoneyDb(net) };
        if (
          acct.subType === 'COGS' ||
          acct.code === SYSTEM_ACCOUNT_CODES.COGS ||
          acct.code === SYSTEM_ACCOUNT_CODES.INVENTORY_SHRINKAGE
        ) {
          cogsLines.push(line);
          totalCogs = totalCogs.plus(net);
        } else if (acct.subType === 'OTHER_EXPENSE' || acct.code.startsWith('69')) {
          otherExpenseLines.push(line);
          totalOtherExpenses = totalOtherExpenses.plus(net);
        } else {
          opexLines.push(line);
          totalOpex = totalOpex.plus(net);
        }
      }
    }

    const grossProfit = netRevenue.minus(totalCogs);
    const operatingProfit = grossProfit.minus(totalOpex);
    const netProfit = operatingProfit.minus(totalOtherExpenses);

    return {
      startDate: query.startDate ?? null,
      endDate: query.endDate ?? null,
      branchId: query.branchId ?? null,
      revenueLines,
      cogsLines,
      operatingExpenseLines: opexLines,
      otherExpenseLines,
      totals: {
        netRevenue: formatMoneyDb(netRevenue),
        cogs: formatMoneyDb(totalCogs),
        grossProfit: formatMoneyDb(grossProfit),
        grossMarginPercent: formatPercentSafe(grossProfit, netRevenue),
        operatingExpenses: formatMoneyDb(totalOpex),
        operatingProfit: formatMoneyDb(operatingProfit),
        operatingMarginPercent: formatPercentSafe(operatingProfit, netRevenue),
        otherExpenses: formatMoneyDb(totalOtherExpenses),
        netProfit: formatMoneyDb(netProfit),
        netMarginPercent: formatPercentSafe(netProfit, netRevenue),
      },
    };
  }

  async getBalanceSheet(ctx: BusinessContext, query: BalanceSheetQueryDto) {
    const branchFilter = this.resolveBranchFilter(ctx, query.branchId);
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
          ...(query.asOfDate ? { entryDate: { lte: parseDateOnlyUtc(query.asOfDate) } } : {}),
        },
      },
      _sum: { debitAmount: true, creditAmount: true },
    });
    const byAcct = new Map(grouped.map((g) => [g.accountId, g._sum]));

    const assets: Array<{ code: string; name: string; amount: string }> = [];
    const liabilities: Array<{ code: string; name: string; amount: string }> = [];
    const equity: Array<{ code: string; name: string; amount: string }> = [];

    let totalAssets = new Decimal(0);
    let totalLiabilities = new Decimal(0);
    let totalEquityBeforeEarnings = new Decimal(0);
    let accumulatedNetProfit = new Decimal(0);

    for (const acct of accounts) {
      const s = byAcct.get(acct.id);
      const dr = toDecimal(s?.debitAmount?.toString() ?? '0');
      const cr = toDecimal(s?.creditAmount?.toString() ?? '0');

      if (acct.type === 'ASSET') {
        const bal = dr.minus(cr);
        if (!bal.isZero()) {
          assets.push({ code: acct.code, name: acct.name, amount: formatMoneyDb(bal) });
          totalAssets = totalAssets.plus(bal);
        }
      } else if (acct.type === 'LIABILITY') {
        const bal = cr.minus(dr);
        if (!bal.isZero()) {
          liabilities.push({ code: acct.code, name: acct.name, amount: formatMoneyDb(bal) });
          totalLiabilities = totalLiabilities.plus(bal);
        }
      } else if (acct.type === 'EQUITY') {
        const bal = cr.minus(dr);
        if (!bal.isZero()) {
          equity.push({ code: acct.code, name: acct.name, amount: formatMoneyDb(bal) });
          totalEquityBeforeEarnings = totalEquityBeforeEarnings.plus(bal);
        }
      } else if (acct.type === 'REVENUE') {
        accumulatedNetProfit = accumulatedNetProfit.plus(cr.minus(dr));
      } else if (acct.type === 'EXPENSE') {
        accumulatedNetProfit = accumulatedNetProfit.minus(dr.minus(cr));
      }
    }

    if (!accumulatedNetProfit.isZero()) {
      equity.push({
        code: 'NET-PROFIT',
        name: 'Current / Accumulated Net Profit',
        amount: formatMoneyDb(accumulatedNetProfit),
      });
    }

    const totalEquity = totalEquityBeforeEarnings.plus(accumulatedNetProfit);
    const totalLiabilitiesAndEquity = totalLiabilities.plus(totalEquity);
    const diff = totalAssets.minus(totalLiabilitiesAndEquity).toDecimalPlaces(4);

    return {
      asOfDate: query.asOfDate ?? null,
      branchId: query.branchId ?? null,
      assets,
      liabilities,
      equity,
      totals: {
        totalAssets: formatMoneyDb(totalAssets),
        totalLiabilities: formatMoneyDb(totalLiabilities),
        totalEquity: formatMoneyDb(totalEquity),
        totalLiabilitiesAndEquity: formatMoneyDb(totalLiabilitiesAndEquity),
        difference: formatMoneyDb(diff),
        isBalanced: diff.isZero(),
      },
    };
  }

  /**
   * Direct-method Cash Flow Statement classified from posted entries affecting liquid GL accounts (1010/1020/1030).
   */
  async getCashFlowStatement(ctx: BusinessContext, query: ReportDateRangeQueryDto) {
    const branchFilter = this.resolveBranchFilter(ctx, query.branchId);
    const liquidCodes = new Set<string>([
      SYSTEM_ACCOUNT_CODES.CASH_ON_HAND,
      SYSTEM_ACCOUNT_CODES.BANK_ACCOUNTS,
      SYSTEM_ACCOUNT_CODES.MOBILE_MONEY,
    ]);
    const investingCodes = new Set<string>([SYSTEM_ACCOUNT_CODES.FIXED_ASSETS]);
    const financingCodes = new Set<string>([
      SYSTEM_ACCOUNT_CODES.LOANS_PAYABLE,
      SYSTEM_ACCOUNT_CODES.OWNERS_CAPITAL,
      SYSTEM_ACCOUNT_CODES.OWNERS_DRAWINGS,
    ]);

    const accounts = await this.prisma.account.findMany({
      where: { businessId: ctx.businessId },
      select: { id: true, code: true, type: true },
    });
    const liquidIds = accounts.filter((a) => liquidCodes.has(a.code)).map((a) => a.id);

    let openingCash = new Decimal(0);
    if (query.startDate) {
      const priorAgg = await this.prisma.journalEntryLine.aggregate({
        where: {
          accountId: { in: liquidIds },
          ...(branchFilter ? { branchId: branchFilter } : {}),
          journalEntry: {
            businessId: ctx.businessId,
            status: { in: ['POSTED', 'REVERSED'] },
            entryDate: { lt: parseDateOnlyUtc(query.startDate) },
          },
        },
        _sum: { debitAmount: true, creditAmount: true },
      });
      openingCash = toDecimal(priorAgg._sum.debitAmount?.toString() ?? '0').minus(
        toDecimal(priorAgg._sum.creditAmount?.toString() ?? '0'),
      );
    }

    const entriesWithCash = await this.prisma.journalEntry.findMany({
      where: {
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
        lines: {
          some: {
            accountId: { in: liquidIds },
            ...(branchFilter ? { branchId: branchFilter } : {}),
          },
        },
      },
      include: {
        lines: {
          include: { account: { select: { code: true } } },
        },
      },
    });

    let operatingIn = new Decimal(0);
    let operatingOut = new Decimal(0);
    let investingIn = new Decimal(0);
    let investingOut = new Decimal(0);
    let financingIn = new Decimal(0);
    let financingOut = new Decimal(0);

    for (const je of entriesWithCash) {
      let cashDelta = new Decimal(0);
      let hasInvesting = false;
      let hasFinancing = false;
      let hasNonLiquid = false;

      for (const line of je.lines) {
        if (liquidCodes.has(line.account.code)) {
          cashDelta = cashDelta
            .plus(toDecimal(line.debitAmount.toString()))
            .minus(toDecimal(line.creditAmount.toString()));
        } else {
          hasNonLiquid = true;
          if (investingCodes.has(line.account.code)) hasInvesting = true;
          if (financingCodes.has(line.account.code)) hasFinancing = true;
        }
      }

      // Skip pure internal liquid-to-liquid transfers (cashDelta === 0)
      if (!hasNonLiquid || cashDelta.isZero()) continue;

      if (hasInvesting) {
        if (cashDelta.greaterThan(0)) investingIn = investingIn.plus(cashDelta);
        else investingOut = investingOut.plus(cashDelta.abs());
      } else if (hasFinancing) {
        if (cashDelta.greaterThan(0)) financingIn = financingIn.plus(cashDelta);
        else financingOut = financingOut.plus(cashDelta.abs());
      } else {
        if (cashDelta.greaterThan(0)) operatingIn = operatingIn.plus(cashDelta);
        else operatingOut = operatingOut.plus(cashDelta.abs());
      }
    }

    const netOperating = operatingIn.minus(operatingOut);
    const netInvesting = investingIn.minus(investingOut);
    const netFinancing = financingIn.minus(financingOut);
    const netChange = netOperating.plus(netInvesting).plus(netFinancing);
    const closingCash = openingCash.plus(netChange);

    return {
      startDate: query.startDate ?? null,
      endDate: query.endDate ?? null,
      openingCash: formatMoneyDb(openingCash),
      operatingActivities: {
        inflows: formatMoneyDb(operatingIn),
        outflows: formatMoneyDb(operatingOut),
        netCash: formatMoneyDb(netOperating),
      },
      investingActivities: {
        inflows: formatMoneyDb(investingIn),
        outflows: formatMoneyDb(investingOut),
        netCash: formatMoneyDb(netInvesting),
      },
      financingActivities: {
        inflows: formatMoneyDb(financingIn),
        outflows: formatMoneyDb(financingOut),
        netCash: formatMoneyDb(netFinancing),
      },
      netCashChange: formatMoneyDb(netChange),
      closingCash: formatMoneyDb(closingCash),
    };
  }

  async getExpenseReport(ctx: BusinessContext, query: ReportDateRangeQueryDto) {
    const is = await this.getIncomeStatement(ctx, query);
    const allExpenses = [...is.operatingExpenseLines, ...is.otherExpenseLines];
    const total = allExpenses.reduce(
      (acc, l) => acc.plus(toDecimal(l.amount)),
      new Decimal(0),
    );

    return {
      startDate: query.startDate ?? null,
      endDate: query.endDate ?? null,
      totalExpenses: formatMoneyDb(total),
      items: allExpenses
        .map((line) => ({
          ...line,
          sharePercent: formatPercentSafe(line.amount, total) ?? '0.00',
        }))
        .sort((a, b) => toDecimal(b.amount).cmp(toDecimal(a.amount))),
    };
  }

  async getTaxSummary(ctx: BusinessContext, query: ReportDateRangeQueryDto) {
    const branchFilter = this.resolveBranchFilter(ctx, query.branchId);
    const taxCodes = [
      SYSTEM_ACCOUNT_CODES.INPUT_VAT_RECEIVABLE,
      SYSTEM_ACCOUNT_CODES.OUTPUT_VAT_PAYABLE,
      SYSTEM_ACCOUNT_CODES.WITHHOLDING_RECEIVABLE,
      SYSTEM_ACCOUNT_CODES.WITHHOLDING_PAYABLE,
    ];
    const accounts = await this.prisma.account.findMany({
      where: { businessId: ctx.businessId, code: { in: taxCodes } },
      select: { id: true, code: true },
    });
    const codeById = new Map(accounts.map((a) => [a.id, a.code]));

    const grouped = await this.prisma.journalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        accountId: { in: accounts.map((a) => a.id) },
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

    const map: Record<string, Decimal> = {
      '1300': new Decimal(0),
      '2100': new Decimal(0),
      '1310': new Decimal(0),
      '2110': new Decimal(0),
    };
    for (const g of grouped) {
      const code = codeById.get(g.accountId);
      if (!code) continue;
      const dr = toDecimal(g._sum.debitAmount?.toString() ?? '0');
      const cr = toDecimal(g._sum.creditAmount?.toString() ?? '0');
      map[code] = code.startsWith('1') ? dr.minus(cr) : cr.minus(dr);
    }

    const netVatPayable = map['2100'].minus(map['1300']);

    return {
      startDate: query.startDate ?? null,
      endDate: query.endDate ?? null,
      inputVatReceivable: formatMoneyDb(map['1300']),
      outputVatPayable: formatMoneyDb(map['2100']),
      netVatPayable: formatMoneyDb(netVatPayable),
      withholdingReceivable: formatMoneyDb(map['1310']),
      withholdingPayable: formatMoneyDb(map['2110']),
      disclaimer:
        'Operational tax summary for management visibility. Review with a qualified Ethiopian accountant or tax advisor before statutory filing.',
    };
  }

  async exportReport(
    ctx: BusinessContext,
    dto: ExportReportDto,
  ): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
    const business = await this.prisma.business.findUnique({
      where: { id: ctx.businessId },
      select: { name: true, baseCurrency: true },
    });
    if (!business) throw new NotFoundException('Business not found.');

    const rangeLabel =
      dto.startDate || dto.endDate
        ? `Period: ${dto.startDate ?? 'Start'} to ${dto.endDate ?? 'Present'}`
        : 'All posted periods';

    let payload: ExportTablePayload;

    if (dto.reportType === ReportType.INCOME_STATEMENT) {
      const data = await this.getIncomeStatement(ctx, dto);
      payload = {
        title: 'Income Statement',
        businessName: business.name,
        currency: business.baseCurrency,
        subtitle: rangeLabel,
        headers: ['Code', 'Account', 'Section', `Amount (${business.baseCurrency})`],
        rows: [
          ...data.revenueLines.map((l) => [l.code, l.name, 'Revenue', l.amount]),
          ...data.cogsLines.map((l) => [l.code, l.name, 'COGS', l.amount]),
          ...data.operatingExpenseLines.map((l) => [l.code, l.name, 'Operating Expense', l.amount]),
          ...data.otherExpenseLines.map((l) => [l.code, l.name, 'Other Expense', l.amount]),
        ],
        totalsRow: ['', 'Net Profit', '', data.totals.netProfit],
      };
    } else if (dto.reportType === ReportType.BALANCE_SHEET) {
      const data = await this.getBalanceSheet(ctx, { branchId: dto.branchId, asOfDate: dto.endDate });
      payload = {
        title: 'Balance Sheet',
        businessName: business.name,
        currency: business.baseCurrency,
        subtitle: `As of: ${dto.endDate ?? 'Latest posted entry'}`,
        headers: ['Code', 'Account', 'Section', `Balance (${business.baseCurrency})`],
        rows: [
          ...data.assets.map((l) => [l.code, l.name, 'Asset', l.amount]),
          ...data.liabilities.map((l) => [l.code, l.name, 'Liability', l.amount]),
          ...data.equity.map((l) => [l.code, l.name, 'Equity', l.amount]),
        ],
        totalsRow: ['', 'Total Assets / L+E', '', `${data.totals.totalAssets} / ${data.totals.totalLiabilitiesAndEquity}`],
      };
    } else if (dto.reportType === ReportType.CASH_FLOW) {
      const data = await this.getCashFlowStatement(ctx, dto);
      payload = {
        title: 'Cash Flow Statement',
        businessName: business.name,
        currency: business.baseCurrency,
        subtitle: rangeLabel,
        headers: ['Category', 'Inflows', 'Outflows', `Net (${business.baseCurrency})`],
        rows: [
          ['Opening Cash', '', '', data.openingCash],
          ['Operating Activities', data.operatingActivities.inflows, data.operatingActivities.outflows, data.operatingActivities.netCash],
          ['Investing Activities', data.investingActivities.inflows, data.investingActivities.outflows, data.investingActivities.netCash],
          ['Financing Activities', data.financingActivities.inflows, data.financingActivities.outflows, data.financingActivities.netCash],
        ],
        totalsRow: ['Closing Cash', '', '', data.closingCash],
      };
    } else if (dto.reportType === ReportType.EXPENSES) {
      const data = await this.getExpenseReport(ctx, dto);
      payload = {
        title: 'Expense Report',
        businessName: business.name,
        currency: business.baseCurrency,
        subtitle: rangeLabel,
        headers: ['Code', 'Expense Account', 'Share (%)', `Amount (${business.baseCurrency})`],
        rows: data.items.map((item) => [item.code, item.name, `${item.sharePercent}%`, item.amount]),
        totalsRow: ['', 'Total Expenses', '100.00%', data.totalExpenses],
      };
    } else if (dto.reportType === ReportType.TAX_SUMMARY) {
      const data = await this.getTaxSummary(ctx, dto);
      payload = {
        title: 'Tax Summary',
        businessName: business.name,
        currency: business.baseCurrency,
        subtitle: rangeLabel,
        headers: ['Tax Account', `Amount (${business.baseCurrency})`],
        rows: [
          ['Output VAT Payable (2100)', data.outputVatPayable],
          ['Input VAT Receivable (1300)', data.inputVatReceivable],
          ['Net VAT Payable / (Refundable)', data.netVatPayable],
          ['Withholding Tax Receivable (1310)', data.withholdingReceivable],
          ['Withholding Tax Payable (2110)', data.withholdingPayable],
        ],
      };
    } else {
      const tb = await this.accountingService.getTrialBalance(ctx, {
        branchId: dto.branchId,
        startDate: dto.startDate,
        asOfDate: dto.endDate,
      });
      payload = {
        title: 'Trial Balance',
        businessName: business.name,
        currency: business.baseCurrency,
        subtitle: rangeLabel,
        headers: ['Code', 'Account', 'Debit Balance', 'Credit Balance'],
        rows: tb.accounts.map((a) => [a.code, a.name, a.debitBalance, a.creditBalance]),
        totalsRow: ['', 'Totals', tb.totalDebits, tb.totalCredits],
      };
    }

    const baseSlug = `everwise-${dto.reportType.toLowerCase()}-${new Date().toISOString().slice(0, 10)}`;

    if (dto.format === ExportFormat.CSV) {
      return {
        buffer: this.exportService.buildCsvBuffer(payload),
        mimeType: 'text/csv; charset=utf-8',
        filename: `${baseSlug}.csv`,
      };
    }

    if (dto.format === ExportFormat.XLSX) {
      return {
        buffer: await this.exportService.buildXlsxBuffer(payload),
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        filename: `${baseSlug}.xlsx`,
      };
    }

    return {
      buffer: await this.exportService.buildPdfBuffer(payload),
      mimeType: 'application/pdf',
      filename: `${baseSlug}.pdf`,
    };
  }
}

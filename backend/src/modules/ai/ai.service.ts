import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AnomalyStatus, ForecastType, Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import { PrismaService } from '../../common/database/prisma.service';
import { BusinessContext } from '../../common/decorators/auth.decorators';
import { toDecimal, toIsoDateOnly } from '../../common/utils/decimal.utils';
import { DashboardService } from '../dashboard/dashboard.service';
import { InventoryService } from '../inventory/inventory.service';
import { ReportsService } from '../reports/reports.service';
import {
  CreateConversationDto,
  MessageFeedbackDto,
  RefreshForecastDto,
} from './dto/ai.dto';

export interface AiToolCitation {
  label: string;
  route: string;
  metric?: string;
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly dashboardService: DashboardService,
    private readonly reportsService: ReportsService,
    private readonly inventoryService: InventoryService,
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

  // ==================== Authoritative Grounded Tool Layer ====================

  async executeFinancialSummaryTool(
    ctx: BusinessContext,
    userId: string,
    conversationId: string | null,
    branchId?: string,
  ) {
    const started = Date.now();
    const overview = await this.dashboardService.getOverview(ctx, { branchId });
    await this.prisma.aiAnalysisLog.create({
      data: {
        businessId: ctx.businessId,
        userId,
        conversationId,
        toolName: 'get_financial_summary',
        toolArgsJson: { branchId: branchId ?? null },
        executionMs: Date.now() - started,
        status: 'OK',
      },
    });
    return overview;
  }

  async executeInventoryAlertsTool(
    ctx: BusinessContext,
    userId: string,
    conversationId: string | null,
    branchId?: string,
  ) {
    const started = Date.now();
    const alerts = await this.inventoryService.getAlerts(ctx, branchId);
    await this.prisma.aiAnalysisLog.create({
      data: {
        businessId: ctx.businessId,
        userId,
        conversationId,
        toolName: 'get_low_stock_alerts',
        toolArgsJson: { branchId: branchId ?? null },
        executionMs: Date.now() - started,
        status: 'OK',
      },
    });
    return alerts;
  }

  async executeExpenseReportTool(
    ctx: BusinessContext,
    userId: string,
    conversationId: string | null,
    branchId?: string,
  ) {
    const started = Date.now();
    const report = await this.reportsService.getExpenseReport(ctx, { branchId });
    await this.prisma.aiAnalysisLog.create({
      data: {
        businessId: ctx.businessId,
        userId,
        conversationId,
        toolName: 'get_expense_report',
        toolArgsJson: { branchId: branchId ?? null },
        executionMs: Date.now() - started,
        status: 'OK',
      },
    });
    return report;
  }

  // ==================== Conversations & Grounded Q&A ====================

  async listConversations(ctx: BusinessContext, userId: string) {
    return this.prisma.aiConversation.findMany({
      where: { businessId: ctx.businessId, userId, deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      take: 30,
    });
  }

  async createConversation(ctx: BusinessContext, userId: string, dto: CreateConversationDto) {
    if (dto.branchId) this.resolveBranchFilter(ctx, dto.branchId);
    return this.prisma.aiConversation.create({
      data: {
        businessId: ctx.businessId,
        userId,
        branchId: dto.branchId ?? null,
        title: dto.title?.trim() || 'New Financial Analysis',
      },
    });
  }

  async getConversation(ctx: BusinessContext, userId: string, id: string) {
    const conv = await this.prisma.aiConversation.findFirst({
      where: { id, businessId: ctx.businessId, userId, deletedAt: null },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!conv) throw new NotFoundException('Conversation not found.');
    return conv;
  }

  async deleteConversation(ctx: BusinessContext, userId: string, id: string) {
    const conv = await this.prisma.aiConversation.findFirst({
      where: { id, businessId: ctx.businessId, userId, deletedAt: null },
    });
    if (!conv) throw new NotFoundException('Conversation not found.');
    await this.prisma.aiConversation.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    return { deleted: true };
  }

  async askQuestion(ctx: BusinessContext, userId: string, conversationId: string, question: string) {
    const conv = await this.prisma.aiConversation.findFirst({
      where: { id: conversationId, businessId: ctx.businessId, userId, deletedAt: null },
    });
    if (!conv) throw new NotFoundException('Conversation not found.');

    const business = await this.prisma.business.findUnique({
      where: { id: ctx.businessId },
      select: { name: true, baseCurrency: true },
    });
    const currency = business?.baseCurrency ?? 'ETB';
    const llmProvider = this.configService.get<string>('LLM_PROVIDER', 'none');

    // Save user message
    await this.prisma.aiMessage.create({
      data: { conversationId, role: 'USER', content: question },
    });

    // Gather strictly authorized, branch-scoped live GL data via controlled internal tools
    const [overview, lowStock, expenseReport] = await Promise.all([
      this.executeFinancialSummaryTool(ctx, userId, conversationId, conv.branchId ?? undefined),
      this.executeInventoryAlertsTool(ctx, userId, conversationId, conv.branchId ?? undefined),
      this.executeExpenseReportTool(ctx, userId, conversationId, conv.branchId ?? undefined),
    ]);

    const citations: AiToolCitation[] = [
      { label: 'Overview Dashboard', route: '/dashboard', metric: `${currency} ${overview.kpis.netProfit}` },
      { label: 'Income Statement', route: '/reports', metric: `${currency} ${overview.kpis.netRevenue}` },
      { label: 'Cash Flow Summary', route: '/cash-flow', metric: `${currency} ${overview.kpis.totalLiquidCash}` },
    ];
    if (lowStock.length > 0) {
      citations.push({ label: 'Low Stock Inventory', route: '/inventory', metric: `${lowStock.length} item(s)` });
    }

    const qLow = question.toLowerCase();
    const sections: string[] = [];

    if (qLow.includes('cash') || qLow.includes('bank') || qLow.includes('telebirr') || qLow.includes('liquid')) {
      sections.push(
        `**Liquid Cash Position (${currency}):** Total **${overview.kpis.totalLiquidCash}** — Cash on Hand: **${overview.kpis.cashBalance}**, Bank: **${overview.kpis.bankBalance}**, Mobile Money (Telebirr/CBE Birr): **${overview.kpis.mobileMoneyBalance}**.`,
      );
    }

    if (qLow.includes('profit') || qLow.includes('revenue') || qLow.includes('margin') || qLow.includes('sales') || sections.length === 0) {
      sections.push(
        `**Profit & Revenue Summary (${currency}):** Net Revenue **${overview.kpis.netRevenue}**, COGS **${overview.kpis.cogs}**, Gross Profit **${overview.kpis.grossProfit}**, Operating Expenses **${overview.kpis.operatingExpenses}**, **Net Profit ${overview.kpis.netProfit}**` +
          (overview.kpis.netMarginPercent ? ` (net margin **${overview.kpis.netMarginPercent}%**).` : '.'),
      );
    }

    if (qLow.includes('expense') || qLow.includes('cost') || qLow.includes('spend')) {
      const top = expenseReport.items.slice(0, 3);
      if (top.length > 0) {
        sections.push(
          `**Top Expense Drivers:** ${top.map((t) => `${t.name} (${currency} ${t.amount}, ${t.sharePercent}%)`).join('; ')}.`,
        );
      } else {
        sections.push('No operating expenses have been posted yet.');
      }
    }

    if (qLow.includes('stock') || qLow.includes('inventory') || qLow.includes('reorder')) {
      if (lowStock.length > 0) {
        sections.push(
          `**Inventory Alerts (${lowStock.length} low):** ${lowStock
            .slice(0, 5)
            .map((b) => `${b.product.name} (${b.branch.code}: ${Number(b.quantityOnHand).toFixed(2)} ${b.product.unit})`)
            .join(', ')}.`,
        );
      } else {
        sections.push('All tracked inventory items are currently above minimum stock thresholds.');
      }
    }

    if (qLow.includes('receivable') || qLow.includes('payable') || qLow.includes('credit') || qLow.includes('owe')) {
      sections.push(
        `**AR / AP Balances (${currency}):** Accounts Receivable **${overview.kpis.receivablesBalance}**, Accounts Payable **${overview.kpis.payablesBalance}**.`,
      );
    }

    let llmConfigured = false;
    let answer = sections.join('\n\n');

    if (llmProvider !== 'none') {
      const aiUrl = this.configService.get<string>('AI_SERVICE_URL', 'http://localhost:8000');
      const token = this.configService.get<string>('AI_INTERNAL_SERVICE_TOKEN', '');
      try {
        const resp = await fetch(`${aiUrl}/internal/llm/explain`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Internal-Service-Token': token },
          body: JSON.stringify({
            question,
            contextJson: {
              currency,
              businessName: business?.name ?? 'Business',
              kpis: overview.kpis,
              topExpenses: expenseReport.items.slice(0, 5),
              lowStockCount: lowStock.length,
              lowStockItems: lowStock.slice(0, 5).map((b) => ({
                name: b.product.name,
                branch: b.branch.code,
                quantityOnHand: b.quantityOnHand.toString(),
                unit: b.product.unit,
              })),
            },
          }),
          signal: AbortSignal.timeout(20000),
        });
        if (resp.ok) {
          const llmRes = (await resp.json()) as { configured?: boolean; content?: string | null };
          if (llmRes.configured && llmRes.content) {
            answer = llmRes.content;
            llmConfigured = true;
          }
        }
      } catch (err) {
        this.logger.warn(`LLM explain fallback to deterministic GL summary: ${err instanceof Error ? err.message : 'error'}`);
      }
    }

    if (!llmConfigured) {
      answer = `${sections.join('\n\n')}\n\n_Note: Figures above come directly from your posted General Ledger via authorized Everwise tools. External LLM conversational reasoning is not configured (\`LLM_PROVIDER=${llmProvider}\`)._`;
    }

    const assistantMsg = await this.prisma.aiMessage.create({
      data: {
        conversationId,
        role: 'ASSISTANT',
        content: answer,
        toolCallsJson: ['get_financial_summary', 'get_low_stock_alerts', 'get_expense_report'],
        citationsJson: citations as unknown as Prisma.InputJsonValue,
      },
    });

    await this.prisma.aiConversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });

    return { message: assistantMsg, citations, llmConfigured };
  }

  async submitFeedback(ctx: BusinessContext, userId: string, messageId: string, dto: MessageFeedbackDto) {
    const msg = await this.prisma.aiMessage.findFirst({
      where: {
        id: messageId,
        conversation: { businessId: ctx.businessId, userId },
      },
    });
    if (!msg) throw new NotFoundException('Message not found.');
    return this.prisma.aiMessage.update({
      where: { id: messageId },
      data: { feedback: dto.feedback, feedbackNote: dto.note?.trim() || null },
    });
  }

  // ==================== Rule + GL Business Insights ====================

  async listInsights(ctx: BusinessContext, branchId?: string) {
    const branchFilter = this.resolveBranchFilter(ctx, branchId);
    const existing = await this.prisma.businessInsight.findMany({
      where: {
        businessId: ctx.businessId,
        dismissedAt: null,
        ...(branchFilter && typeof branchFilter === 'string' ? { branchId: branchFilter } : {}),
      },
      orderBy: { generatedAt: 'desc' },
      take: 20,
    });
    if (existing.length > 0) return existing;

    // Auto-generate deterministic rule-based insights from live GL & inventory
    const [overview, lowStock] = await Promise.all([
      this.dashboardService.getOverview(ctx, { branchId }),
      this.inventoryService.getAlerts(ctx, branchId),
    ]);

    const toCreate: Prisma.BusinessInsightCreateManyInput[] = [];
    if (lowStock.length > 0) {
      toCreate.push({
        businessId: ctx.businessId,
        branchId: branchId ?? null,
        insightType: 'LOW_STOCK',
        severity: 'WARNING',
        title: `${lowStock.length} product(s) running low on stock`,
        summary: `Replenish ${lowStock.slice(0, 3).map((i) => i.product.name).join(', ')} to prevent stockouts.`,
        supportingRoute: '/inventory',
        metricValue: String(lowStock.length),
      });
    }
    if (toDecimal(overview.kpis.receivablesBalance).greaterThan(0)) {
      toCreate.push({
        businessId: ctx.businessId,
        branchId: branchId ?? null,
        insightType: 'OPEN_RECEIVABLES',
        severity: 'INFO',
        title: 'Outstanding customer receivables to collect',
        summary: `Open AR balance equals ${overview.kpis.receivablesBalance}. Follow up via the AR/AP Aging report to accelerate cash flow.`,
        supportingRoute: '/parties',
        metricValue: overview.kpis.receivablesBalance,
      });
    }
    if (toDecimal(overview.kpis.netProfit).greaterThan(0)) {
      toCreate.push({
        businessId: ctx.businessId,
        branchId: branchId ?? null,
        insightType: 'PROFITABILITY',
        severity: 'POSITIVE',
        title: 'Business is operating profitably',
        summary: `Current posted Net Profit is ${overview.kpis.netProfit}${overview.kpis.netMarginPercent ? ` (${overview.kpis.netMarginPercent}% net margin)` : ''}.`,
        supportingRoute: '/reports',
        metricValue: overview.kpis.netProfit,
      });
    }

    if (toCreate.length > 0) {
      await this.prisma.businessInsight.createMany({ data: toCreate });
    }
    return this.prisma.businessInsight.findMany({
      where: { businessId: ctx.businessId, dismissedAt: null },
      orderBy: { generatedAt: 'desc' },
      take: 20,
    });
  }

  async dismissInsight(ctx: BusinessContext, id: string) {
    const insight = await this.prisma.businessInsight.findFirst({
      where: { id, businessId: ctx.businessId },
    });
    if (!insight) throw new NotFoundException('Insight not found.');
    return this.prisma.businessInsight.update({
      where: { id },
      data: { dismissedAt: new Date() },
    });
  }

  // ==================== Phase 8: ML Forecasting & Anomalies ====================

  private async ensureModelVersion(
    modelName: string,
    taskType: 'SALES_FORECAST' | 'CASHFLOW_FORECAST' | 'ANOMALY_DETECTION',
    algorithm: string,
    version: string,
    metricsJson: Record<string, unknown>,
  ) {
    return this.prisma.aiModelVersion.upsert({
      where: { modelName_version: { modelName, version } },
      update: { metricsJson: metricsJson as Prisma.InputJsonValue },
      create: {
        modelName,
        taskType,
        version,
        algorithm,
        metricsJson: metricsJson as Prisma.InputJsonValue,
        isActive: true,
      },
    });
  }

  async getForecasts(ctx: BusinessContext, forecastType: ForecastType, branchId?: string) {
    const branchFilter = this.resolveBranchFilter(ctx, branchId);
    return this.prisma.forecast.findMany({
      where: {
        businessId: ctx.businessId,
        forecastType,
        ...(branchFilter && typeof branchFilter === 'string' ? { branchId: branchFilter } : {}),
      },
      include: { modelVersion: true },
      orderBy: { generatedAt: 'desc' },
      take: 5,
    });
  }

  async refreshForecast(ctx: BusinessContext, dto: RefreshForecastDto) {
    const branchFilter = this.resolveBranchFilter(ctx, dto.branchId);
    const horizonDays = dto.horizonDays ?? 30;

    // Pull historical daily series from posted GL
    const lines = await this.prisma.journalEntryLine.findMany({
      where: {
        ...(branchFilter ? { branchId: branchFilter } : {}),
        journalEntry: { businessId: ctx.businessId, status: { in: ['POSTED', 'REVERSED'] } },
        account:
          dto.forecastType === 'CASH_FLOW'
            ? { code: { in: ['1010', '1020', '1030'] } }
            : { type: 'REVENUE' },
      },
      select: {
        debitAmount: true,
        creditAmount: true,
        journalEntry: { select: { entryDate: true } },
      },
    });

    const dailyMap = new Map<string, Decimal>();
    for (const ln of lines) {
      const d = toIsoDateOnly(ln.journalEntry.entryDate);
      const val =
        dto.forecastType === 'CASH_FLOW'
          ? toDecimal(ln.debitAmount.toString()).minus(ln.creditAmount.toString())
          : toDecimal(ln.creditAmount.toString()).minus(ln.debitAmount.toString());
      dailyMap.set(d, (dailyMap.get(d) ?? new Decimal(0)).plus(val));
    }

    const history = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, value]) => ({ date, value: value.toFixed(4) }));

    const aiUrl = this.configService.get<string>('AI_SERVICE_URL', 'http://localhost:8000');
    const token = this.configService.get<string>('AI_INTERNAL_SERVICE_TOKEN', '');

    let mlPayload: {
      algorithm: string;
      version: string;
      points: unknown[];
      metrics: Record<string, unknown>;
      assumptions: string;
    };

    try {
      const resp = await fetch(`${aiUrl}/internal/ml/forecast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Internal-Service-Token': token },
        body: JSON.stringify({ history, horizonDays }),
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) throw new Error(`ML service returned ${resp.status}`);
      mlPayload = (await resp.json()) as typeof mlPayload;
    } catch (err) {
      this.logger.warn(`ML forecast service fallback: ${err instanceof Error ? err.message : 'offline'}`);
      mlPayload = {
        algorithm: 'ewma_local_fallback',
        version: '1.0.0',
        points: [],
        metrics: { samplePoints: history.length, serviceOffline: true },
        assumptions: 'Python ML service unavailable. Start ai-service to generate forecast horizons.',
      };
    }

    const taskType = dto.forecastType === 'CASH_FLOW' ? 'CASHFLOW_FORECAST' : 'SALES_FORECAST';
    const modelVer = await this.ensureModelVersion(
      `everwise_${dto.forecastType.toLowerCase()}`,
      taskType,
      mlPayload.algorithm,
      mlPayload.version,
      mlPayload.metrics,
    );

    return this.prisma.forecast.create({
      data: {
        businessId: ctx.businessId,
        branchId: dto.branchId ?? null,
        modelVersionId: modelVer.id,
        forecastType: dto.forecastType,
        horizonDays,
        pointsJson: mlPayload.points as Prisma.InputJsonValue,
        assumptionsText: mlPayload.assumptions,
      },
      include: { modelVersion: true },
    });
  }

  async listAnomalies(ctx: BusinessContext) {
    const rows = await this.prisma.anomalyAlert.findMany({
      where: { businessId: ctx.businessId },
      include: { modelVersion: true },
      orderBy: { detectedAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => ({
      ...r,
      anomalyScore: r.anomalyScore.toFixed(4),
      actualValue: r.actualValue.toFixed(4),
    }));
  }

  async getReplenishmentForecast(
    ctx: BusinessContext,
    branchId?: string,
    targetCoverDays = 30,
  ) {
    const branchFilter = this.resolveBranchFilter(ctx, branchId);

    const [products, balances, saleItems] = await Promise.all([
      this.prisma.product.findMany({
        where: { businessId: ctx.businessId, deletedAt: null, trackInventory: true, status: 'ACTIVE' },
        select: { id: true, name: true, sku: true, unit: true, minStockLevel: true, defaultPurchaseCost: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.inventoryBalance.findMany({
        where: {
          businessId: ctx.businessId,
          ...(branchFilter ? { branchId: branchFilter } : {}),
        },
        select: { productId: true, quantityOnHand: true },
      }),
      this.prisma.saleItem.findMany({
        where: {
          sale: {
            businessId: ctx.businessId,
            status: 'POSTED',
            ...(branchFilter ? { branchId: branchFilter } : {}),
          },
        },
        select: {
          productId: true,
          quantity: true,
          sale: { select: { saleDate: true } },
        },
      }),
    ]);

    const stockByProduct = new Map<string, Decimal>();
    for (const b of balances) {
      stockByProduct.set(
        b.productId,
        (stockByProduct.get(b.productId) ?? new Decimal(0)).plus(b.quantityOnHand.toString()),
      );
    }

    const soldByProduct = new Map<string, Decimal>();
    let minSaleMs: number | null = null;
    let maxSaleMs: number | null = null;
    for (const item of saleItems) {
      const ms = item.sale.saleDate.getTime();
      if (minSaleMs === null || ms < minSaleMs) minSaleMs = ms;
      if (maxSaleMs === null || ms > maxSaleMs) maxSaleMs = ms;
      soldByProduct.set(
        item.productId,
        (soldByProduct.get(item.productId) ?? new Decimal(0)).plus(item.quantity.toString()),
      );
    }

    const observedDays =
      minSaleMs !== null && maxSaleMs !== null
        ? Math.max(30, Math.round((maxSaleMs - minSaleMs) / 86_400_000) + 1)
        : 30;

    const items = products.map((p) => {
      const onHand = stockByProduct.get(p.id) ?? new Decimal(0);
      const totalSold = soldByProduct.get(p.id) ?? new Decimal(0);
      const dailyVelocity = totalSold.div(observedDays);
      const daysOfCover = dailyVelocity.gt(0) ? onHand.div(dailyVelocity) : null;
      const minStock = toDecimal(p.minStockLevel.toString());
      const targetQty = Decimal.max(minStock, dailyVelocity.times(targetCoverDays));
      const suggestedReorderQty = Decimal.max(new Decimal(0), targetQty.minus(onHand)).toDecimalPlaces(2, Decimal.ROUND_CEIL);
      const estimatedCost = suggestedReorderQty
        .times(p.defaultPurchaseCost.toString())
        .toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

      let urgency: 'REORDER_NOW' | 'WATCH' | 'HEALTHY' = 'HEALTHY';
      if (onHand.lte(minStock) || (daysOfCover !== null && daysOfCover.lt(14))) {
        urgency = 'REORDER_NOW';
      } else if (daysOfCover !== null && daysOfCover.lt(targetCoverDays)) {
        urgency = 'WATCH';
      }

      return {
        productId: p.id,
        sku: p.sku,
        name: p.name,
        unit: p.unit,
        quantityOnHand: onHand.toFixed(2),
        minStockLevel: minStock.toFixed(2),
        totalSold: totalSold.toFixed(2),
        dailyVelocity: dailyVelocity.toFixed(4),
        daysOfCover: daysOfCover ? daysOfCover.toFixed(1) : null,
        suggestedReorderQty: suggestedReorderQty.toFixed(2),
        estimatedReorderCost: estimatedCost.toFixed(4),
        urgency,
      };
    });

    const urgencyRank = { REORDER_NOW: 0, WATCH: 1, HEALTHY: 2 };
    items.sort((a, b) => urgencyRank[a.urgency] - urgencyRank[b.urgency] || a.name.localeCompare(b.name));

    return {
      observedDays,
      targetCoverDays,
      reorderNowCount: items.filter((i) => i.urgency === 'REORDER_NOW').length,
      watchCount: items.filter((i) => i.urgency === 'WATCH').length,
      items,
    };
  }

  async scanAnomalies(ctx: BusinessContext, zThreshold = 3.0, branchId?: string) {
    const branchFilter = this.resolveBranchFilter(ctx, branchId);
    const expenses = await this.prisma.financialTransaction.findMany({
      where: {
        businessId: ctx.businessId,
        txType: 'EXPENSE',
        approvalStatus: 'POSTED',
        ...(branchFilter ? { branchId: branchFilter } : {}),
      },
      select: {
        id: true,
        branchId: true,
        amount: true,
      },
      orderBy: { txDate: 'desc' },
      take: 250,
    });

    let records = expenses.map((e) => ({
      id: e.id,
      entityType: 'financial_transaction',
      amount: e.amount.toString(),
    }));
    const branchById = new Map(expenses.map((e) => [e.id, e.branchId]));

    // Fallback to posted EXPENSE journal entry lines when businesses post expenses via GL directly
    if (records.length < 4) {
      const jeLines = await this.prisma.journalEntryLine.findMany({
        where: {
          debitAmount: { gt: 0 },
          ...(branchFilter ? { branchId: branchFilter } : {}),
          account: { type: 'EXPENSE' },
          journalEntry: { businessId: ctx.businessId, status: 'POSTED' },
        },
        select: { id: true, branchId: true, debitAmount: true },
        orderBy: { journalEntry: { entryDate: 'desc' } },
        take: 250,
      });
      if (jeLines.length >= 4) {
        records = jeLines.map((l) => ({
          id: l.id,
          entityType: 'journal_entry_line',
          amount: l.debitAmount.toString(),
        }));
        for (const l of jeLines) branchById.set(l.id, l.branchId);
      }
    }

    const aiUrl = this.configService.get<string>('AI_SERVICE_URL', 'http://localhost:8000');
    const token = this.configService.get<string>('AI_INTERNAL_SERVICE_TOKEN', '');

    let payload: {
      algorithm: string;
      version: string;
      anomalies: Array<{
        entityId: string;
        entityType: string;
        actualValue: string;
        anomalyScore: string;
        expectedRange: Record<string, string>;
        explanation: string;
      }>;
      metrics: Record<string, unknown>;
    };
    let serviceOffline = false;

    try {
      const resp = await fetch(`${aiUrl}/internal/ml/anomalies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Internal-Service-Token': token },
        body: JSON.stringify({ records, zThreshold }),
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) throw new Error(`ML anomaly service returned ${resp.status}`);
      payload = (await resp.json()) as typeof payload;
    } catch (err) {
      serviceOffline = true;
      this.logger.warn(
        `ML anomaly scan fallback: ${err instanceof Error ? err.message : 'offline'}`,
      );
      return {
        evaluated: records.length,
        flagged: 0,
        created: 0,
        serviceOffline,
        message: 'Python AI service is currently unavailable. Start ai-service to run anomaly scans.',
      };
    }

    const modelVer = await this.ensureModelVersion(
      'everwise_expense_anomalies',
      'ANOMALY_DETECTION',
      payload.algorithm,
      payload.version,
      payload.metrics,
    );

    const existingAlerts = await this.prisma.anomalyAlert.findMany({
      where: {
        businessId: ctx.businessId,
        entityType: { in: ['financial_transaction', 'journal_entry_line'] },
        entityId: { in: payload.anomalies.map((a) => a.entityId) },
      },
      select: { entityId: true },
    });
    const existingSet = new Set(existingAlerts.map((e) => e.entityId));

    const toCreate = payload.anomalies
      .filter((a) => !existingSet.has(a.entityId))
      .map((a) => ({
        businessId: ctx.businessId,
        branchId: branchById.get(a.entityId) ?? null,
        modelVersionId: modelVer.id,
        entityType: a.entityType,
        entityId: a.entityId,
        anomalyScore: new Prisma.Decimal(a.anomalyScore),
        expectedRangeJson: a.expectedRange as Prisma.InputJsonValue,
        actualValue: new Prisma.Decimal(a.actualValue),
        explanation: a.explanation,
        status: 'OPEN' as AnomalyStatus,
      }));

    if (toCreate.length > 0) {
      await this.prisma.anomalyAlert.createMany({ data: toCreate });
    }

    return {
      evaluated: records.length,
      flagged: payload.anomalies.length,
      created: toCreate.length,
      serviceOffline,
      modelVersion: { algorithm: modelVer.algorithm, version: modelVer.version },
    };
  }

  async updateAnomalyStatus(ctx: BusinessContext, id: string, status: AnomalyStatus) {
    const existing = await this.prisma.anomalyAlert.findFirst({
      where: { id, businessId: ctx.businessId },
    });
    if (!existing) throw new NotFoundException('Anomaly alert not found.');
    return this.prisma.anomalyAlert.update({
      where: { id },
      data: { status },
    });
  }
}

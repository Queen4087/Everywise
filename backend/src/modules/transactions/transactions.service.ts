import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { BusinessContext } from '../../common/decorators/auth.decorators';
import {
  formatMoneyDb,
  parseDateOnlyUtc,
  toDecimal,
  toIsoDateOnly,
} from '../../common/utils/decimal.utils';
import { AccountingEngineService, PrismaTx } from '../accounting/accounting-engine.service';
import {
  CreateTransactionCategoryDto,
  CreateTransactionDto,
  ListCategoriesQueryDto,
  ListTransactionsQueryDto,
  RejectTransactionDto,
  ReverseTransactionDto,
  UpdateTransactionDto,
} from './dto/transactions.dto';
import { buildJournalLinesForTransaction } from './transaction-posting.utils';

const TRANSACTION_INCLUDE = {
  branch: { select: { id: true, code: true, name: true } },
  category: { select: { id: true, name: true, kind: true, defaultAccountId: true } },
  paymentMethod: { select: { id: true, name: true, methodType: true } },
  financialAccount: {
    select: { id: true, name: true, accountType: true, providerName: true, glAccountId: true },
  },
  targetFinancialAccount: {
    select: { id: true, name: true, accountType: true, providerName: true, glAccountId: true },
  },
  journalEntry: { select: { id: true, entryNumber: true, status: true, entryDate: true } },
  createdByUser: { select: { id: true, fullName: true } },
  approvedByUser: { select: { id: true, fullName: true } },
  postedByUser: { select: { id: true, fullName: true } },
} satisfies Prisma.FinancialTransactionInclude;

type LoadedTransaction = Prisma.FinancialTransactionGetPayload<{
  include: typeof TRANSACTION_INCLUDE;
}>;

@Injectable()
export class TransactionsService {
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

  private serialize(txRow: LoadedTransaction) {
    return {
      ...txRow,
      txDate: toIsoDateOnly(txRow.txDate),
      amount: formatMoneyDb(txRow.amount.toString()),
      taxAmount: formatMoneyDb(txRow.taxAmount.toString()),
      interestAmount: formatMoneyDb(txRow.interestAmount.toString()),
      journalEntry: txRow.journalEntry
        ? {
            ...txRow.journalEntry,
            entryDate: toIsoDateOnly(txRow.journalEntry.entryDate),
          }
        : null,
    };
  }

  private async generateReferenceNo(tx: PrismaTx, businessId: string, txDate: Date): Promise<string> {
    const ym = toIsoDateOnly(txDate).slice(0, 7).replace('-', '');
    const prefix = `TX-${ym}-`;
    const lockKey = `${businessId}:tx:${ym}`;

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

    const last = await tx.financialTransaction.findFirst({
      where: { businessId, referenceNo: { startsWith: prefix } },
      orderBy: { referenceNo: 'desc' },
      select: { referenceNo: true },
    });

    let nextSeq = 1;
    if (last?.referenceNo) {
      const parsed = Number.parseInt(last.referenceNo.slice(prefix.length), 10);
      if (Number.isFinite(parsed) && parsed >= 1) nextSeq = parsed + 1;
    }

    return `${prefix}${String(nextSeq).padStart(5, '0')}`;
  }

  private async postTransactionRecordInTx(
    tx: PrismaTx,
    businessId: string,
    txRow: LoadedTransaction,
    actorUserId: string,
  ): Promise<LoadedTransaction> {
    const systemAccounts = await tx.account.findMany({
      where: { businessId, isSystem: true },
      select: { id: true, code: true },
    });
    const systemAccountIdsByCode = Object.fromEntries(systemAccounts.map((a) => [a.code, a.id]));

    const lines = buildJournalLinesForTransaction({
      txType: txRow.txType,
      branchId: txRow.branchId,
      amount: txRow.amount.toString(),
      taxAmount: txRow.taxAmount.toString(),
      interestAmount: txRow.interestAmount.toString(),
      description: `${txRow.referenceNo}: ${txRow.description}`,
      sourceGlAccountId: txRow.financialAccount.glAccountId,
      targetGlAccountId: txRow.targetFinancialAccount?.glAccountId ?? null,
      categoryGlAccountId: txRow.category?.defaultAccountId ?? null,
      systemAccountIdsByCode,
    });

    const journal = await this.engine.createJournalEntryInTx(tx, {
      businessId,
      branchId: txRow.branchId,
      entryDate: toIsoDateOnly(txRow.txDate),
      description: `${txRow.referenceNo} — ${txRow.description}`,
      sourceType: 'TRANSACTION',
      sourceId: txRow.id,
      postImmediately: true,
      createdByUserId: actorUserId,
      lines,
    });

    return tx.financialTransaction.update({
      where: { id: txRow.id },
      data: {
        journalEntryId: journal.id,
        approvalStatus: 'POSTED',
        postedByUserId: actorUserId,
        postedAt: new Date(),
      },
      include: TRANSACTION_INCLUDE,
    });
  }

  // ---- Categories ----

  async listCategories(businessId: string, query: ListCategoriesQueryDto) {
    return this.prisma.transactionCategory.findMany({
      where: {
        businessId,
        isActive: true,
        ...(query.kind ? { kind: query.kind } : {}),
      },
      include: {
        defaultAccount: { select: { id: true, code: true, name: true, type: true } },
      },
      orderBy: [{ kind: 'asc' }, { name: 'asc' }],
    });
  }

  async createCategory(businessId: string, actorUserId: string, dto: CreateTransactionCategoryDto) {
    const account = await this.prisma.account.findFirst({
      where: { id: dto.defaultAccountId, businessId, isActive: true },
    });
    if (!account) {
      throw new BadRequestException('Default GL account not found or inactive in this business.');
    }

    const existing = await this.prisma.transactionCategory.findUnique({
      where: {
        businessId_kind_name: { businessId, kind: dto.kind, name: dto.name.trim() },
      },
    });
    if (existing) {
      throw new ConflictException({
        errorCode: 'CATEGORY_EXISTS',
        message: `Category "${dto.name.trim()}" already exists for kind ${dto.kind}.`,
      });
    }

    const created = await this.prisma.transactionCategory.create({
      data: {
        businessId,
        name: dto.name.trim(),
        kind: dto.kind,
        defaultAccountId: dto.defaultAccountId,
        isSystem: false,
      },
      include: {
        defaultAccount: { select: { id: true, code: true, name: true, type: true } },
      },
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'TX_CATEGORY_CREATED',
      entityType: 'transaction_category',
      entityId: created.id,
      afterJson: { name: created.name, kind: created.kind },
    });

    return created;
  }

  // ---- Transactions ----

  async listTransactions(ctx: BusinessContext, query: ListTransactionsQueryDto) {
    const page = Math.max(query.page ?? 1, 1);
    const take = Math.min(Math.max(query.limit ?? 25, 1), 100);
    const skip = (page - 1) * take;
    const branchFilter = this.resolveBranchFilter(ctx, query.branchId);

    const where: Prisma.FinancialTransactionWhereInput = {
      businessId: ctx.businessId,
      ...(branchFilter ? { branchId: branchFilter } : {}),
      ...(query.txType ? { txType: query.txType } : {}),
      ...(query.status ? { approvalStatus: query.status } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.financialAccountId
        ? {
            OR: [
              { financialAccountId: query.financialAccountId },
              { targetFinancialAccountId: query.financialAccountId },
            ],
          }
        : {}),
      ...(query.startDate || query.endDate
        ? {
            txDate: {
              ...(query.startDate ? { gte: parseDateOnlyUtc(query.startDate) } : {}),
              ...(query.endDate ? { lte: parseDateOnlyUtc(query.endDate) } : {}),
            },
          }
        : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { referenceNo: { contains: query.search.trim(), mode: 'insensitive' } },
              { description: { contains: query.search.trim(), mode: 'insensitive' } },
              { counterpartyName: { contains: query.search.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, totalItems] = await Promise.all([
      this.prisma.financialTransaction.findMany({
        where,
        include: TRANSACTION_INCLUDE,
        orderBy: [{ txDate: 'desc' }, { createdAt: 'desc' }],
        skip,
        take,
      }),
      this.prisma.financialTransaction.count({ where }),
    ]);

    return {
      data: items.map((item) => this.serialize(item)),
      meta: {
        page,
        limit: take,
        totalItems,
        totalPages: Math.ceil(totalItems / take) || 1,
      },
    };
  }

  async getById(ctx: BusinessContext, id: string) {
    const row = await this.prisma.financialTransaction.findFirst({
      where: { id, businessId: ctx.businessId },
      include: TRANSACTION_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Transaction not found.');
    }
    this.resolveBranchFilter(ctx, row.branchId);
    return this.serialize(row);
  }

  async createTransaction(ctx: BusinessContext, actorUserId: string, dto: CreateTransactionDto) {
    if (dto.postImmediately && !ctx.permissions.has('transactions:post')) {
      throw new ForbiddenException({
        errorCode: 'INSUFFICIENT_PERMISSIONS',
        message: 'Missing required permission(s): transactions:post',
      });
    }
    this.resolveBranchFilter(ctx, dto.branchId);

    const amount = toDecimal(dto.amount);
    const taxAmount = toDecimal(dto.taxAmount ?? '0');
    const interestAmount = toDecimal(dto.interestAmount ?? '0');

    if (amount.lessThanOrEqualTo(0)) {
      throw new UnprocessableEntityException('Transaction amount must be greater than zero.');
    }
    if (taxAmount.greaterThanOrEqualTo(amount)) {
      throw new UnprocessableEntityException('taxAmount must be strictly less than amount.');
    }
    if (interestAmount.greaterThanOrEqualTo(amount)) {
      throw new UnprocessableEntityException('interestAmount must be strictly less than amount.');
    }
    if (dto.txType === 'TRANSFER') {
      if (!dto.targetFinancialAccountId) {
        throw new UnprocessableEntityException('targetFinancialAccountId is required for TRANSFER.');
      }
      if (dto.targetFinancialAccountId === dto.financialAccountId) {
        throw new UnprocessableEntityException('Cannot transfer to the same financial account.');
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const [branch, business, srcAcct] = await Promise.all([
        tx.branch.findFirst({ where: { id: dto.branchId, businessId: ctx.businessId, deletedAt: null } }),
        tx.business.findUnique({ where: { id: ctx.businessId }, select: { baseCurrency: true } }),
        tx.financialAccount.findFirst({
          where: { id: dto.financialAccountId, businessId: ctx.businessId, isActive: true },
        }),
      ]);

      if (!branch) throw new BadRequestException('Branch not found in this business.');
      if (!srcAcct) throw new BadRequestException('Financial account not found or inactive.');

      if (dto.targetFinancialAccountId) {
        const target = await tx.financialAccount.findFirst({
          where: { id: dto.targetFinancialAccountId, businessId: ctx.businessId, isActive: true },
        });
        if (!target) throw new BadRequestException('Target financial account not found or inactive.');
      }

      if (dto.categoryId) {
        const cat = await tx.transactionCategory.findFirst({
          where: { id: dto.categoryId, businessId: ctx.businessId, isActive: true },
        });
        if (!cat) throw new BadRequestException('Transaction category not found or inactive.');
      }

      if (dto.paymentMethodId) {
        const pm = await tx.paymentMethod.findFirst({
          where: { id: dto.paymentMethodId, businessId: ctx.businessId, isActive: true },
        });
        if (!pm) throw new BadRequestException('Payment method not found or inactive.');
      }

      const txDate = parseDateOnlyUtc(dto.txDate);
      const referenceNo = await this.generateReferenceNo(tx, ctx.businessId, txDate);

      let created = await tx.financialTransaction.create({
        data: {
          businessId: ctx.businessId,
          branchId: dto.branchId,
          referenceNo,
          txType: dto.txType,
          txDate,
          amount: new Prisma.Decimal(formatMoneyDb(amount)),
          taxAmount: new Prisma.Decimal(formatMoneyDb(taxAmount)),
          interestAmount: new Prisma.Decimal(formatMoneyDb(interestAmount)),
          currency: business?.baseCurrency ?? 'ETB',
          description: dto.description.trim(),
          counterpartyName: dto.counterpartyName?.trim() || null,
          categoryId: dto.categoryId ?? null,
          paymentMethodId: dto.paymentMethodId ?? null,
          financialAccountId: dto.financialAccountId,
          targetFinancialAccountId: dto.targetFinancialAccountId ?? null,
          approvalStatus: 'DRAFT',
          createdByUserId: actorUserId,
        },
        include: TRANSACTION_INCLUDE,
      });

      if (dto.postImmediately) {
        created = await this.postTransactionRecordInTx(tx, ctx.businessId, created, actorUserId);
      }

      return created;
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: result.approvalStatus === 'POSTED' ? 'TRANSACTION_POSTED' : 'TRANSACTION_CREATED',
      entityType: 'financial_transaction',
      entityId: result.id,
      afterJson: {
        referenceNo: result.referenceNo,
        txType: result.txType,
        amount: formatMoneyDb(result.amount.toString()),
        status: result.approvalStatus,
      },
    });

    return this.serialize(result);
  }

  async updateDraft(ctx: BusinessContext, id: string, actorUserId: string, dto: UpdateTransactionDto) {
    const existing = await this.prisma.financialTransaction.findFirst({
      where: { id, businessId: ctx.businessId },
    });
    if (!existing) throw new NotFoundException('Transaction not found.');
    this.resolveBranchFilter(ctx, existing.branchId);

    if (existing.approvalStatus !== 'DRAFT') {
      throw new UnprocessableEntityException({
        errorCode: 'TRANSACTION_NOT_DRAFT',
        message: `Only DRAFT transactions can be edited (current status: ${existing.approvalStatus}).`,
      });
    }

    const updated = await this.prisma.financialTransaction.update({
      where: { id },
      data: {
        txDate: dto.txDate ? parseDateOnlyUtc(dto.txDate) : undefined,
        amount: dto.amount ? new Prisma.Decimal(formatMoneyDb(dto.amount)) : undefined,
        taxAmount: dto.taxAmount ? new Prisma.Decimal(formatMoneyDb(dto.taxAmount)) : undefined,
        interestAmount: dto.interestAmount
          ? new Prisma.Decimal(formatMoneyDb(dto.interestAmount))
          : undefined,
        description: dto.description?.trim(),
        counterpartyName:
          dto.counterpartyName !== undefined ? dto.counterpartyName?.trim() || null : undefined,
        categoryId: dto.categoryId !== undefined ? dto.categoryId : undefined,
        paymentMethodId: dto.paymentMethodId !== undefined ? dto.paymentMethodId : undefined,
        financialAccountId: dto.financialAccountId,
        targetFinancialAccountId:
          dto.targetFinancialAccountId !== undefined ? dto.targetFinancialAccountId : undefined,
      },
      include: TRANSACTION_INCLUDE,
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'TRANSACTION_UPDATED',
      entityType: 'financial_transaction',
      entityId: id,
    });

    return this.serialize(updated);
  }

  async submit(ctx: BusinessContext, id: string, actorUserId: string) {
    const existing = await this.prisma.financialTransaction.findFirst({
      where: { id, businessId: ctx.businessId },
    });
    if (!existing) throw new NotFoundException('Transaction not found.');
    this.resolveBranchFilter(ctx, existing.branchId);

    if (existing.approvalStatus !== 'DRAFT') {
      throw new UnprocessableEntityException('Only DRAFT transactions can be submitted for review.');
    }

    const updated = await this.prisma.financialTransaction.update({
      where: { id },
      data: { approvalStatus: 'PENDING_REVIEW' },
      include: TRANSACTION_INCLUDE,
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'TRANSACTION_SUBMITTED',
      entityType: 'financial_transaction',
      entityId: id,
    });

    return this.serialize(updated);
  }

  async approve(ctx: BusinessContext, id: string, actorUserId: string) {
    const existing = await this.prisma.financialTransaction.findFirst({
      where: { id, businessId: ctx.businessId },
    });
    if (!existing) throw new NotFoundException('Transaction not found.');
    this.resolveBranchFilter(ctx, existing.branchId);

    if (existing.approvalStatus !== 'PENDING_REVIEW' && existing.approvalStatus !== 'DRAFT') {
      throw new UnprocessableEntityException(
        `Transaction in status ${existing.approvalStatus} cannot be approved.`,
      );
    }

    const updated = await this.prisma.financialTransaction.update({
      where: { id },
      data: { approvalStatus: 'APPROVED', approvedByUserId: actorUserId },
      include: TRANSACTION_INCLUDE,
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'TRANSACTION_APPROVED',
      entityType: 'financial_transaction',
      entityId: id,
    });

    return this.serialize(updated);
  }

  async reject(ctx: BusinessContext, id: string, actorUserId: string, dto: RejectTransactionDto) {
    const existing = await this.prisma.financialTransaction.findFirst({
      where: { id, businessId: ctx.businessId },
    });
    if (!existing) throw new NotFoundException('Transaction not found.');
    this.resolveBranchFilter(ctx, existing.branchId);

    if (existing.approvalStatus !== 'PENDING_REVIEW') {
      throw new UnprocessableEntityException('Only PENDING_REVIEW transactions can be rejected.');
    }

    const updated = await this.prisma.financialTransaction.update({
      where: { id },
      data: { approvalStatus: 'REJECTED', rejectionReason: dto.reason.trim() },
      include: TRANSACTION_INCLUDE,
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'TRANSACTION_REJECTED',
      entityType: 'financial_transaction',
      entityId: id,
      afterJson: { reason: dto.reason.trim() },
    });

    return this.serialize(updated);
  }

  async post(ctx: BusinessContext, id: string, actorUserId: string) {
    const posted = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.financialTransaction.findFirst({
        where: { id, businessId: ctx.businessId },
        include: TRANSACTION_INCLUDE,
      });
      if (!existing) throw new NotFoundException('Transaction not found.');
      this.resolveBranchFilter(ctx, existing.branchId);

      if (existing.approvalStatus === 'POSTED' || existing.approvalStatus === 'REVERSED') {
        throw new UnprocessableEntityException(
          `Transaction ${existing.referenceNo} is already ${existing.approvalStatus}.`,
        );
      }
      if (existing.approvalStatus === 'REJECTED') {
        throw new UnprocessableEntityException('Rejected transactions cannot be posted.');
      }

      return this.postTransactionRecordInTx(tx, ctx.businessId, existing, actorUserId);
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'TRANSACTION_POSTED',
      entityType: 'financial_transaction',
      entityId: id,
      afterJson: {
        referenceNo: posted.referenceNo,
        journalEntryId: posted.journalEntryId,
      },
    });

    return this.serialize(posted);
  }

  async reverse(ctx: BusinessContext, id: string, actorUserId: string, dto: ReverseTransactionDto) {
    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.financialTransaction.findFirst({
        where: { id, businessId: ctx.businessId },
        include: TRANSACTION_INCLUDE,
      });
      if (!existing) throw new NotFoundException('Transaction not found.');
      this.resolveBranchFilter(ctx, existing.branchId);

      if (existing.approvalStatus !== 'POSTED' || !existing.journalEntryId) {
        throw new UnprocessableEntityException('Only POSTED transactions can be reversed.');
      }

      const { reversal } = await this.engine.reverseJournalEntryInTx(tx, {
        businessId: ctx.businessId,
        entryId: existing.journalEntryId,
        actorUserId,
        reason: dto.reason,
        reversalDate: dto.reversalDate,
      });

      const updated = await tx.financialTransaction.update({
        where: { id },
        data: { approvalStatus: 'REVERSED', rejectionReason: dto.reason.trim() },
        include: TRANSACTION_INCLUDE,
      });

      return { transaction: updated, reversalEntryNumber: reversal.entryNumber };
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'TRANSACTION_REVERSED',
      entityType: 'financial_transaction',
      entityId: id,
      afterJson: {
        reversalEntryNumber: result.reversalEntryNumber,
        reason: dto.reason.trim(),
      },
    });

    return {
      transaction: this.serialize(result.transaction),
      reversalEntryNumber: result.reversalEntryNumber,
    };
  }
}

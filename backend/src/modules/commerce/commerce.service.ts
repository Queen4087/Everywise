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
import { AccountingEngineService, RawJournalLineInput } from '../accounting/accounting-engine.service';
import { classifyAgingBucket } from '../inventory/fifo.utils';
import { InventoryService } from '../inventory/inventory.service';
import {
  AgingQueryDto,
  CreatePartyDto,
  CreatePurchaseDto,
  CreateSaleDto,
  RecordPartyPaymentDto,
} from './dto/commerce.dto';

function addDaysUtc(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

@Injectable()
export class CommerceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountingEngine: AccountingEngineService,
    private readonly inventoryService: InventoryService,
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

  private async getSystemAccountMap(tx: Prisma.TransactionClient, businessId: string) {
    const accounts = await tx.account.findMany({
      where: { businessId, isSystem: true },
      select: { id: true, code: true },
    });
    return Object.fromEntries(accounts.map((a) => [a.code, a.id]));
  }

  // ==================== Customers & Suppliers ====================

  async listCustomers(businessId: string) {
    const customers = await this.prisma.customer.findMany({
      where: { businessId, deletedAt: null },
      include: {
        invoices: {
          where: { status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] } },
          select: { balanceDue: true },
        },
      },
      orderBy: { name: 'asc' },
    });
    return customers.map((c) => ({
      ...c,
      creditLimit: formatMoneyDb(c.creditLimit.toString()),
      outstandingBalance: formatMoneyDb(
        c.invoices.reduce((acc, inv) => acc.plus(toDecimal(inv.balanceDue.toString())), new Decimal(0)).toString(),
      ),
      openInvoiceCount: c.invoices.length,
    }));
  }

  async createCustomer(businessId: string, dto: CreatePartyDto) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.customer.findUnique({
      where: { businessId_code: { businessId, code } },
    });
    if (existing) throw new ConflictException(`Customer code "${code}" already exists.`);

    const created = await this.prisma.customer.create({
      data: {
        businessId,
        code,
        name: dto.name.trim(),
        phone: dto.phone?.trim() || null,
        email: dto.email?.trim() || null,
        tinNumber: dto.tinNumber?.trim() || null,
        address: dto.address?.trim() || null,
        paymentTermsDays: dto.paymentTermsDays ?? 30,
        creditLimit: new Prisma.Decimal(dto.creditLimit ?? '0'),
      },
    });
    return { ...created, creditLimit: formatMoneyDb(created.creditLimit.toString()) };
  }

  async getCustomerStatement(businessId: string, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, businessId, deletedAt: null },
    });
    if (!customer) throw new NotFoundException('Customer not found.');
    const [invoices, payments] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { businessId, customerId, invoiceType: 'RECEIVABLE' },
        orderBy: { issueDate: 'desc' },
      }),
      this.prisma.customerPayment.findMany({
        where: { businessId, customerId },
        orderBy: { paymentDate: 'desc' },
      }),
    ]);
    return {
      customer: { ...customer, creditLimit: formatMoneyDb(customer.creditLimit.toString()) },
      invoices: invoices.map((i) => ({
        ...i,
        issueDate: toIsoDateOnly(i.issueDate),
        dueDate: toIsoDateOnly(i.dueDate),
        totalAmount: formatMoneyDb(i.totalAmount.toString()),
        paidAmount: formatMoneyDb(i.paidAmount.toString()),
        balanceDue: formatMoneyDb(i.balanceDue.toString()),
      })),
      payments: payments.map((p) => ({
        ...p,
        paymentDate: toIsoDateOnly(p.paymentDate),
        amount: formatMoneyDb(p.amount.toString()),
      })),
    };
  }

  async listSuppliers(businessId: string) {
    const suppliers = await this.prisma.supplier.findMany({
      where: { businessId, deletedAt: null },
      include: {
        invoices: {
          where: { status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] } },
          select: { balanceDue: true },
        },
      },
      orderBy: { name: 'asc' },
    });
    return suppliers.map((s) => ({
      ...s,
      outstandingBalance: formatMoneyDb(
        s.invoices.reduce((acc, inv) => acc.plus(toDecimal(inv.balanceDue.toString())), new Decimal(0)).toString(),
      ),
      openInvoiceCount: s.invoices.length,
    }));
  }

  async createSupplier(businessId: string, dto: CreatePartyDto) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.supplier.findUnique({
      where: { businessId_code: { businessId, code } },
    });
    if (existing) throw new ConflictException(`Supplier code "${code}" already exists.`);

    return this.prisma.supplier.create({
      data: {
        businessId,
        code,
        name: dto.name.trim(),
        phone: dto.phone?.trim() || null,
        email: dto.email?.trim() || null,
        tinNumber: dto.tinNumber?.trim() || null,
        address: dto.address?.trim() || null,
        paymentTermsDays: dto.paymentTermsDays ?? 30,
      },
    });
  }

  async getSupplierStatement(businessId: string, supplierId: string) {
    const supplier = await this.prisma.supplier.findFirst({
      where: { id: supplierId, businessId, deletedAt: null },
    });
    if (!supplier) throw new NotFoundException('Supplier not found.');
    const [invoices, payments] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { businessId, supplierId, invoiceType: 'PAYABLE' },
        orderBy: { issueDate: 'desc' },
      }),
      this.prisma.supplierPayment.findMany({
        where: { businessId, supplierId },
        orderBy: { paymentDate: 'desc' },
      }),
    ]);
    return {
      supplier,
      invoices: invoices.map((i) => ({
        ...i,
        issueDate: toIsoDateOnly(i.issueDate),
        dueDate: toIsoDateOnly(i.dueDate),
        totalAmount: formatMoneyDb(i.totalAmount.toString()),
        paidAmount: formatMoneyDb(i.paidAmount.toString()),
        balanceDue: formatMoneyDb(i.balanceDue.toString()),
      })),
      payments: payments.map((p) => ({
        ...p,
        paymentDate: toIsoDateOnly(p.paymentDate),
        amount: formatMoneyDb(p.amount.toString()),
      })),
    };
  }

  // ==================== Sales (Cash / Credit / Mixed + FIFO COGS) ====================

  async listSales(ctx: BusinessContext, branchId?: string) {
    const branchFilter = this.resolveBranchFilter(ctx, branchId);
    const sales = await this.prisma.sale.findMany({
      where: { businessId: ctx.businessId, ...(branchFilter ? { branchId: branchFilter } : {}) },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        customer: { select: { id: true, name: true } },
        journalEntry: { select: { id: true, entryNumber: true } },
        items: { include: { product: { select: { sku: true, name: true, unit: true } } } },
      },
      orderBy: [{ saleDate: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    return sales.map((s) => ({
      ...s,
      saleDate: toIsoDateOnly(s.saleDate),
      dueDate: s.dueDate ? toIsoDateOnly(s.dueDate) : null,
      subtotal: formatMoneyDb(s.subtotal.toString()),
      discountAmount: formatMoneyDb(s.discountAmount.toString()),
      taxAmount: formatMoneyDb(s.taxAmount.toString()),
      totalAmount: formatMoneyDb(s.totalAmount.toString()),
      paidAmount: formatMoneyDb(s.paidAmount.toString()),
      totalCogs: formatMoneyDb(s.totalCogs.toString()),
      items: s.items.map((item) => ({
        ...item,
        quantity: item.quantity.toFixed(6),
        unitPrice: formatMoneyDb(item.unitPrice.toString()),
        taxAmount: formatMoneyDb(item.taxAmount.toString()),
        lineTotal: formatMoneyDb(item.lineTotal.toString()),
        cogsAmount: formatMoneyDb(item.cogsAmount.toString()),
      })),
    }));
  }

  async createSale(ctx: BusinessContext, actorUserId: string, dto: CreateSaleDto) {
    this.resolveBranchFilter(ctx, dto.branchId);
    const saleDate = parseDateOnlyUtc(dto.saleDate);

    const created = await this.prisma.$transaction(async (tx) => {
      const sysMap = await this.getSystemAccountMap(tx, ctx.businessId);
      const branch = await tx.branch.findFirst({
        where: { id: dto.branchId, businessId: ctx.businessId, deletedAt: null },
      });
      if (!branch) throw new BadRequestException('Branch not found.');

      let subtotal = new Decimal(0);
      let taxTotal = new Decimal(0);
      const preparedItems: Array<{
        product: { id: string; name: string; trackInventory: boolean; sellingPrice: Prisma.Decimal };
        quantity: Decimal;
        unitPrice: Decimal;
        taxRate: Decimal;
        taxAmount: Decimal;
        lineTotal: Decimal;
      }> = [];

      for (const line of dto.items) {
        const product = await tx.product.findFirst({
          where: { id: line.productId, businessId: ctx.businessId, deletedAt: null },
        });
        if (!product) throw new NotFoundException(`Product ${line.productId} not found.`);
        const qty = toDecimal(line.quantity).toDecimalPlaces(6);
        if (qty.lessThanOrEqualTo(0)) {
          throw new UnprocessableEntityException('Sale item quantity must be greater than zero.');
        }
        const unitPrice = toDecimal(line.unitPrice ?? product.sellingPrice.toString()).toDecimalPlaces(4);
        const lineNet = qty.times(unitPrice).toDecimalPlaces(4);
        const taxRate = toDecimal(line.taxRatePercent ?? '0').toDecimalPlaces(4);
        const lineTax = lineNet.times(taxRate).div(100).toDecimalPlaces(4);

        subtotal = subtotal.plus(lineNet);
        taxTotal = taxTotal.plus(lineTax);
        preparedItems.push({
          product,
          quantity: qty,
          unitPrice,
          taxRate,
          taxAmount: lineTax,
          lineTotal: lineNet.plus(lineTax),
        });
      }

      const discount = toDecimal(dto.discountAmount ?? '0').toDecimalPlaces(4);
      if (discount.greaterThan(subtotal)) {
        throw new UnprocessableEntityException('Discount cannot exceed sale subtotal.');
      }
      const netRevenue = subtotal.minus(discount).toDecimalPlaces(4);
      const totalAmount = netRevenue.plus(taxTotal).toDecimalPlaces(4);

      let paidAmount: Decimal;
      if (dto.paymentType === 'CASH') {
        paidAmount = totalAmount;
      } else if (dto.paymentType === 'CREDIT') {
        paidAmount = new Decimal(0);
      } else {
        paidAmount = toDecimal(dto.paidAmount ?? '0').toDecimalPlaces(4);
        if (paidAmount.lessThanOrEqualTo(0) || paidAmount.greaterThanOrEqualTo(totalAmount)) {
          throw new UnprocessableEntityException('For MIXED sales, paidAmount must be between 0 and totalAmount.');
        }
      }
      const dueAmount = totalAmount.minus(paidAmount).toDecimalPlaces(4);

      if (dueAmount.greaterThan(0) && !dto.customerId) {
        throw new UnprocessableEntityException('A customer is required for CREDIT or MIXED sales.');
      }

      let finAcctGlId: string | null = null;
      if (paidAmount.greaterThan(0)) {
        if (!dto.financialAccountId) {
          throw new UnprocessableEntityException('financialAccountId is required when paidAmount > 0.');
        }
        const fa = await tx.financialAccount.findFirst({
          where: { id: dto.financialAccountId, businessId: ctx.businessId, isActive: true },
        });
        if (!fa) throw new BadRequestException('Financial account not found.');
        finAcctGlId = fa.glAccountId;
      }

      let customerTermsDays = 30;
      if (dto.customerId) {
        const cust = await tx.customer.findFirst({
          where: { id: dto.customerId, businessId: ctx.businessId, deletedAt: null },
        });
        if (!cust) throw new NotFoundException('Customer not found.');
        customerTermsDays = cust.paymentTermsDays;
      }

      const saleCount = await tx.sale.count({ where: { businessId: ctx.businessId } });
      const saleNumber = `SAL-${dto.saleDate.slice(0, 7).replace('-', '')}-${String(saleCount + 1).padStart(5, '0')}`;
      const dueDate = dueAmount.greaterThan(0)
        ? dto.dueDate
          ? parseDateOnlyUtc(dto.dueDate)
          : addDaysUtc(saleDate, customerTermsDays)
        : null;

      const sale = await tx.sale.create({
        data: {
          businessId: ctx.businessId,
          branchId: dto.branchId,
          saleNumber,
          saleDate,
          customerId: dto.customerId ?? null,
          paymentType: dto.paymentType,
          paymentMethodId: dto.paymentMethodId ?? null,
          financialAccountId: dto.financialAccountId ?? null,
          subtotal: new Prisma.Decimal(formatMoneyDb(subtotal)),
          discountAmount: new Prisma.Decimal(formatMoneyDb(discount)),
          taxAmount: new Prisma.Decimal(formatMoneyDb(taxTotal)),
          totalAmount: new Prisma.Decimal(formatMoneyDb(totalAmount)),
          paidAmount: new Prisma.Decimal(formatMoneyDb(paidAmount)),
          dueDate,
          status: 'POSTED',
          createdByUserId: actorUserId,
        },
      });

      // Consume FIFO cost layers atomically per line item
      let totalCogs = new Decimal(0);
      for (const item of preparedItems) {
        let lineCogs = '0.0000';
        if (item.product.trackInventory) {
          const consumed = await this.inventoryService.consumeStockFifoInTx(tx, {
            businessId: ctx.businessId,
            branchId: dto.branchId,
            productId: item.product.id,
            productLabel: item.product.name,
            quantity: item.quantity.toFixed(6),
            movementType: 'SALE_OUT',
            sourceType: 'SALE',
            sourceId: sale.id,
            movementDate: saleDate,
            createdByUserId: actorUserId,
          });
          lineCogs = consumed.totalCogs;
          totalCogs = totalCogs.plus(toDecimal(lineCogs));
        }

        await tx.saleItem.create({
          data: {
            saleId: sale.id,
            productId: item.product.id,
            description: item.product.name,
            quantity: new Prisma.Decimal(item.quantity.toFixed(6)),
            unitPrice: new Prisma.Decimal(formatMoneyDb(item.unitPrice)),
            taxRate: new Prisma.Decimal(item.taxRate.toFixed(4)),
            taxAmount: new Prisma.Decimal(formatMoneyDb(item.taxAmount)),
            lineTotal: new Prisma.Decimal(formatMoneyDb(item.lineTotal)),
            cogsAmount: new Prisma.Decimal(lineCogs),
          },
        });
      }

      // Build balanced GL entry: unpaid credit stays AR (1100), NEVER cash
      const lines: RawJournalLineInput[] = [];
      if (paidAmount.greaterThan(0) && finAcctGlId) {
        lines.push({
          accountId: finAcctGlId,
          branchId: dto.branchId,
          debitAmount: formatMoneyDb(paidAmount),
          creditAmount: '0.0000',
          description: `Payment for ${saleNumber}`,
        });
      }
      if (dueAmount.greaterThan(0)) {
        lines.push({
          accountId: sysMap[SYSTEM_ACCOUNT_CODES.ACCOUNTS_RECEIVABLE],
          branchId: dto.branchId,
          debitAmount: formatMoneyDb(dueAmount),
          creditAmount: '0.0000',
          description: `Credit receivable for ${saleNumber}`,
          partyType: 'CUSTOMER',
          partyId: dto.customerId,
        });
      }
      lines.push({
        accountId: sysMap[SYSTEM_ACCOUNT_CODES.SALES_REVENUE],
        branchId: dto.branchId,
        debitAmount: '0.0000',
        creditAmount: formatMoneyDb(netRevenue),
        description: `Sales revenue ${saleNumber}`,
      });
      if (taxTotal.greaterThan(0)) {
        lines.push({
          accountId: sysMap[SYSTEM_ACCOUNT_CODES.OUTPUT_VAT_PAYABLE],
          branchId: dto.branchId,
          debitAmount: '0.0000',
          creditAmount: formatMoneyDb(taxTotal),
          description: `Output VAT ${saleNumber}`,
        });
      }
      if (totalCogs.greaterThan(0)) {
        const cogsStr = formatMoneyDb(totalCogs);
        lines.push(
          {
            accountId: sysMap[SYSTEM_ACCOUNT_CODES.COGS],
            branchId: dto.branchId,
            debitAmount: cogsStr,
            creditAmount: '0.0000',
            description: `FIFO COGS ${saleNumber}`,
          },
          {
            accountId: sysMap[SYSTEM_ACCOUNT_CODES.INVENTORY_ASSET],
            branchId: dto.branchId,
            debitAmount: '0.0000',
            creditAmount: cogsStr,
            description: `Inventory reduction ${saleNumber}`,
          },
        );
      }

      const je = await this.accountingEngine.createJournalEntryInTx(tx, {
        businessId: ctx.businessId,
        branchId: dto.branchId,
        entryDate: dto.saleDate,
        description: `Sale ${saleNumber} (${dto.paymentType})`,
        sourceType: 'SALE',
        sourceId: sale.id,
        postImmediately: true,
        createdByUserId: actorUserId,
        lines,
      });

      await tx.sale.update({
        where: { id: sale.id },
        data: { journalEntryId: je.id, totalCogs: new Prisma.Decimal(formatMoneyDb(totalCogs)) },
      });

      // Create AR Invoice for unpaid balance
      let invoiceNumber: string | null = null;
      if (dueAmount.greaterThan(0) && dueDate) {
        invoiceNumber = `AR-${saleNumber}`;
        await tx.invoice.create({
          data: {
            businessId: ctx.businessId,
            branchId: dto.branchId,
            invoiceType: 'RECEIVABLE',
            invoiceNumber,
            customerId: dto.customerId,
            saleId: sale.id,
            issueDate: saleDate,
            dueDate,
            totalAmount: new Prisma.Decimal(formatMoneyDb(totalAmount)),
            paidAmount: new Prisma.Decimal(formatMoneyDb(paidAmount)),
            balanceDue: new Prisma.Decimal(formatMoneyDb(dueAmount)),
            status: paidAmount.greaterThan(0) ? 'PARTIAL' : 'OPEN',
          },
        });
      }

      return {
        id: sale.id,
        saleNumber,
        saleDate: dto.saleDate,
        totalAmount: formatMoneyDb(totalAmount),
        paidAmount: formatMoneyDb(paidAmount),
        dueAmount: formatMoneyDb(dueAmount),
        totalCogs: formatMoneyDb(totalCogs),
        grossProfit: formatMoneyDb(netRevenue.minus(totalCogs)),
        journalEntryNumber: je.entryNumber,
        invoiceNumber,
      };
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'SALE_POSTED',
      entityType: 'sale',
      entityId: created.id,
      afterJson: { saleNumber: created.saleNumber, totalAmount: created.totalAmount },
    });

    return created;
  }

  // ==================== Purchases (FIFO Layer Creation) ====================

  async listPurchases(ctx: BusinessContext, branchId?: string) {
    const branchFilter = this.resolveBranchFilter(ctx, branchId);
    const purchases = await this.prisma.purchase.findMany({
      where: { businessId: ctx.businessId, ...(branchFilter ? { branchId: branchFilter } : {}) },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        supplier: { select: { id: true, name: true } },
        journalEntry: { select: { id: true, entryNumber: true } },
        items: { include: { product: { select: { sku: true, name: true, unit: true } } } },
      },
      orderBy: [{ purchaseDate: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    return purchases.map((p) => ({
      ...p,
      purchaseDate: toIsoDateOnly(p.purchaseDate),
      dueDate: p.dueDate ? toIsoDateOnly(p.dueDate) : null,
      subtotal: formatMoneyDb(p.subtotal.toString()),
      taxAmount: formatMoneyDb(p.taxAmount.toString()),
      withholdingAmount: formatMoneyDb(p.withholdingAmount.toString()),
      totalAmount: formatMoneyDb(p.totalAmount.toString()),
      paidAmount: formatMoneyDb(p.paidAmount.toString()),
    }));
  }

  async createPurchase(ctx: BusinessContext, actorUserId: string, dto: CreatePurchaseDto) {
    this.resolveBranchFilter(ctx, dto.branchId);
    const purchaseDate = parseDateOnlyUtc(dto.purchaseDate);

    const created = await this.prisma.$transaction(async (tx) => {
      const sysMap = await this.getSystemAccountMap(tx, ctx.businessId);
      const branch = await tx.branch.findFirst({
        where: { id: dto.branchId, businessId: ctx.businessId, deletedAt: null },
      });
      if (!branch) throw new BadRequestException('Branch not found.');

      let subtotal = new Decimal(0);
      let taxTotal = new Decimal(0);
      const prepared: Array<{
        product: { id: string; name: string; trackInventory: boolean };
        quantity: Decimal;
        unitCost: Decimal;
        taxAmount: Decimal;
        lineTotal: Decimal;
      }> = [];

      for (const line of dto.items) {
        const product = await tx.product.findFirst({
          where: { id: line.productId, businessId: ctx.businessId, deletedAt: null },
        });
        if (!product) throw new NotFoundException(`Product ${line.productId} not found.`);
        const qty = toDecimal(line.quantity).toDecimalPlaces(6);
        const unitCost = toDecimal(line.unitCost).toDecimalPlaces(6);
        const lineNet = qty.times(unitCost).toDecimalPlaces(4);
        const taxRate = toDecimal(line.taxRatePercent ?? '0').toDecimalPlaces(4);
        const lineTax = lineNet.times(taxRate).div(100).toDecimalPlaces(4);

        subtotal = subtotal.plus(lineNet);
        taxTotal = taxTotal.plus(lineTax);
        prepared.push({
          product,
          quantity: qty,
          unitCost,
          taxAmount: lineTax,
          lineTotal: lineNet.plus(lineTax),
        });
      }

      const withholding = toDecimal(dto.withholdingAmount ?? '0').toDecimalPlaces(4);
      const totalAmount = subtotal.plus(taxTotal).minus(withholding).toDecimalPlaces(4);

      let paidAmount: Decimal;
      if (dto.paymentType === 'CASH') {
        paidAmount = totalAmount;
      } else if (dto.paymentType === 'CREDIT') {
        paidAmount = new Decimal(0);
      } else {
        paidAmount = toDecimal(dto.paidAmount ?? '0').toDecimalPlaces(4);
        if (paidAmount.lessThanOrEqualTo(0) || paidAmount.greaterThanOrEqualTo(totalAmount)) {
          throw new UnprocessableEntityException('For MIXED purchases, paidAmount must be between 0 and totalAmount.');
        }
      }
      const dueAmount = totalAmount.minus(paidAmount).toDecimalPlaces(4);

      if (dueAmount.greaterThan(0) && !dto.supplierId) {
        throw new UnprocessableEntityException('A supplier is required for CREDIT or MIXED purchases.');
      }

      let finAcctGlId: string | null = null;
      if (paidAmount.greaterThan(0)) {
        if (!dto.financialAccountId) {
          throw new UnprocessableEntityException('financialAccountId is required when paidAmount > 0.');
        }
        const fa = await tx.financialAccount.findFirst({
          where: { id: dto.financialAccountId, businessId: ctx.businessId, isActive: true },
        });
        if (!fa) throw new BadRequestException('Financial account not found.');
        finAcctGlId = fa.glAccountId;
      }

      let supplierTermsDays = 30;
      if (dto.supplierId) {
        const sup = await tx.supplier.findFirst({
          where: { id: dto.supplierId, businessId: ctx.businessId, deletedAt: null },
        });
        if (!sup) throw new NotFoundException('Supplier not found.');
        supplierTermsDays = sup.paymentTermsDays;
      }

      const count = await tx.purchase.count({ where: { businessId: ctx.businessId } });
      const purchaseNumber = `PUR-${dto.purchaseDate.slice(0, 7).replace('-', '')}-${String(count + 1).padStart(5, '0')}`;
      const dueDate = dueAmount.greaterThan(0)
        ? dto.dueDate
          ? parseDateOnlyUtc(dto.dueDate)
          : addDaysUtc(purchaseDate, supplierTermsDays)
        : null;

      const purchase = await tx.purchase.create({
        data: {
          businessId: ctx.businessId,
          branchId: dto.branchId,
          purchaseNumber,
          purchaseDate,
          supplierId: dto.supplierId ?? null,
          paymentType: dto.paymentType,
          paymentMethodId: dto.paymentMethodId ?? null,
          financialAccountId: dto.financialAccountId ?? null,
          subtotal: new Prisma.Decimal(formatMoneyDb(subtotal)),
          taxAmount: new Prisma.Decimal(formatMoneyDb(taxTotal)),
          withholdingAmount: new Prisma.Decimal(formatMoneyDb(withholding)),
          totalAmount: new Prisma.Decimal(formatMoneyDb(totalAmount)),
          paidAmount: new Prisma.Decimal(formatMoneyDb(paidAmount)),
          dueDate,
          status: 'POSTED',
          createdByUserId: actorUserId,
        },
      });

      for (const item of prepared) {
        await tx.purchaseItem.create({
          data: {
            purchaseId: purchase.id,
            productId: item.product.id,
            description: item.product.name,
            quantity: new Prisma.Decimal(item.quantity.toFixed(6)),
            unitCost: new Prisma.Decimal(item.unitCost.toFixed(6)),
            taxAmount: new Prisma.Decimal(formatMoneyDb(item.taxAmount)),
            lineTotal: new Prisma.Decimal(formatMoneyDb(item.lineTotal)),
          },
        });

        if (item.product.trackInventory) {
          await this.inventoryService.receiveStockLayerInTx(tx, {
            businessId: ctx.businessId,
            branchId: dto.branchId,
            productId: item.product.id,
            quantity: item.quantity.toFixed(6),
            unitCost: item.unitCost.toFixed(6),
            movementType: 'PURCHASE_IN',
            sourceType: 'PURCHASE',
            sourceId: purchase.id,
            movementDate: purchaseDate,
            receivedAt: purchaseDate,
            createdByUserId: actorUserId,
          });
        }
      }

      const lines: RawJournalLineInput[] = [
        {
          accountId: sysMap[SYSTEM_ACCOUNT_CODES.INVENTORY_ASSET],
          branchId: dto.branchId,
          debitAmount: formatMoneyDb(subtotal),
          creditAmount: '0.0000',
          description: `Inventory purchase ${purchaseNumber}`,
        },
      ];
      if (taxTotal.greaterThan(0)) {
        lines.push({
          accountId: sysMap[SYSTEM_ACCOUNT_CODES.INPUT_VAT_RECEIVABLE],
          branchId: dto.branchId,
          debitAmount: formatMoneyDb(taxTotal),
          creditAmount: '0.0000',
          description: `Input VAT ${purchaseNumber}`,
        });
      }
      if (paidAmount.greaterThan(0) && finAcctGlId) {
        lines.push({
          accountId: finAcctGlId,
          branchId: dto.branchId,
          debitAmount: '0.0000',
          creditAmount: formatMoneyDb(paidAmount),
          description: `Payment for ${purchaseNumber}`,
        });
      }
      if (dueAmount.greaterThan(0)) {
        lines.push({
          accountId: sysMap[SYSTEM_ACCOUNT_CODES.ACCOUNTS_PAYABLE],
          branchId: dto.branchId,
          debitAmount: '0.0000',
          creditAmount: formatMoneyDb(dueAmount),
          description: `Supplier payable ${purchaseNumber}`,
          partyType: 'SUPPLIER',
          partyId: dto.supplierId,
        });
      }
      if (withholding.greaterThan(0)) {
        lines.push({
          accountId: sysMap[SYSTEM_ACCOUNT_CODES.WITHHOLDING_PAYABLE],
          branchId: dto.branchId,
          debitAmount: '0.0000',
          creditAmount: formatMoneyDb(withholding),
          description: `Withholding tax ${purchaseNumber}`,
        });
      }

      const je = await this.accountingEngine.createJournalEntryInTx(tx, {
        businessId: ctx.businessId,
        branchId: dto.branchId,
        entryDate: dto.purchaseDate,
        description: `Purchase ${purchaseNumber} (${dto.paymentType})`,
        sourceType: 'PURCHASE',
        sourceId: purchase.id,
        postImmediately: true,
        createdByUserId: actorUserId,
        lines,
      });

      await tx.purchase.update({ where: { id: purchase.id }, data: { journalEntryId: je.id } });

      let invoiceNumber: string | null = null;
      if (dueAmount.greaterThan(0) && dueDate) {
        invoiceNumber = `AP-${purchaseNumber}`;
        await tx.invoice.create({
          data: {
            businessId: ctx.businessId,
            branchId: dto.branchId,
            invoiceType: 'PAYABLE',
            invoiceNumber,
            supplierId: dto.supplierId,
            purchaseId: purchase.id,
            issueDate: purchaseDate,
            dueDate,
            totalAmount: new Prisma.Decimal(formatMoneyDb(totalAmount)),
            paidAmount: new Prisma.Decimal(formatMoneyDb(paidAmount)),
            balanceDue: new Prisma.Decimal(formatMoneyDb(dueAmount)),
            status: paidAmount.greaterThan(0) ? 'PARTIAL' : 'OPEN',
          },
        });
      }

      return {
        id: purchase.id,
        purchaseNumber,
        purchaseDate: dto.purchaseDate,
        totalAmount: formatMoneyDb(totalAmount),
        paidAmount: formatMoneyDb(paidAmount),
        dueAmount: formatMoneyDb(dueAmount),
        journalEntryNumber: je.entryNumber,
        invoiceNumber,
      };
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'PURCHASE_POSTED',
      entityType: 'purchase',
      entityId: created.id,
      afterJson: { purchaseNumber: created.purchaseNumber, totalAmount: created.totalAmount },
    });

    return created;
  }

  // ==================== AR/AP Payments & Aging ====================

  async recordCustomerPayment(
    ctx: BusinessContext,
    actorUserId: string,
    customerId: string,
    dto: RecordPartyPaymentDto,
  ) {
    this.resolveBranchFilter(ctx, dto.branchId);
    const amount = toDecimal(dto.amount).toDecimalPlaces(4);
    if (amount.lessThanOrEqualTo(0)) {
      throw new UnprocessableEntityException('Payment amount must be greater than zero.');
    }

    return this.prisma.$transaction(async (tx) => {
      const [customer, finAcct, sysMap] = await Promise.all([
        tx.customer.findFirst({ where: { id: customerId, businessId: ctx.businessId, deletedAt: null } }),
        tx.financialAccount.findFirst({ where: { id: dto.financialAccountId, businessId: ctx.businessId, isActive: true } }),
        this.getSystemAccountMap(tx, ctx.businessId),
      ]);
      if (!customer) throw new NotFoundException('Customer not found.');
      if (!finAcct) throw new BadRequestException('Financial account not found.');

      if (dto.invoiceId) {
        const inv = await tx.invoice.findFirst({
          where: { id: dto.invoiceId, businessId: ctx.businessId, customerId, invoiceType: 'RECEIVABLE' },
        });
        if (!inv) throw new NotFoundException('Receivable invoice not found.');
        const nextDue = toDecimal(inv.balanceDue.toString()).minus(amount);
        if (nextDue.isNegative()) {
          throw new UnprocessableEntityException('Payment exceeds invoice balance due.');
        }
        await tx.invoice.update({
          where: { id: inv.id },
          data: {
            paidAmount: new Prisma.Decimal(formatMoneyDb(toDecimal(inv.paidAmount.toString()).plus(amount))),
            balanceDue: new Prisma.Decimal(formatMoneyDb(nextDue)),
            status: nextDue.isZero() ? 'PAID' : 'PARTIAL',
          },
        });
      }

      const count = await tx.customerPayment.count({ where: { businessId: ctx.businessId } });
      const referenceNo = `RCP-${dto.paymentDate.slice(0, 7).replace('-', '')}-${String(count + 1).padStart(5, '0')}`;

      // Dr Cash/Bank/Mobile, Cr 1100 Accounts Receivable — NEVER double-counts Revenue
      const je = await this.accountingEngine.createJournalEntryInTx(tx, {
        businessId: ctx.businessId,
        branchId: dto.branchId,
        entryDate: dto.paymentDate,
        description: `Customer receipt ${referenceNo} from ${customer.name}`,
        sourceType: 'PAYMENT',
        postImmediately: true,
        createdByUserId: actorUserId,
        lines: [
          { accountId: finAcct.glAccountId, branchId: dto.branchId, debitAmount: formatMoneyDb(amount), creditAmount: '0.0000' },
          {
            accountId: sysMap[SYSTEM_ACCOUNT_CODES.ACCOUNTS_RECEIVABLE],
            branchId: dto.branchId,
            debitAmount: '0.0000',
            creditAmount: formatMoneyDb(amount),
            partyType: 'CUSTOMER',
            partyId: customerId,
          },
        ],
      });

      const payment = await tx.customerPayment.create({
        data: {
          businessId: ctx.businessId,
          branchId: dto.branchId,
          customerId,
          invoiceId: dto.invoiceId ?? null,
          paymentDate: parseDateOnlyUtc(dto.paymentDate),
          amount: new Prisma.Decimal(formatMoneyDb(amount)),
          paymentMethodId: dto.paymentMethodId ?? null,
          financialAccountId: dto.financialAccountId,
          referenceNo,
          journalEntryId: je.id,
          createdByUserId: actorUserId,
        },
      });

      return { ...payment, amount: formatMoneyDb(amount), journalEntryNumber: je.entryNumber };
    });
  }

  async recordSupplierPayment(
    ctx: BusinessContext,
    actorUserId: string,
    supplierId: string,
    dto: RecordPartyPaymentDto,
  ) {
    this.resolveBranchFilter(ctx, dto.branchId);
    const amount = toDecimal(dto.amount).toDecimalPlaces(4);
    if (amount.lessThanOrEqualTo(0)) {
      throw new UnprocessableEntityException('Payment amount must be greater than zero.');
    }

    return this.prisma.$transaction(async (tx) => {
      const [supplier, finAcct, sysMap] = await Promise.all([
        tx.supplier.findFirst({ where: { id: supplierId, businessId: ctx.businessId, deletedAt: null } }),
        tx.financialAccount.findFirst({ where: { id: dto.financialAccountId, businessId: ctx.businessId, isActive: true } }),
        this.getSystemAccountMap(tx, ctx.businessId),
      ]);
      if (!supplier) throw new NotFoundException('Supplier not found.');
      if (!finAcct) throw new BadRequestException('Financial account not found.');

      if (dto.invoiceId) {
        const inv = await tx.invoice.findFirst({
          where: { id: dto.invoiceId, businessId: ctx.businessId, supplierId, invoiceType: 'PAYABLE' },
        });
        if (!inv) throw new NotFoundException('Payable invoice not found.');
        const nextDue = toDecimal(inv.balanceDue.toString()).minus(amount);
        if (nextDue.isNegative()) {
          throw new UnprocessableEntityException('Payment exceeds invoice balance due.');
        }
        await tx.invoice.update({
          where: { id: inv.id },
          data: {
            paidAmount: new Prisma.Decimal(formatMoneyDb(toDecimal(inv.paidAmount.toString()).plus(amount))),
            balanceDue: new Prisma.Decimal(formatMoneyDb(nextDue)),
            status: nextDue.isZero() ? 'PAID' : 'PARTIAL',
          },
        });
      }

      const count = await tx.supplierPayment.count({ where: { businessId: ctx.businessId } });
      const referenceNo = `PAY-${dto.paymentDate.slice(0, 7).replace('-', '')}-${String(count + 1).padStart(5, '0')}`;

      const je = await this.accountingEngine.createJournalEntryInTx(tx, {
        businessId: ctx.businessId,
        branchId: dto.branchId,
        entryDate: dto.paymentDate,
        description: `Supplier payment ${referenceNo} to ${supplier.name}`,
        sourceType: 'PAYMENT',
        postImmediately: true,
        createdByUserId: actorUserId,
        lines: [
          {
            accountId: sysMap[SYSTEM_ACCOUNT_CODES.ACCOUNTS_PAYABLE],
            branchId: dto.branchId,
            debitAmount: formatMoneyDb(amount),
            creditAmount: '0.0000',
            partyType: 'SUPPLIER',
            partyId: supplierId,
          },
          { accountId: finAcct.glAccountId, branchId: dto.branchId, debitAmount: '0.0000', creditAmount: formatMoneyDb(amount) },
        ],
      });

      const payment = await tx.supplierPayment.create({
        data: {
          businessId: ctx.businessId,
          branchId: dto.branchId,
          supplierId,
          invoiceId: dto.invoiceId ?? null,
          paymentDate: parseDateOnlyUtc(dto.paymentDate),
          amount: new Prisma.Decimal(formatMoneyDb(amount)),
          paymentMethodId: dto.paymentMethodId ?? null,
          financialAccountId: dto.financialAccountId,
          referenceNo,
          journalEntryId: je.id,
          createdByUserId: actorUserId,
        },
      });

      return { ...payment, amount: formatMoneyDb(amount), journalEntryNumber: je.entryNumber };
    });
  }

  async getInvoiceAging(ctx: BusinessContext, query: AgingQueryDto) {
    const branchFilter = this.resolveBranchFilter(ctx, query.branchId);
    const invoices = await this.prisma.invoice.findMany({
      where: {
        businessId: ctx.businessId,
        invoiceType: query.invoiceType,
        status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] },
        ...(branchFilter ? { branchId: branchFilter } : {}),
      },
      include: {
        customer: { select: { id: true, name: true } },
        supplier: { select: { id: true, name: true } },
      },
      orderBy: { dueDate: 'asc' },
    });

    const buckets = {
      '0-30': new Decimal(0),
      '31-60': new Decimal(0),
      '61-90': new Decimal(0),
      '90+': new Decimal(0),
    };
    let grandTotal = new Decimal(0);

    const rows = invoices.map((inv) => {
      const bucket = classifyAgingBucket(inv.dueDate);
      const bal = toDecimal(inv.balanceDue.toString());
      buckets[bucket] = buckets[bucket].plus(bal);
      grandTotal = grandTotal.plus(bal);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        partyName: inv.customer?.name ?? inv.supplier?.name ?? 'Unknown',
        partyId: inv.customerId ?? inv.supplierId,
        issueDate: toIsoDateOnly(inv.issueDate),
        dueDate: toIsoDateOnly(inv.dueDate),
        totalAmount: formatMoneyDb(inv.totalAmount.toString()),
        paidAmount: formatMoneyDb(inv.paidAmount.toString()),
        balanceDue: formatMoneyDb(bal),
        bucket,
        status: inv.status,
      };
    });

    return {
      invoiceType: query.invoiceType,
      buckets: {
        '0-30': formatMoneyDb(buckets['0-30']),
        '31-60': formatMoneyDb(buckets['31-60']),
        '61-90': formatMoneyDb(buckets['61-90']),
        '90+': formatMoneyDb(buckets['90+']),
      },
      totalBalanceDue: formatMoneyDb(grandTotal),
      invoices: rows,
    };
  }
}

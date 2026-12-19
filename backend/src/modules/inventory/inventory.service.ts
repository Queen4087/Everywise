import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InventoryMovementType, Prisma } from '@prisma/client';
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
import { AccountingEngineService, PrismaTx } from '../accounting/accounting-engine.service';
import {
  CreateProductCategoryDto,
  CreateProductDto,
  CreateStockTransferDto,
  ImportProductsCsvDto,
  StockAdjustmentDto,
  UpdateProductDto,
} from './dto/inventory.dto';
import { parseProductsCsv } from './csv-import.utils';
import { allocateFifoConsumption, FifoLayerAllocation } from './fifo.utils';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountingEngine: AccountingEngineService,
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
   * Atomically add a new FIFO cost layer, update InventoryBalance, and append InventoryMovement.
   */
  async receiveStockLayerInTx(
    tx: PrismaTx,
    params: {
      businessId: string;
      branchId: string;
      productId: string;
      quantity: string;
      unitCost: string;
      movementType: InventoryMovementType;
      sourceType: string;
      sourceId: string;
      movementDate: Date;
      receivedAt?: Date;
      journalEntryId?: string | null;
      createdByUserId: string;
    },
  ): Promise<{ totalCost: string }> {
    const qty = toDecimal(params.quantity).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    const unitCost = toDecimal(params.unitCost).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    const totalCost = qty.times(unitCost).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

    await tx.inventoryCostLayer.create({
      data: {
        businessId: params.businessId,
        branchId: params.branchId,
        productId: params.productId,
        receivedAt: params.receivedAt ?? new Date(),
        sourceType: params.sourceType,
        sourceId: params.sourceId,
        initialQty: new Prisma.Decimal(qty.toFixed(6)),
        remainingQty: new Prisma.Decimal(qty.toFixed(6)),
        unitCost: new Prisma.Decimal(unitCost.toFixed(6)),
      },
    });

    const existing = await tx.inventoryBalance.findUnique({
      where: { branchId_productId: { branchId: params.branchId, productId: params.productId } },
    });

    if (existing) {
      const nextQty = toDecimal(existing.quantityOnHand.toString()).plus(qty);
      const nextVal = toDecimal(existing.totalValue.toString()).plus(totalCost);
      await tx.inventoryBalance.update({
        where: { id: existing.id },
        data: {
          quantityOnHand: new Prisma.Decimal(nextQty.toFixed(6)),
          totalValue: new Prisma.Decimal(nextVal.toFixed(4)),
        },
      });
    } else {
      await tx.inventoryBalance.create({
        data: {
          businessId: params.businessId,
          branchId: params.branchId,
          productId: params.productId,
          quantityOnHand: new Prisma.Decimal(qty.toFixed(6)),
          totalValue: new Prisma.Decimal(totalCost.toFixed(4)),
        },
      });
    }

    await tx.inventoryMovement.create({
      data: {
        businessId: params.businessId,
        branchId: params.branchId,
        productId: params.productId,
        movementType: params.movementType,
        quantity: new Prisma.Decimal(qty.toFixed(6)),
        unitCost: new Prisma.Decimal(unitCost.toFixed(6)),
        totalCost: new Prisma.Decimal(totalCost.toFixed(4)),
        referenceType: params.sourceType,
        referenceId: params.sourceId,
        journalEntryId: params.journalEntryId ?? null,
        movementDate: params.movementDate,
        createdByUserId: params.createdByUserId,
      },
    });

    return { totalCost: totalCost.toFixed(4) };
  }

  /**
   * Atomically lock and consume oldest FIFO cost layers (`SELECT ... FOR UPDATE`).
   * Prevents race-condition negative stock under concurrent cashiers.
   */
  async consumeStockFifoInTx(
    tx: PrismaTx,
    params: {
      businessId: string;
      branchId: string;
      productId: string;
      productLabel: string;
      quantity: string;
      movementType: InventoryMovementType;
      sourceType: string;
      sourceId: string;
      movementDate: Date;
      journalEntryId?: string | null;
      createdByUserId: string;
    },
  ): Promise<{ totalCogs: string; weightedUnitCost: string; allocations: FifoLayerAllocation[] }> {
    const lockedLayers = await tx.$queryRaw<
      Array<{ id: string; remaining_qty: string; unit_cost: string; received_at: Date }>
    >`
      SELECT id, remaining_qty::text, unit_cost::text, received_at
      FROM "inventory_cost_layers"
      WHERE business_id = ${params.businessId}::uuid
        AND branch_id = ${params.branchId}::uuid
        AND product_id = ${params.productId}::uuid
        AND remaining_qty > 0
      ORDER BY received_at ASC, created_at ASC
      FOR UPDATE
    `;

    const result = allocateFifoConsumption(
      lockedLayers.map((l) => ({
        id: l.id,
        remainingQty: l.remaining_qty,
        unitCost: l.unit_cost,
        receivedAt: l.received_at,
      })),
      params.quantity,
      params.productLabel,
    );

    for (const alloc of result.allocations) {
      await tx.inventoryCostLayer.update({
        where: { id: alloc.layerId },
        data: { remainingQty: new Prisma.Decimal(alloc.newRemainingQty) },
      });
    }

    const bal = await tx.inventoryBalance.findUnique({
      where: { branchId_productId: { branchId: params.branchId, productId: params.productId } },
    });
    if (bal) {
      const nextQty = toDecimal(bal.quantityOnHand.toString()).minus(result.totalConsumedQty);
      const nextVal = Decimal.max(
        new Decimal(0),
        toDecimal(bal.totalValue.toString()).minus(result.totalCogs),
      );
      await tx.inventoryBalance.update({
        where: { id: bal.id },
        data: {
          quantityOnHand: new Prisma.Decimal(nextQty.toFixed(6)),
          totalValue: new Prisma.Decimal(nextVal.toFixed(4)),
        },
      });
    }

    await tx.inventoryMovement.create({
      data: {
        businessId: params.businessId,
        branchId: params.branchId,
        productId: params.productId,
        movementType: params.movementType,
        quantity: new Prisma.Decimal(result.totalConsumedQty),
        unitCost: new Prisma.Decimal(result.weightedUnitCost),
        totalCost: new Prisma.Decimal(result.totalCogs),
        referenceType: params.sourceType,
        referenceId: params.sourceId,
        journalEntryId: params.journalEntryId ?? null,
        movementDate: params.movementDate,
        createdByUserId: params.createdByUserId,
      },
    });

    return {
      totalCogs: result.totalCogs,
      weightedUnitCost: result.weightedUnitCost,
      allocations: result.allocations,
    };
  }

  // ---- Categories & Products ----

  async listCategories(businessId: string) {
    return this.prisma.productCategory.findMany({
      where: { businessId },
      orderBy: { name: 'asc' },
    });
  }

  async createCategory(businessId: string, dto: CreateProductCategoryDto) {
    const existing = await this.prisma.productCategory.findUnique({
      where: { businessId_name: { businessId, name: dto.name.trim() } },
    });
    if (existing) throw new ConflictException(`Product category "${dto.name}" already exists.`);
    return this.prisma.productCategory.create({
      data: { businessId, name: dto.name.trim(), parentId: dto.parentId ?? null },
    });
  }

  async listProducts(businessId: string, search?: string) {
    const products = await this.prisma.product.findMany({
      where: {
        businessId,
        deletedAt: null,
        ...(search?.trim()
          ? {
              OR: [
                { name: { contains: search.trim(), mode: 'insensitive' } },
                { sku: { contains: search.trim(), mode: 'insensitive' } },
                { barcode: { contains: search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        category: { select: { id: true, name: true } },
        defaultSupplier: { select: { id: true, name: true } },
        balances: { select: { branchId: true, quantityOnHand: true, totalValue: true } },
      },
      orderBy: { name: 'asc' },
    });

    return products.map((p) => ({
      ...p,
      defaultPurchaseCost: p.defaultPurchaseCost.toFixed(6),
      sellingPrice: formatMoneyDb(p.sellingPrice.toString()),
      minStockLevel: p.minStockLevel.toFixed(6),
      totalQuantityOnHand: p.balances
        .reduce((acc, b) => acc.plus(toDecimal(b.quantityOnHand.toString())), new Decimal(0))
        .toFixed(6),
      totalStockValue: formatMoneyDb(
        p.balances
          .reduce((acc, b) => acc.plus(toDecimal(b.totalValue.toString())), new Decimal(0))
          .toString(),
      ),
    }));
  }

  async createProduct(businessId: string, actorUserId: string, dto: CreateProductDto) {
    const normalizedSku = dto.sku.trim().toUpperCase();
    const existing = await this.prisma.product.findUnique({
      where: { businessId_sku: { businessId, sku: normalizedSku } },
    });
    if (existing) throw new ConflictException(`SKU "${normalizedSku}" already exists.`);

    const created = await this.prisma.product.create({
      data: {
        businessId,
        categoryId: dto.categoryId ?? null,
        name: dto.name.trim(),
        sku: normalizedSku,
        barcode: dto.barcode?.trim() || null,
        description: dto.description?.trim() || null,
        unit: dto.unit?.trim() || 'pcs',
        defaultPurchaseCost: new Prisma.Decimal(dto.defaultPurchaseCost ?? '0'),
        sellingPrice: new Prisma.Decimal(dto.sellingPrice),
        minStockLevel: new Prisma.Decimal(dto.minStockLevel ?? '5'),
        defaultSupplierId: dto.defaultSupplierId ?? null,
        trackInventory: dto.trackInventory ?? true,
        isTaxable: dto.isTaxable ?? true,
      },
      include: { category: { select: { id: true, name: true } } },
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'PRODUCT_CREATED',
      entityType: 'product',
      entityId: created.id,
      afterJson: { sku: created.sku, name: created.name },
    });

    return {
      ...created,
      defaultPurchaseCost: created.defaultPurchaseCost.toFixed(6),
      sellingPrice: formatMoneyDb(created.sellingPrice.toString()),
      minStockLevel: created.minStockLevel.toFixed(6),
    };
  }

  async updateProduct(businessId: string, id: string, dto: UpdateProductDto) {
    const existing = await this.prisma.product.findFirst({ where: { id, businessId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Product not found.');

    const updated = await this.prisma.product.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        categoryId: dto.categoryId !== undefined ? dto.categoryId : undefined,
        defaultPurchaseCost: dto.defaultPurchaseCost
          ? new Prisma.Decimal(dto.defaultPurchaseCost)
          : undefined,
        sellingPrice: dto.sellingPrice ? new Prisma.Decimal(dto.sellingPrice) : undefined,
        minStockLevel: dto.minStockLevel ? new Prisma.Decimal(dto.minStockLevel) : undefined,
        isTaxable: dto.isTaxable,
        status: dto.status,
      },
    });
    return {
      ...updated,
      defaultPurchaseCost: updated.defaultPurchaseCost.toFixed(6),
      sellingPrice: formatMoneyDb(updated.sellingPrice.toString()),
      minStockLevel: updated.minStockLevel.toFixed(6),
    };
  }

  async deleteProduct(businessId: string, id: string) {
    const existing = await this.prisma.product.findFirst({ where: { id, businessId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Product not found.');
    await this.prisma.product.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'INACTIVE' },
    });
    return { deleted: true };
  }

  // ---- Balances, Movements & Alerts ----

  async getBalances(ctx: BusinessContext, branchId?: string) {
    const branchFilter = this.resolveBranchFilter(ctx, branchId);
    const rows = await this.prisma.inventoryBalance.findMany({
      where: {
        businessId: ctx.businessId,
        ...(branchFilter ? { branchId: branchFilter } : {}),
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        product: {
          select: {
            id: true,
            name: true,
            sku: true,
            unit: true,
            minStockLevel: true,
            sellingPrice: true,
          },
        },
      },
      orderBy: [{ product: { name: 'asc' } }],
    });

    return rows.map((r) => {
      const qty = toDecimal(r.quantityOnHand.toString());
      const min = toDecimal(r.product.minStockLevel.toString());
      return {
        id: r.id,
        branch: r.branch,
        product: {
          ...r.product,
          minStockLevel: min.toFixed(6),
          sellingPrice: formatMoneyDb(r.product.sellingPrice.toString()),
        },
        quantityOnHand: qty.toFixed(6),
        totalValue: formatMoneyDb(r.totalValue.toString()),
        isLowStock: qty.lessThanOrEqualTo(min),
      };
    });
  }

  async getAlerts(ctx: BusinessContext, branchId?: string) {
    const balances = await this.getBalances(ctx, branchId);
    return balances.filter((b) => b.isLowStock);
  }

  async getMovements(ctx: BusinessContext, branchId?: string, productId?: string) {
    const branchFilter = this.resolveBranchFilter(ctx, branchId);
    const rows = await this.prisma.inventoryMovement.findMany({
      where: {
        businessId: ctx.businessId,
        ...(branchFilter ? { branchId: branchFilter } : {}),
        ...(productId ? { productId } : {}),
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        product: { select: { id: true, sku: true, name: true, unit: true } },
      },
      orderBy: [{ movementDate: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    return rows.map((r) => ({
      ...r,
      movementDate: toIsoDateOnly(r.movementDate),
      quantity: r.quantity.toFixed(6),
      unitCost: r.unitCost.toFixed(6),
      totalCost: formatMoneyDb(r.totalCost.toString()),
    }));
  }

  // ---- Adjustments & Inter-Branch Transfers ----

  async adjustStock(ctx: BusinessContext, actorUserId: string, dto: StockAdjustmentDto) {
    this.resolveBranchFilter(ctx, dto.branchId);
    const isInbound = dto.adjustmentType === 'COUNT_GAIN' || dto.adjustmentType === 'OPENING';
    const qty = toDecimal(dto.quantity);
    if (qty.lessThanOrEqualTo(0)) {
      throw new UnprocessableEntityException('Adjustment quantity must be greater than zero.');
    }
    if (isInbound && (!dto.unitCost || toDecimal(dto.unitCost).lessThan(0))) {
      throw new UnprocessableEntityException('unitCost is required for OPENING and COUNT_GAIN adjustments.');
    }

    const adjDateIso = dto.adjustmentDate ?? new Date().toISOString().slice(0, 10);
    const adjDate = parseDateOnlyUtc(adjDateIso);

    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: dto.productId, businessId: ctx.businessId, deletedAt: null },
      });
      if (!product) throw new NotFoundException('Product not found.');

      const sysAccts = await tx.account.findMany({
        where: {
          businessId: ctx.businessId,
          code: {
            in: [
              SYSTEM_ACCOUNT_CODES.INVENTORY_ASSET,
              SYSTEM_ACCOUNT_CODES.OPENING_BALANCE_EQUITY,
              SYSTEM_ACCOUNT_CODES.INVENTORY_SHRINKAGE,
            ],
          },
        },
        select: { id: true, code: true },
      });
      const sysMap = Object.fromEntries(sysAccts.map((a) => [a.code, a.id]));

      const adj = await tx.stockAdjustment.create({
        data: {
          businessId: ctx.businessId,
          branchId: dto.branchId,
          productId: product.id,
          adjustmentType: dto.adjustmentType,
          quantityDelta: new Prisma.Decimal(isInbound ? qty.toFixed(6) : qty.neg().toFixed(6)),
          unitCost: new Prisma.Decimal(dto.unitCost ?? product.defaultPurchaseCost.toFixed(6)),
          reason: dto.reason.trim(),
          createdByUserId: actorUserId,
        },
      });

      let totalCost: string;
      let effectiveUnitCost: string;
      let journalEntryId: string | null = null;

      if (isInbound) {
        effectiveUnitCost = toDecimal(dto.unitCost!).toFixed(6);
        const rec = await this.receiveStockLayerInTx(tx, {
          businessId: ctx.businessId,
          branchId: dto.branchId,
          productId: product.id,
          quantity: qty.toFixed(6),
          unitCost: effectiveUnitCost,
          movementType: 'ADJUSTMENT_IN',
          sourceType: 'ADJUSTMENT',
          sourceId: adj.id,
          movementDate: adjDate,
          receivedAt: adjDate,
          createdByUserId: actorUserId,
        });
        totalCost = rec.totalCost;

        if (toDecimal(totalCost).greaterThan(0)) {
          const offsetAcct =
            dto.adjustmentType === 'OPENING'
              ? sysMap[SYSTEM_ACCOUNT_CODES.OPENING_BALANCE_EQUITY]
              : sysMap[SYSTEM_ACCOUNT_CODES.INVENTORY_SHRINKAGE];
          const je = await this.accountingEngine.createJournalEntryInTx(tx, {
            businessId: ctx.businessId,
            branchId: dto.branchId,
            entryDate: adjDateIso,
            description: `Stock ${dto.adjustmentType}: ${product.name} (${dto.reason.trim()})`,
            sourceType: 'INVENTORY_ADJUSTMENT',
            sourceId: adj.id,
            postImmediately: true,
            createdByUserId: actorUserId,
            lines: [
              { accountId: sysMap[SYSTEM_ACCOUNT_CODES.INVENTORY_ASSET], debitAmount: totalCost, creditAmount: '0.0000' },
              { accountId: offsetAcct, debitAmount: '0.0000', creditAmount: totalCost },
            ],
          });
          journalEntryId = je.id;
        }
      } else {
        const consumed = await this.consumeStockFifoInTx(tx, {
          businessId: ctx.businessId,
          branchId: dto.branchId,
          productId: product.id,
          productLabel: product.name,
          quantity: qty.toFixed(6),
          movementType: dto.adjustmentType === 'DAMAGED' || dto.adjustmentType === 'EXPIRED' ? 'DAMAGE_OUT' : 'ADJUSTMENT_OUT',
          sourceType: 'ADJUSTMENT',
          sourceId: adj.id,
          movementDate: adjDate,
          createdByUserId: actorUserId,
        });
        totalCost = consumed.totalCogs;
        effectiveUnitCost = consumed.weightedUnitCost;

        if (toDecimal(totalCost).greaterThan(0)) {
          const je = await this.accountingEngine.createJournalEntryInTx(tx, {
            businessId: ctx.businessId,
            branchId: dto.branchId,
            entryDate: adjDateIso,
            description: `Stock ${dto.adjustmentType}: ${product.name} (${dto.reason.trim()})`,
            sourceType: 'INVENTORY_ADJUSTMENT',
            sourceId: adj.id,
            postImmediately: true,
            createdByUserId: actorUserId,
            lines: [
              { accountId: sysMap[SYSTEM_ACCOUNT_CODES.INVENTORY_SHRINKAGE], debitAmount: totalCost, creditAmount: '0.0000' },
              { accountId: sysMap[SYSTEM_ACCOUNT_CODES.INVENTORY_ASSET], debitAmount: '0.0000', creditAmount: totalCost },
            ],
          });
          journalEntryId = je.id;
        }
      }

      await tx.stockAdjustment.update({
        where: { id: adj.id },
        data: { journalEntryId, unitCost: new Prisma.Decimal(effectiveUnitCost) },
      });

      return { id: adj.id, totalCost, effectiveUnitCost, journalEntryId };
    });
  }

  /**
   * Inter-branch FIFO transfer routed through 1400 Inter-Branch Clearing so consolidated
   * Inventory Asset remains unchanged and 1400 nets to exact 0.0000.
   */
  async createTransfer(ctx: BusinessContext, actorUserId: string, dto: CreateStockTransferDto) {
    if (dto.fromBranchId === dto.toBranchId) {
      throw new BadRequestException('Source and destination branches must be different.');
    }
    this.resolveBranchFilter(ctx, dto.fromBranchId);

    const transferDate = parseDateOnlyUtc(dto.transferDate);

    return this.prisma.$transaction(async (tx) => {
      const [fromBr, toBr] = await Promise.all([
        tx.branch.findFirst({ where: { id: dto.fromBranchId, businessId: ctx.businessId, deletedAt: null } }),
        tx.branch.findFirst({ where: { id: dto.toBranchId, businessId: ctx.businessId, deletedAt: null } }),
      ]);
      if (!fromBr || !toBr) throw new BadRequestException('Invalid source or destination branch.');

      const sysAccts = await tx.account.findMany({
        where: {
          businessId: ctx.businessId,
          code: { in: [SYSTEM_ACCOUNT_CODES.INVENTORY_ASSET, SYSTEM_ACCOUNT_CODES.INTER_BRANCH_CLEARING] },
        },
        select: { id: true, code: true },
      });
      const sysMap = Object.fromEntries(sysAccts.map((a) => [a.code, a.id]));

      const count = await tx.stockTransfer.count({ where: { businessId: ctx.businessId } });
      const transferNumber = `TRF-${dto.transferDate.slice(0, 7).replace('-', '')}-${String(count + 1).padStart(4, '0')}`;

      const transfer = await tx.stockTransfer.create({
        data: {
          businessId: ctx.businessId,
          fromBranchId: dto.fromBranchId,
          toBranchId: dto.toBranchId,
          transferNumber,
          transferDate,
          status: 'COMPLETED',
          notes: dto.notes?.trim() || null,
          createdByUserId: actorUserId,
        },
      });

      let grandTotalCost = new Decimal(0);
      for (const item of dto.items) {
        const product = await tx.product.findFirst({
          where: { id: item.productId, businessId: ctx.businessId, deletedAt: null },
        });
        if (!product) throw new NotFoundException(`Product ${item.productId} not found.`);

        const consumed = await this.consumeStockFifoInTx(tx, {
          businessId: ctx.businessId,
          branchId: dto.fromBranchId,
          productId: product.id,
          productLabel: product.name,
          quantity: item.quantity,
          movementType: 'TRANSFER_OUT',
          sourceType: 'TRANSFER',
          sourceId: transfer.id,
          movementDate: transferDate,
          createdByUserId: actorUserId,
        });

        // Recreate cost layers at exact transferred unitCost in destination branch
        for (const alloc of consumed.allocations) {
          await this.receiveStockLayerInTx(tx, {
            businessId: ctx.businessId,
            branchId: dto.toBranchId,
            productId: product.id,
            quantity: alloc.consumedQty,
            unitCost: alloc.unitCost,
            movementType: 'TRANSFER_IN',
            sourceType: 'TRANSFER',
            sourceId: transfer.id,
            movementDate: transferDate,
            receivedAt: transferDate,
            createdByUserId: actorUserId,
          });
        }

        await tx.stockTransferItem.create({
          data: {
            transferId: transfer.id,
            productId: product.id,
            quantity: new Prisma.Decimal(item.quantity),
            totalCost: new Prisma.Decimal(consumed.totalCogs),
          },
        });

        grandTotalCost = grandTotalCost.plus(toDecimal(consumed.totalCogs));
      }

      const costStr = formatMoneyDb(grandTotalCost);
      let journalEntryId: string | null = null;
      if (grandTotalCost.greaterThan(0)) {
        const je = await this.accountingEngine.createJournalEntryInTx(tx, {
          businessId: ctx.businessId,
          branchId: dto.fromBranchId,
          entryDate: dto.transferDate,
          description: `Inter-branch transfer ${transferNumber}: ${fromBr.code} → ${toBr.code}`,
          sourceType: 'STOCK_TRANSFER',
          sourceId: transfer.id,
          postImmediately: true,
          createdByUserId: actorUserId,
          lines: [
            {
              accountId: sysMap[SYSTEM_ACCOUNT_CODES.INTER_BRANCH_CLEARING],
              branchId: dto.fromBranchId,
              debitAmount: costStr,
              creditAmount: '0.0000',
            },
            {
              accountId: sysMap[SYSTEM_ACCOUNT_CODES.INVENTORY_ASSET],
              branchId: dto.fromBranchId,
              debitAmount: '0.0000',
              creditAmount: costStr,
            },
            {
              accountId: sysMap[SYSTEM_ACCOUNT_CODES.INVENTORY_ASSET],
              branchId: dto.toBranchId,
              debitAmount: costStr,
              creditAmount: '0.0000',
            },
            {
              accountId: sysMap[SYSTEM_ACCOUNT_CODES.INTER_BRANCH_CLEARING],
              branchId: dto.toBranchId,
              debitAmount: '0.0000',
              creditAmount: costStr,
            },
          ],
        });
        journalEntryId = je.id;
        await tx.stockTransfer.update({ where: { id: transfer.id }, data: { journalEntryId } });
      }

      return { id: transfer.id, transferNumber, totalCost: costStr, journalEntryId };
    });
  }

  async importProductsCsv(businessId: string, actorUserId: string, dto: ImportProductsCsvDto) {
    const existing = await this.prisma.product.findMany({
      where: { businessId, deletedAt: null },
      select: { sku: true },
    });
    const existingSkus = new Set(existing.map((p) => p.sku.toUpperCase()));
    const parsed = parseProductsCsv(dto.csvText, existingSkus);
    const dryRun = dto.dryRun !== false;

    if (dryRun || parsed.validRows.length === 0) {
      return {
        dryRun,
        validCount: parsed.validRows.length,
        errorCount: parsed.errors.length,
        importedCount: 0,
        preview: parsed.validRows.slice(0, 50),
        errors: parsed.errors,
      };
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const results: Array<{ id: string; sku: string; name: string }> = [];
      for (const row of parsed.validRows) {
        const product = await tx.product.create({
          data: {
            businessId,
            name: row.name,
            sku: row.sku,
            barcode: row.barcode,
            unit: row.unit,
            defaultPurchaseCost: new Prisma.Decimal(row.defaultPurchaseCost),
            sellingPrice: new Prisma.Decimal(row.sellingPrice),
            minStockLevel: new Prisma.Decimal(row.minStockLevel),
            trackInventory: true,
            isTaxable: true,
            status: 'ACTIVE',
          },
          select: { id: true, sku: true, name: true },
        });
        results.push(product);
      }
      return results;
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'PRODUCTS_CSV_IMPORTED',
      entityType: 'product',
      afterJson: { importedCount: created.length, errorCount: parsed.errors.length },
    });

    return {
      dryRun: false,
      validCount: parsed.validRows.length,
      errorCount: parsed.errors.length,
      importedCount: created.length,
      preview: created.slice(0, 50),
      errors: parsed.errors,
    };
  }
}

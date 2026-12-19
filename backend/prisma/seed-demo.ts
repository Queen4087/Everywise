import { Prisma, PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { AuditService } from '../src/common/audit/audit.service';
import { PrismaService } from '../src/common/database/prisma.service';
import { AccountingEngineService } from '../src/modules/accounting/accounting-engine.service';
import { FinanceBootstrapService } from '../src/modules/cash-flow/finance-bootstrap.service';
import { CommerceService } from '../src/modules/commerce/commerce.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { buildJournalLinesForTransaction } from '../src/modules/transactions/transaction-posting.utils';
import { seedRbacBaseline } from './seed';

/**
 * Idempotent 6-month seed script for the demo business: "Dire Dawa General Store".
 * Posts all capital, purchases, FIFO sales, credit invoices, inter-branch transfers,
 * payments, and operating expenses through the exact same double-entry & FIFO engines.
 */
async function seedDemoBusiness() {
  const prisma = new PrismaClient() as unknown as PrismaService;
  const auditService = new AuditService(prisma);
  const accountingEngine = new AccountingEngineService();
  const financeBootstrap = new FinanceBootstrapService();
  const inventoryService = new InventoryService(prisma, accountingEngine, auditService);
  const commerceService = new CommerceService(prisma, accountingEngine, inventoryService, auditService);

  try {
    await seedRbacBaseline(prisma);

    const existingDemo = await prisma.business.findFirst({
      where: { isDemo: true, name: 'Dire Dawa General Store' },
    });
    if (existingDemo) {
      console.log('Demo business "Dire Dawa General Store" already seeded. Skipping.');
      return;
    }

    const demoEmail = 'owner@diredawa-demo.et';
    let owner = await prisma.user.findUnique({ where: { email: demoEmail } });
    if (!owner) {
      const passwordHash = await argon2.hash('EverwiseDemo2026!', {
        type: argon2.argon2id,
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
      });
      owner = await prisma.user.create({
        data: {
          email: demoEmail,
          fullName: 'Amina Hassan',
          phone: '+251915000111',
          passwordHash,
          preferredLocale: 'en',
        },
      });
    }

    const ownerRole = await prisma.role.findFirstOrThrow({
      where: { businessId: null, code: 'OWNER', isSystem: true },
    });

    const setup = await prisma.$transaction(async (tx) => {
      const business = await tx.business.create({
        data: {
          name: 'Dire Dawa General Store',
          businessType: 'Retail Shop',
          countryCode: 'ET',
          baseCurrency: 'ETB',
          timezone: 'Africa/Addis_Ababa',
          fiscalYearStartMonth: 7,
          isDemo: true,
          onboardingCompleted: true,
        },
      });

      await tx.businessSettings.create({
        data: { businessId: business.id, defaultLocale: 'en', calendarDisplay: 'ETHIOPIAN_DUAL' },
      });

      const hq = await tx.branch.create({
        data: {
          businessId: business.id,
          code: 'HQ',
          name: 'Kezira Main Branch',
          city: 'Dire Dawa',
          region: 'Dire Dawa',
          isHeadquarters: true,
        },
      });
      const sabian = await tx.branch.create({
        data: {
          businessId: business.id,
          code: 'SAB',
          name: 'Sabian Branch',
          city: 'Dire Dawa',
          region: 'Dire Dawa',
          isHeadquarters: false,
        },
      });

      await tx.businessMember.create({
        data: {
          businessId: business.id,
          userId: owner!.id,
          roleId: ownerRole.id,
          allBranches: true,
        },
      });

      await accountingEngine.seedDefaultChartOfAccounts(tx, business.id);
      await accountingEngine.generateFiscalYearPeriods(tx, business.id, 7, 2026);
      await financeBootstrap.seedBusinessFinanceDefaults(tx, business.id, 'ETB');

      return { business, hq, sabian };
    });

    const ctx = {
      businessId: setup.business.id,
      memberId: 'seed',
      roleCode: 'OWNER',
      permissions: new Set<string>(['*']),
      allBranches: true,
      allowedBranchIds: [setup.hq.id, setup.sabian.id],
    };

    const finAccts = await prisma.financialAccount.findMany({
      where: { businessId: ctx.businessId },
    });
    const cashAcct = finAccts.find((a) => a.name === 'Main Cash Register')!;
    const bankAcct = finAccts.find((a) => a.name === 'Commercial Bank Account')!;
    const telebirrAcct = finAccts.find((a) => a.name === 'Telebirr Business Wallet')!;

    const sysAccts = await prisma.account.findMany({
      where: { businessId: ctx.businessId, isSystem: true },
    });
    const sysMap = Object.fromEntries(sysAccts.map((a) => [a.code, a.id]));

    // Seed Owner Capital Injection (ETB 500,000) in July 2026
    await prisma.$transaction((tx) =>
      accountingEngine.createJournalEntryInTx(tx, {
        businessId: ctx.businessId,
        branchId: setup.hq.id,
        entryDate: '2026-07-01',
        description: 'Initial owner capital contribution',
        sourceType: 'OPENING_BALANCE',
        postImmediately: true,
        createdByUserId: owner!.id,
        lines: buildJournalLinesForTransaction({
          txType: 'CAPITAL_CONTRIBUTION',
          branchId: setup.hq.id,
          amount: '500000.0000',
          description: 'Initial owner capital contribution',
          sourceGlAccountId: bankAcct.glAccountId,
          systemAccountIdsByCode: sysMap,
        }),
      }),
    );

    // Categories, Customers, Suppliers
    const catGrains = await inventoryService.createCategory(ctx.businessId, { name: 'Grains & Staples' });
    const catBeverages = await inventoryService.createCategory(ctx.businessId, { name: 'Beverages & Oil' });

    const sup1 = await commerceService.createSupplier(ctx.businessId, {
      code: 'SUP-001',
      name: 'Eastern Agro Wholesale',
      phone: '+251915200100',
      paymentTermsDays: 30,
    });
    const sup2 = await commerceService.createSupplier(ctx.businessId, {
      code: 'SUP-002',
      name: 'Harar Coffee Cooperative',
      phone: '+251915200200',
      paymentTermsDays: 15,
    });

    const cust1 = await commerceService.createCustomer(ctx.businessId, {
      code: 'CUST-001',
      name: 'Sabian Hotel & Restaurant',
      phone: '+251915300100',
      creditLimit: '120000.0000',
      paymentTermsDays: 30,
    });
    const cust2 = await commerceService.createCustomer(ctx.businessId, {
      code: 'CUST-002',
      name: 'Kezira Cafe',
      phone: '+251915300200',
      creditLimit: '60000.0000',
      paymentTermsDays: 15,
    });

    // Core Products
    const teff = await inventoryService.createProduct(ctx.businessId, owner!.id, {
      name: 'White Teff 50kg',
      sku: 'TEFF-50',
      categoryId: catGrains.id,
      unit: 'bag',
      defaultPurchaseCost: '4100.000000',
      sellingPrice: '4850.0000',
      minStockLevel: '5',
      defaultSupplierId: sup1.id,
    });
    const oil = await inventoryService.createProduct(ctx.businessId, owner!.id, {
      name: 'Cooking Oil 5L',
      sku: 'OIL-5L',
      categoryId: catBeverages.id,
      unit: 'bottle',
      defaultPurchaseCost: '920.000000',
      sellingPrice: '1150.0000',
      minStockLevel: '10',
      defaultSupplierId: sup1.id,
    });
    const coffee = await inventoryService.createProduct(ctx.businessId, owner!.id, {
      name: 'Harar Roasted Coffee 1kg',
      sku: 'COF-1KG',
      categoryId: catBeverages.id,
      unit: 'kg',
      defaultPurchaseCost: '580.000000',
      sellingPrice: '790.0000',
      minStockLevel: '8',
      defaultSupplierId: sup2.id,
    });
    const sugar = await inventoryService.createProduct(ctx.businessId, owner!.id, {
      name: 'Refined Sugar 25kg',
      sku: 'SUG-25',
      categoryId: catGrains.id,
      unit: 'bag',
      defaultPurchaseCost: '2200.000000',
      sellingPrice: '2650.0000',
      minStockLevel: '4',
      defaultSupplierId: sup1.id,
    });

    // 6 months (Jul 2026 - Dec 2026) with varying unit costs to demonstrate FIFO layers!
    const months = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
    for (let i = 0; i < months.length; i++) {
      const m = months[i];
      const teffCost = (4100 + i * 80).toFixed(6);
      const oilCost = (920 + i * 25).toFixed(6);

      await commerceService.createPurchase(ctx, owner!.id, {
        branchId: setup.hq.id,
        purchaseDate: `${m}-03`,
        supplierId: sup1.id,
        paymentType: i % 2 === 0 ? 'CASH' : 'CREDIT',
        financialAccountId: bankAcct.id,
        items: [
          { productId: teff.id, quantity: '15', unitCost: teffCost },
          { productId: oil.id, quantity: '40', unitCost: oilCost },
          { productId: sugar.id, quantity: '12', unitCost: '2200.000000' },
        ],
      });

      await commerceService.createPurchase(ctx, owner!.id, {
        branchId: setup.hq.id,
        purchaseDate: `${m}-05`,
        supplierId: sup2.id,
        paymentType: 'CASH',
        financialAccountId: bankAcct.id,
        items: [{ productId: coffee.id, quantity: '25', unitCost: (580 + i * 15).toFixed(6) }],
      });

      // Cash + Telebirr sales
      await commerceService.createSale(ctx, owner!.id, {
        branchId: setup.hq.id,
        saleDate: `${m}-12`,
        paymentType: 'CASH',
        financialAccountId: i % 2 === 0 ? telebirrAcct.id : cashAcct.id,
        items: [
          { productId: teff.id, quantity: '8', unitPrice: '4850.0000' },
          { productId: oil.id, quantity: '22', unitPrice: '1150.0000' },
          { productId: coffee.id, quantity: '14', unitPrice: '790.0000' },
        ],
      });

      // Credit sale (stays in AR!)
      await commerceService.createSale(ctx, owner!.id, {
        branchId: setup.hq.id,
        saleDate: `${m}-16`,
        customerId: i % 2 === 0 ? cust1.id : cust2.id,
        paymentType: 'CREDIT',
        items: [
          { productId: teff.id, quantity: '4', unitPrice: '4850.0000' },
          { productId: sugar.id, quantity: '6', unitPrice: '2650.0000' },
        ],
      });

      // Inter-branch transfer HQ -> SAB (consolidated 1400 nets to 0!)
      await inventoryService.createTransfer(ctx, owner!.id, {
        fromBranchId: setup.hq.id,
        toBranchId: setup.sabian.id,
        transferDate: `${m}-10`,
        notes: 'Monthly Sabian branch replenishment',
        items: [
          { productId: oil.id, quantity: '8' },
          { productId: coffee.id, quantity: '5' },
        ],
      });

      // Operating expenses (Rent + Utilities)
      await prisma.$transaction((tx) =>
        accountingEngine.createJournalEntryInTx(tx, {
          businessId: ctx.businessId,
          branchId: setup.hq.id,
          entryDate: `${m}-18`,
          description: `Monthly rent and utilities (${m})`,
          sourceType: 'TRANSACTION',
          postImmediately: true,
          createdByUserId: owner!.id,
          lines: [
            { accountId: sysMap['6010'], branchId: setup.hq.id, debitAmount: '18000.0000', creditAmount: '0.0000' },
            { accountId: sysMap['6030'], branchId: setup.hq.id, debitAmount: '3500.0000', creditAmount: '0.0000' },
            { accountId: bankAcct.glAccountId, branchId: setup.hq.id, debitAmount: '0.0000', creditAmount: '21500.0000' },
          ],
        }),
      );
    }

    console.log(
      'Seeded "Dire Dawa General Store" (6 months, 2 branches, FIFO inventory, AR/AP). Demo login: owner@diredawa-demo.et',
    );
  } finally {
    await prisma.$disconnect();
  }
}

void seedDemoBusiness();

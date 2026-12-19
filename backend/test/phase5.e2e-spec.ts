import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/database/prisma.service';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';

describe('Phase 5 FIFO Inventory, Sales, Purchases, Inter-Branch Transfers & AR/AP (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const uniqueSuffix = Date.now().toString();
  const ownerEmail = `p5-owner.${uniqueSuffix}@everwise-test.et`;
  let businessId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    prisma = app.get(PrismaService);
  }, 30000);

  afterAll(async () => {
    if (businessId) {
      await prisma.sale.deleteMany({ where: { businessId } });
      await prisma.purchase.deleteMany({ where: { businessId } });
      await prisma.inventoryMovement.deleteMany({ where: { businessId } });
      await prisma.stockAdjustment.deleteMany({ where: { businessId } });
      await prisma.stockTransfer.deleteMany({ where: { businessId } });
      await prisma.customerPayment.deleteMany({ where: { businessId } });
      await prisma.supplierPayment.deleteMany({ where: { businessId } });
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "journal_entry_lines" DISABLE TRIGGER trg_journal_entry_lines_immutability`,
      );
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "journal_entries" DISABLE TRIGGER trg_journal_entries_immutability`,
      );
      try {
        await prisma.journalEntryLine.deleteMany({ where: { journalEntry: { businessId } } });
        await prisma.journalEntry.deleteMany({ where: { businessId } });
      } finally {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "journal_entries" ENABLE TRIGGER trg_journal_entries_immutability`,
        );
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "journal_entry_lines" ENABLE TRIGGER trg_journal_entry_lines_immutability`,
        );
      }
      await prisma.business.deleteMany({ where: { id: businessId } });
    }
    await prisma.user.deleteMany({ where: { email: ownerEmail } });
    await app.close();
  });

  it('verifies FIFO COGS across lots, credit sale staying in AR, customer payment, and inter-branch clearing = 0', async () => {
    const server = app.getHttpServer();
    const today = new Date().toISOString().slice(0, 10);

    const reg = await request(server)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Bekele Desta', email: ownerEmail, password: 'EverwisePhase5Test!' })
      .expect(201);
    const token = reg.body.accessToken as string;

    const biz = await request(server)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Dire Dawa FIFO Test', businessType: 'Retail Shop', city: 'Dire Dawa' })
      .expect(201);
    businessId = biz.body.business.id as string;
    const hqId = biz.body.hqBranch.id as string;

    const br2 = await request(server)
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .send({ code: 'SAB', name: 'Sabian Branch', city: 'Dire Dawa' })
      .expect(201);
    const sabId = br2.body.id as string;

    const finAccts = await request(server)
      .get('/api/v1/cash-flow/accounts')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .expect(200);
    const cashAcct = (finAccts.body as Array<{ id: string; name: string }>).find((a) => a.name === 'Main Cash Register')!.id;

    // 1. Create Product, Customer & Supplier
    const prod = await request(server)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .send({ name: 'Cooking Oil 5L', sku: 'OIL-5L', unit: 'bottle', sellingPrice: '150.00' })
      .expect(201);
    const productId = prod.body.id as string;

    const cust = await request(server)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .send({ code: 'C-01', name: 'Sabian Cafe', paymentTermsDays: 30 })
      .expect(201);
    const customerId = cust.body.id as string;

    const sup = await request(server)
      .post('/api/v1/suppliers')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .send({ code: 'S-01', name: 'Adama Oils', paymentTermsDays: 30 })
      .expect(201);
    const supplierId = sup.body.id as string;

    // 2. Receive 2 FIFO Purchase Lots: 10 @ 50.00, then 20 @ 65.00
    await request(server)
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: hqId,
        purchaseDate: today,
        supplierId,
        paymentType: 'CREDIT',
        items: [{ productId, quantity: '10', unitCost: '50.000000' }],
      })
      .expect(201);

    await request(server)
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: hqId,
        purchaseDate: today,
        supplierId,
        paymentType: 'CREDIT',
        items: [{ productId, quantity: '20', unitCost: '65.000000' }],
      })
      .expect(201);

    // 3. Unpaid CREDIT sale of 15 units @ 150.00 = 2,250.00
    //    FIFO COGS MUST be: 10*50 + 5*65 = 825.0000!
    //    Cash MUST remain 0.0000, AR MUST be 2,250.0000!
    const saleRes = await request(server)
      .post('/api/v1/sales')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: hqId,
        saleDate: today,
        customerId,
        paymentType: 'CREDIT',
        items: [{ productId, quantity: '15', unitPrice: '150.0000' }],
      })
      .expect(201);

    expect(saleRes.body.totalAmount).toBe('2250.0000');
    expect(saleRes.body.totalCogs).toBe('825.0000');
    expect(saleRes.body.grossProfit).toBe('1425.0000');

    const dashAfterCredit = await request(server)
      .get('/api/v1/dashboard/overview')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .expect(200);
    expect(dashAfterCredit.body.kpis.cashBalance).toBe('0.0000');
    expect(dashAfterCredit.body.kpis.receivablesBalance).toBe('2250.0000');

    // 4. Negative stock sale MUST be blocked (only 15 remaining)
    await request(server)
      .post('/api/v1/sales')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: hqId,
        saleDate: today,
        paymentType: 'CASH',
        financialAccountId: cashAcct,
        items: [{ productId, quantity: '16' }],
      })
      .expect(422);

    // 5. Inter-branch transfer HQ -> SAB (5 units @ remaining cost 65 = 325.00)
    const trfRes = await request(server)
      .post('/api/v1/inventory/transfers')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .set('Idempotency-Key', randomUUID())
      .send({
        fromBranchId: hqId,
        toBranchId: sabId,
        transferDate: today,
        items: [{ productId, quantity: '5' }],
      })
      .expect(201);
    expect(trfRes.body.totalCost).toBe('325.0000');

    // Consolidated trial balance MUST have 1400 Inter-Branch Clearing === 0.0000!
    const tb = await request(server)
      .get('/api/v1/accounting/trial-balance')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .expect(200);
    expect(tb.body.isBalanced).toBe(true);
    expect(tb.body.interBranchClearingBalance).toBe('0.0000');
    expect(tb.body.interBranchBalanced).toBe(true);

    // 6. AR Aging & Customer payment (does NOT double-count revenue!)
    const aging = await request(server)
      .get('/api/v1/invoices/aging')
      .query({ invoiceType: 'RECEIVABLE' })
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .expect(200);
    expect(aging.body.totalBalanceDue).toBe('2250.0000');
    const invoiceId = aging.body.invoices[0].id as string;

    await request(server)
      .post(`/api/v1/customers/${customerId}/payments`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: hqId,
        invoiceId,
        paymentDate: today,
        amount: '1000.0000',
        financialAccountId: cashAcct,
      })
      .expect(201);

    const dashAfterPay = await request(server)
      .get('/api/v1/dashboard/overview')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .expect(200);
    expect(dashAfterPay.body.kpis.cashBalance).toBe('1000.0000');
    expect(dashAfterPay.body.kpis.receivablesBalance).toBe('1250.0000');
    expect(dashAfterPay.body.kpis.netRevenue).toBe('2250.0000');
  }, 60000);
});

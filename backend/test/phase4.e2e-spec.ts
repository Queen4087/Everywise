import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/database/prisma.service';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';

describe('Phase 4 Transactions, Cash Flow, Statements, Exports & Live Dashboard (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const uniqueSuffix = Date.now().toString();
  const ownerEmail = `p4-owner.${uniqueSuffix}@everwise-test.et`;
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
      await prisma.financialTransaction.deleteMany({ where: { businessId } });
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "journal_entry_lines" DISABLE TRIGGER trg_journal_entry_lines_immutability`,
      );
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "journal_entries" DISABLE TRIGGER trg_journal_entries_immutability`,
      );
      try {
        await prisma.journalEntryLine.deleteMany({
          where: { journalEntry: { businessId } },
        });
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

  it('posts all 9 transaction types, verifies dashboard & statements tie to GL, and exports CSV/XLSX/PDF', async () => {
    const server = app.getHttpServer();
    const today = new Date().toISOString().slice(0, 10);

    const reg = await request(server)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Hanna Tadesse', email: ownerEmail, password: 'EverwisePhase4Test!' })
      .expect(201);
    const token = reg.body.accessToken as string;

    const biz = await request(server)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Addis Corner Mart',
        businessType: 'Retail Shop',
        city: 'Addis Ababa',
        taxPreset: 'VAT_15',
      })
      .expect(201);
    businessId = biz.body.business.id as string;
    const hqId = biz.body.hqBranch.id as string;

    // 1. Default financial accounts & categories auto-seeded
    const finAcctsRes = await request(server)
      .get('/api/v1/cash-flow/accounts')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .expect(200);
    const finAccts = finAcctsRes.body as Array<{ id: string; name: string }>;
    const cashAcct = finAccts.find((a) => a.name === 'Main Cash Register')!.id;
    const bankAcct = finAccts.find((a) => a.name === 'Commercial Bank Account')!.id;
    const telebirrAcct = finAccts.find((a) => a.name === 'Telebirr Business Wallet')!.id;

    const postTx = async (payload: Record<string, unknown>, idemKey = randomUUID()) =>
      request(server)
        .post('/api/v1/transactions')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Business-Id', businessId)
        .set('Idempotency-Key', idemKey)
        .send({ branchId: hqId, txDate: today, postImmediately: true, ...payload })
        .expect(201);

    // 2. Post key transaction types
    await postTx({
      txType: 'CAPITAL_CONTRIBUTION',
      amount: '200000.0000',
      description: 'Owner initial capital',
      financialAccountId: bankAcct,
    });
    await postTx({
      txType: 'LOAN_RECEIVED',
      amount: '100000.0000',
      description: 'CBE SME working capital loan',
      financialAccountId: bankAcct,
    });
    const incomeKey = randomUUID();
    const incomePayload = {
      txType: 'INCOME',
      amount: '11500.0000',
      taxAmount: '1500.0000',
      description: 'Daily sales via Telebirr',
      financialAccountId: telebirrAcct,
    };
    const inc1 = await postTx(incomePayload, incomeKey);
    const incReplay = await postTx(incomePayload, incomeKey);
    expect(incReplay.headers['x-idempotent-replay']).toBe('true');
    expect(incReplay.body.id).toBe(inc1.body.id);

    await postTx({
      txType: 'EXPENSE',
      amount: '2300.0000',
      taxAmount: '300.0000',
      description: 'Packaging and supplies',
      financialAccountId: cashAcct,
    });
    await postTx({
      txType: 'OWNER_WITHDRAWAL',
      amount: '15000.0000',
      description: 'Owner cash drawing',
      financialAccountId: bankAcct,
    });
    await postTx({
      txType: 'LOAN_REPAYMENT',
      amount: '11200.0000',
      interestAmount: '1200.0000',
      description: 'Installment #1',
      financialAccountId: bankAcct,
    });
    await postTx({
      txType: 'ASSET_PURCHASE',
      amount: '20000.0000',
      description: 'Display shelving',
      financialAccountId: bankAcct,
    });
    await postTx({
      txType: 'LIABILITY_SETTLEMENT',
      amount: '1000.0000',
      description: 'Settle accrued expense',
      financialAccountId: bankAcct,
    });

    // Transfer Telebirr -> Bank via dedicated endpoint
    await request(server)
      .post('/api/v1/cash-flow/transfers')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: hqId,
        fromFinancialAccountId: telebirrAcct,
        toFinancialAccountId: bankAcct,
        txDate: today,
        amount: '5000.0000',
        description: 'Telebirr settlement to CBE',
      })
      .expect(201);

    // 3. Verify Dashboard Overview & Statements tie 100% to GL
    const [dashRes, isRes, bsRes, cfRes, taxRes] = await Promise.all([
      request(server)
        .get('/api/v1/dashboard/overview')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Business-Id', businessId)
        .expect(200),
      request(server)
        .get('/api/v1/reports/income-statement')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Business-Id', businessId)
        .expect(200),
      request(server)
        .get('/api/v1/reports/balance-sheet')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Business-Id', businessId)
        .expect(200),
      request(server)
        .get('/api/v1/reports/cash-flow-statement')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Business-Id', businessId)
        .expect(200),
      request(server)
        .get('/api/v1/reports/tax-summary')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Business-Id', businessId)
        .expect(200),
    ]);

    // Net Revenue = 10,000 (excl. 1,500 VAT). Capital (200k), Loan (100k), Transfer (5k) excluded!
    expect(isRes.body.totals.netRevenue).toBe('10000.0000');
    expect(isRes.body.totals.operatingExpenses).toBe('2000.0000');
    expect(isRes.body.totals.otherExpenses).toBe('1200.0000');
    expect(isRes.body.totals.netProfit).toBe('6800.0000');

    expect(dashRes.body.kpis.netRevenue).toBe(isRes.body.totals.netRevenue);
    expect(dashRes.body.kpis.netProfit).toBe(isRes.body.totals.netProfit);
    expect(bsRes.body.totals.isBalanced).toBe(true);
    expect(cfRes.body.closingCash).toBe(dashRes.body.kpis.totalLiquidCash);
    expect(taxRes.body.outputVatPayable).toBe('1500.0000');
    expect(taxRes.body.inputVatReceivable).toBe('300.0000');
    expect(taxRes.body.netVatPayable).toBe('1200.0000');

    // 4. Reconciliation flow
    const reconRes = await request(server)
      .post('/api/v1/cash-flow/reconciliations')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .send({
        financialAccountId: telebirrAcct,
        statementDate: today,
        statementClosingBalance: '6500.0000',
      })
      .expect(201);
    expect(reconRes.body.difference).toBe('0.0000');

    await request(server)
      .post(`/api/v1/cash-flow/reconciliations/${reconRes.body.id}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .expect(201);

    // 5. Verify CSV, XLSX, and PDF exports
    const csvRes = await request(server)
      .post('/api/v1/reports/export')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .send({ reportType: 'INCOME_STATEMENT', format: 'CSV' })
      .expect(201);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('6800.0000');

    const xlsxRes = await request(server)
      .post('/api/v1/reports/export')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .send({ reportType: 'BALANCE_SHEET', format: 'XLSX' })
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(201);
    expect((xlsxRes.body as Buffer).subarray(0, 2).toString('ascii')).toBe('PK');

    const pdfRes = await request(server)
      .post('/api/v1/reports/export')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Business-Id', businessId)
      .send({ reportType: 'CASH_FLOW', format: 'PDF' })
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(201);
    expect((pdfRes.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  }, 60000);
});

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/database/prisma.service';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';

describe('Phase 3 Double-Entry Accounting Engine (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const uniqueSuffix = Date.now().toString();
  const ownerAEmail = `p3-owner-a.${uniqueSuffix}@everwise-test.et`;
  const ownerBEmail = `p3-owner-b.${uniqueSuffix}@everwise-test.et`;
  const managerEmail = `p3-manager.${uniqueSuffix}@everwise-test.et`;
  const cashierEmail = `p3-cashier.${uniqueSuffix}@everwise-test.et`;

  let businessAId = '';
  let businessBId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    prisma = app.get(PrismaService);
  }, 30000);

  afterAll(async () => {
    const businessIds = [businessAId, businessBId].filter(Boolean);
    if (businessIds.length > 0) {
      // Test cleanup disables immutability triggers solely inside teardown to remove synthetic test fixtures
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "journal_entry_lines" DISABLE TRIGGER trg_journal_entry_lines_immutability`,
      );
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "journal_entries" DISABLE TRIGGER trg_journal_entries_immutability`,
      );
      try {
        await prisma.journalEntryLine.deleteMany({
          where: { journalEntry: { businessId: { in: businessIds } } },
        });
        await prisma.journalEntry.deleteMany({
          where: { businessId: { in: businessIds } },
        });
      } finally {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "journal_entries" ENABLE TRIGGER trg_journal_entries_immutability`,
        );
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "journal_entry_lines" ENABLE TRIGGER trg_journal_entry_lines_immutability`,
        );
      }
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    }
    await prisma.user.deleteMany({
      where: { email: { in: [ownerAEmail, ownerBEmail, managerEmail, cashierEmail] } },
    });
    await app.close();
  });

  async function register(fullName: string, email: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName, email, password: 'EverwisePhase3Test!' })
      .expect(201);
    return res.body.accessToken as string;
  }

  it('enforces CoA seeding, double-entry postings, reversals, immutability triggers, period locks, idempotency, and RBAC', async () => {
    const server = app.getHttpServer();

    const ownerAToken = await register('Selamawit Bekele', ownerAEmail);
    const ownerBToken = await register('Dawit Tesfaye', ownerBEmail);
    const managerToken = await register('Yonas Girma', managerEmail);
    const cashierToken = await register('Meron Alemu', cashierEmail);

    // 1. Create Business A (fiscal year starts July = 7, defaults to ETB)
    const bizARes = await request(server)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        name: 'Dire Dawa General Store',
        businessType: 'Retail Shop',
        city: 'Dire Dawa',
        fiscalYearStartMonth: 7,
        taxPreset: 'VAT_15',
      })
      .expect(201);

    businessAId = bizARes.body.business.id as string;
    const hqBranchId = bizARes.body.hqBranch.id as string;

    const bizBRes = await request(server)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({
        name: 'Harar Spice Trading',
        businessType: 'Wholesale',
        city: 'Harar',
      })
      .expect(201);
    businessBId = bizBRes.body.business.id as string;

    // 2. Assert 30 default Ethiopian SME CoA accounts & 12 monthly periods created automatically
    const accountsRes = await request(server)
      .get('/api/v1/accounting/accounts')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .expect(200);

    const accounts = accountsRes.body as Array<{ id: string; code: string; name: string }>;
    expect(accounts).toHaveLength(30);
    const byCode = new Map(accounts.map((a) => [a.code, a.id]));
    expect(byCode.get('1010')).toBeDefined();
    expect(byCode.get('1030')).toBeDefined();
    expect(byCode.get('4010')).toBeDefined();
    expect(byCode.get('5010')).toBeDefined();

    const periodsRes = await request(server)
      .get('/api/v1/accounting/periods')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .expect(200);

    expect(periodsRes.body).toHaveLength(12);
    const todayIso = new Date().toISOString().slice(0, 10);

    // 3. Reject unbalanced journal entry (off by ETB 0.0001)
    await request(server)
      .post('/api/v1/accounting/journal-entries')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: hqBranchId,
        entryDate: todayIso,
        description: 'Unbalanced test entry',
        postImmediately: true,
        lines: [
          { accountId: byCode.get('1010'), debitAmount: '1000.0000', creditAmount: '0' },
          { accountId: byCode.get('4010'), debitAmount: '0', creditAmount: '999.9999' },
        ],
      })
      .expect(422);

    // 4. Require Idempotency-Key when postImmediately is true
    await request(server)
      .post('/api/v1/accounting/journal-entries')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .send({
        branchId: hqBranchId,
        entryDate: todayIso,
        description: 'Missing idempotency key',
        postImmediately: true,
        lines: [
          { accountId: byCode.get('1010'), debitAmount: '100.0000', creditAmount: '0' },
          { accountId: byCode.get('4010'), debitAmount: '0', creditAmount: '100.0000' },
        ],
      })
      .expect(400);

    // 5. Post worked examples from ACCOUNTING_RULES.md
    const postEntry = async (
      description: string,
      lines: Array<{ accountId: string | undefined; debitAmount: string; creditAmount: string }>,
      idemKey = randomUUID(),
    ) => {
      const res = await request(server)
        .post('/api/v1/accounting/journal-entries')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Business-Id', businessAId)
        .set('Idempotency-Key', idemKey)
        .send({
          branchId: hqBranchId,
          entryDate: todayIso,
          description,
          postImmediately: true,
          lines,
        })
        .expect(201);
      return res;
    };

    // A: Cash Sale + FIFO COGS (Dr Cash 10,000 / Cr Sales 10,000; Dr COGS 6,200 / Cr Inventory 6,200)
    const saleKey = randomUUID();
    const salePayload = {
      description: 'Cash sale of goods with FIFO COGS',
      lines: [
        { accountId: byCode.get('1010'), debitAmount: '10000.0000', creditAmount: '0' },
        { accountId: byCode.get('4010'), debitAmount: '0', creditAmount: '10000.0000' },
        { accountId: byCode.get('5010'), debitAmount: '6200.0000', creditAmount: '0' },
        { accountId: byCode.get('1200'), debitAmount: '0', creditAmount: '6200.0000' },
      ],
    };
    const cashSale = await postEntry(salePayload.description, salePayload.lines, saleKey);
    const cashSaleId = cashSale.body.id as string;
    expect(cashSale.body.status).toBe('POSTED');
    expect(cashSale.body.totalDebit).toBe('16200.0000');

    // Replay same Idempotency-Key -> returns exact same entry without duplicate posting
    const replayRes = await postEntry(salePayload.description, salePayload.lines, saleKey);
    expect(replayRes.headers['x-idempotent-replay']).toBe('true');
    expect(replayRes.body.id).toBe(cashSaleId);

    // Same Idempotency-Key with DIFFERENT payload -> 409 Conflict
    await request(server)
      .post('/api/v1/accounting/journal-entries')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .set('Idempotency-Key', saleKey)
      .send({
        branchId: hqBranchId,
        entryDate: todayIso,
        description: 'Tampered payload',
        postImmediately: true,
        lines: [
          { accountId: byCode.get('1010'), debitAmount: '1.0000', creditAmount: '0' },
          { accountId: byCode.get('4010'), debitAmount: '0', creditAmount: '1.0000' },
        ],
      })
      .expect(409);

    // B: Credit Sale with 15% VAT (Dr AR 11,500 / Cr Sales 10,000 / Cr VAT 1,500) + Telebirr Receipt
    await postEntry('Credit sale 15% VAT', [
      { accountId: byCode.get('1100'), debitAmount: '11500.0000', creditAmount: '0' },
      { accountId: byCode.get('4010'), debitAmount: '0', creditAmount: '10000.0000' },
      { accountId: byCode.get('2100'), debitAmount: '0', creditAmount: '1500.0000' },
    ]);
    await postEntry('Telebirr payment receipt', [
      { accountId: byCode.get('1030'), debitAmount: '11500.0000', creditAmount: '0' },
      { accountId: byCode.get('1100'), debitAmount: '0', creditAmount: '11500.0000' },
    ]);

    // C: Rent Expense (ETB 2,000 cash)
    await postEntry('Monthly shop rent', [
      { accountId: byCode.get('6010'), debitAmount: '2000.0000', creditAmount: '0' },
      { accountId: byCode.get('1010'), debitAmount: '0', creditAmount: '2000.0000' },
    ]);

    // D: Inventory Purchase on Credit with 15% VAT
    await postEntry('Inventory purchase on credit', [
      { accountId: byCode.get('1200'), debitAmount: '50000.0000', creditAmount: '0' },
      { accountId: byCode.get('1300'), debitAmount: '7500.0000', creditAmount: '0' },
      { accountId: byCode.get('2010'), debitAmount: '0', creditAmount: '57500.0000' },
    ]);

    // E: Non-P&L events: Bank Loan (100,000), Owner Capital (200,000), Owner Drawing (15,000)
    await postEntry('Bank loan received', [
      { accountId: byCode.get('1020'), debitAmount: '100000.0000', creditAmount: '0' },
      { accountId: byCode.get('2300'), debitAmount: '0', creditAmount: '100000.0000' },
    ]);
    await postEntry('Owner capital contribution', [
      { accountId: byCode.get('1020'), debitAmount: '200000.0000', creditAmount: '0' },
      { accountId: byCode.get('3010'), debitAmount: '0', creditAmount: '200000.0000' },
    ]);
    await postEntry('Owner cash withdrawal', [
      { accountId: byCode.get('3020'), debitAmount: '15000.0000', creditAmount: '0' },
      { accountId: byCode.get('1010'), debitAmount: '0', creditAmount: '15000.0000' },
    ]);

    // 6. Verify Trial Balance & Statement Foundation
    const tbRes = await request(server)
      .get('/api/v1/accounting/trial-balance')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .expect(200);

    expect(tbRes.body.isBalanced).toBe(true);
    expect(tbRes.body.difference).toBe('0.0000');
    expect(tbRes.body.totalDebits).toBe(tbRes.body.totalCredits);

    const stmtRes = await request(server)
      .get('/api/v1/accounting/statements/summary')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .expect(200);

    // Revenue MUST be 20,000 (cash 10k + credit 10k); loans (100k) and capital (200k) MUST NOT be revenue!
    expect(stmtRes.body.incomeStatement.netRevenue).toBe('20000.0000');
    expect(stmtRes.body.incomeStatement.cogs).toBe('6200.0000');
    expect(stmtRes.body.incomeStatement.grossProfit).toBe('13800.0000');
    // Operating Expenses MUST be 2,000 (rent); owner drawing (15k) MUST NOT be expense!
    expect(stmtRes.body.incomeStatement.operatingExpenses).toBe('2000.0000');
    expect(stmtRes.body.incomeStatement.netProfit).toBe('11800.0000');
    // Accounting Equation: Assets === Liabilities + Equity (including accumulated net profit)
    expect(stmtRes.body.balanceSheet.isBalanced).toBe(true);
    expect(stmtRes.body.balanceSheet.difference).toBe('0.0000');

    // 7. Verify General Ledger running balance on Accounts Receivable (11,500 Dr -> 11,500 Cr -> 0.0000)
    const arGl = await request(server)
      .get('/api/v1/accounting/general-ledger')
      .query({ accountId: byCode.get('1100') })
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .expect(200);

    expect(arGl.body.data).toHaveLength(2);
    expect(arGl.body.data[0].runningBalance).toBe('11500.0000');
    expect(arGl.body.data[1].runningBalance).toBe('0.0000');
    expect(arGl.body.closingBalance).toBe('0.0000');

    // 8. Verify PostgreSQL Immutability & Constraint Triggers directly
    await expect(
      prisma.$executeRaw`UPDATE journal_entries SET description = 'TAMPERED' WHERE id = ${cashSaleId}::uuid`,
    ).rejects.toThrow();

    await expect(
      prisma.$executeRaw`DELETE FROM journal_entries WHERE id = ${cashSaleId}::uuid`,
    ).rejects.toThrow();

    await expect(
      prisma.$executeRaw`DELETE FROM journal_entry_lines WHERE journal_entry_id = ${cashSaleId}::uuid`,
    ).rejects.toThrow();

    // Unbalanced POSTED journal via raw SQL must be rejected by deferred constraint trigger
    const targetPeriodId = (periodsRes.body as Array<{ id: string; startDate: string; endDate: string }>).find(
      (p) => p.startDate <= todayIso && p.endDate >= todayIso,
    )!.id;
    const ownerUser = await prisma.user.findUniqueOrThrow({ where: { email: ownerAEmail } });
    const badEntryId = randomUUID();
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          INSERT INTO journal_entries (id, business_id, branch_id, period_id, entry_number, entry_date, description, source_type, status, created_by_user_id, updated_at)
          VALUES (${badEntryId}::uuid, ${businessAId}::uuid, ${hqBranchId}::uuid, ${targetPeriodId}::uuid, 'JE-BAD-00001', ${todayIso}::date, 'Bad raw SQL entry', 'MANUAL', 'DRAFT', ${ownerUser.id}::uuid, NOW())
        `;
        await tx.$executeRaw`
          INSERT INTO journal_entry_lines (id, journal_entry_id, account_id, branch_id, line_number, debit_amount, credit_amount)
          VALUES
            (${randomUUID()}::uuid, ${badEntryId}::uuid, ${byCode.get('1010')!}::uuid, ${hqBranchId}::uuid, 1, 500.0000, 0.0000),
            (${randomUUID()}::uuid, ${badEntryId}::uuid, ${byCode.get('4010')!}::uuid, ${hqBranchId}::uuid, 2, 0.0000, 499.0000)
        `;
        await tx.$executeRaw`
          UPDATE journal_entries SET status = 'POSTED' WHERE id = ${badEntryId}::uuid
        `;
      }),
    ).rejects.toThrow();

    // CHECK constraint rejects dual-sided line
    const draftRes = await request(server)
      .post('/api/v1/accounting/journal-entries')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .send({
        branchId: hqBranchId,
        entryDate: todayIso,
        description: 'Draft entry for check test & deletion',
        postImmediately: false,
        lines: [
          { accountId: byCode.get('1010'), debitAmount: '50.00', creditAmount: '0' },
          { accountId: byCode.get('4010'), debitAmount: '0', creditAmount: '50.00' },
        ],
      })
      .expect(201);
    const draftId = draftRes.body.id as string;

    await expect(
      prisma.$executeRaw`
        INSERT INTO journal_entry_lines (id, journal_entry_id, account_id, branch_id, line_number, debit_amount, credit_amount)
        VALUES (${randomUUID()}::uuid, ${draftId}::uuid, ${byCode.get('1010')!}::uuid, ${hqBranchId}::uuid, 99, 10.0000, 10.0000)
      `,
    ).rejects.toThrow(Prisma.PrismaClientKnownRequestError);

    // Draft deletion succeeds
    await request(server)
      .delete(`/api/v1/accounting/journal-entries/${draftId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .expect(200);

    // 9. Verify atomic reversal & double-reversal block
    const revErrEntry = await postEntry('Erroneous utility expense', [
      { accountId: byCode.get('6030'), debitAmount: '750.0000', creditAmount: '0' },
      { accountId: byCode.get('1010'), debitAmount: '0', creditAmount: '750.0000' },
    ]);
    const errId = revErrEntry.body.id as string;

    const reversalRes = await request(server)
      .post(`/api/v1/accounting/journal-entries/${errId}/reverse`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .set('Idempotency-Key', randomUUID())
      .send({ reason: 'Entered twice by mistake' })
      .expect(201);

    expect(reversalRes.body.original.status).toBe('REVERSED');
    expect(reversalRes.body.reversal.status).toBe('POSTED');
    expect(reversalRes.body.reversal.reversesEntryId).toBe(errId);

    // Double reversal must be rejected
    await request(server)
      .post(`/api/v1/accounting/journal-entries/${errId}/reverse`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .set('Idempotency-Key', randomUUID())
      .send({ reason: 'Second reversal attempt' })
      .expect(422);

    // Utilities account (6030) net balance must be 0.0000 after reversal
    const utilGl = await request(server)
      .get('/api/v1/accounting/general-ledger')
      .query({ accountId: byCode.get('6030') })
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .expect(200);
    expect(utilGl.body.closingBalance).toBe('0.0000');

    // 10. Period close blocks posting; reopen restores posting
    await request(server)
      .post(`/api/v1/accounting/periods/${targetPeriodId}/close`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .expect(201);

    await request(server)
      .post('/api/v1/accounting/journal-entries')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: hqBranchId,
        entryDate: todayIso,
        description: 'Blocked by closed period',
        postImmediately: true,
        lines: [
          { accountId: byCode.get('1010'), debitAmount: '100.00', creditAmount: '0' },
          { accountId: byCode.get('4010'), debitAmount: '0', creditAmount: '100.00' },
        ],
      })
      .expect(422);

    await request(server)
      .post(`/api/v1/accounting/periods/${targetPeriodId}/reopen`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .send({ reason: 'Audit adjustment approved by owner' })
      .expect(201);

    // 11. RBAC & Multi-Tenant Isolation
    const rolesRes = await request(server)
      .get('/api/v1/team/roles')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .expect(200);
    const managerRole = (rolesRes.body as Array<{ id: string; code: string }>).find((r) => r.code === 'MANAGER')!;
    const cashierRole = (rolesRes.body as Array<{ id: string; code: string }>).find((r) => r.code === 'CASHIER')!;

    const inviteManager = await request(server)
      .post('/api/v1/invitations')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .send({ email: managerEmail, roleId: managerRole.id, allBranches: true })
      .expect(201);
    const mgrTokenParam = new URL(inviteManager.body.shareableInvitePath, 'http://localhost').searchParams.get('token');
    await request(server)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ token: mgrTokenParam })
      .expect(201);

    const inviteCashier = await request(server)
      .post('/api/v1/invitations')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Business-Id', businessAId)
      .send({ email: cashierEmail, roleId: cashierRole.id, allBranches: false, branchIds: [hqBranchId] })
      .expect(201);
    const cashTokenParam = new URL(inviteCashier.body.shareableInvitePath, 'http://localhost').searchParams.get('token');
    await request(server)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ token: cashTokenParam })
      .expect(201);

    // Manager can read Trial Balance (200) but CANNOT post journals (403)
    await request(server)
      .get('/api/v1/accounting/trial-balance')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('X-Business-Id', businessAId)
      .expect(200);

    await request(server)
      .post('/api/v1/accounting/journal-entries')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('X-Business-Id', businessAId)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: hqBranchId,
        entryDate: todayIso,
        description: 'Manager disallowed',
        postImmediately: true,
        lines: [
          { accountId: byCode.get('1010'), debitAmount: '10', creditAmount: '0' },
          { accountId: byCode.get('4010'), debitAmount: '0', creditAmount: '10' },
        ],
      })
      .expect(403);

    // Cashier CANNOT read CoA or Trial Balance (403)
    await request(server)
      .get('/api/v1/accounting/trial-balance')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('X-Business-Id', businessAId)
      .expect(403);

    // Cross-tenant isolation: Owner B cannot read Business A's Trial Balance (403)
    await request(server)
      .get('/api/v1/accounting/trial-balance')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Business-Id', businessAId)
      .expect(403);
  }, 60000);
});

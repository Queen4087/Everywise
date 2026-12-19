import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/database/prisma.service';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';

// Valid 1x1 transparent PNG (passes strict magic-byte inspection)
const MINIMAL_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

describe('Phases 6-9 Documents/OCR, AI Assistant, Forecasting/Anomalies & CSV Import (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const uniqueSuffix = Date.now().toString();
  const ownerAEmail = `p69-owner-a.${uniqueSuffix}@everwise-test.et`;
  const ownerBEmail = `p69-owner-b.${uniqueSuffix}@everwise-test.et`;
  let businessAId = '';
  let businessBId = '';
  const storageKeysToClean: string[] = [];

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
    const bizIds = [businessAId, businessBId].filter(Boolean);
    if (bizIds.length > 0) {
      await prisma.document.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.financialTransaction.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.anomalyAlert.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.forecast.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.businessInsight.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.aiConversation.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "journal_entry_lines" DISABLE TRIGGER trg_journal_entry_lines_immutability`,
      );
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "journal_entries" DISABLE TRIGGER trg_journal_entries_immutability`,
      );
      try {
        await prisma.journalEntryLine.deleteMany({
          where: { journalEntry: { businessId: { in: bizIds } } },
        });
        await prisma.journalEntry.deleteMany({ where: { businessId: { in: bizIds } } });
      } finally {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "journal_entries" ENABLE TRIGGER trg_journal_entries_immutability`,
        );
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "journal_entry_lines" ENABLE TRIGGER trg_journal_entry_lines_immutability`,
        );
      }
      await prisma.business.deleteMany({ where: { id: { in: bizIds } } });
    }
    await prisma.user.deleteMany({ where: { email: { in: [ownerAEmail, ownerBEmail] } } });

    const storageRoot = path.resolve(process.env.DOCUMENT_STORAGE_DIR || '.uploads');
    for (const key of storageKeysToClean) {
      await fs.unlink(path.resolve(storageRoot, key)).catch(() => undefined);
    }

    await app.close();
  });

  it('verifies magic-byte OCR upload/confirm, grounded AI answers, forecasting/anomaly scan, and CSV dryRun import', async () => {
    const server = app.getHttpServer();
    const today = new Date().toISOString().slice(0, 10);

    // Bootstrap Business A and Business B (for tenant isolation assertion)
    const regA = await request(server)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Hanna Tesfaye', email: ownerAEmail, password: 'EverwisePhase69Test!' })
      .expect(201);
    const tokenA = regA.body.accessToken as string;

    const bizA = await request(server)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Addis Smart Mart', businessType: 'Retail Shop', city: 'Addis Ababa' })
      .expect(201);
    businessAId = bizA.body.business.id as string;
    const branchAId = bizA.body.hqBranch.id as string;

    const regB = await request(server)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Other Owner', email: ownerBEmail, password: 'EverwisePhase69Test!' })
      .expect(201);
    const tokenB = regB.body.accessToken as string;

    const bizB = await request(server)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Other Business', businessType: 'Retail Shop', city: 'Hawassa' })
      .expect(201);
    businessBId = bizB.body.business.id as string;

    // Fetch financial accounts to fund capital and pay receipt expense
    const finAccts = await request(server)
      .get('/api/v1/cash-flow/accounts')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .expect(200);
    const cashAcct = (finAccts.body as Array<{ id: string; name: string }>).find(
      (a) => a.name === 'Main Cash Register',
    )!;

    // Post Opening Capital Contribution (ETB 50,000.0000) so Cash is positive
    await request(server)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: branchAId,
        txType: 'CAPITAL_CONTRIBUTION',
        txDate: today,
        amount: '50000.0000',
        description: 'Initial owner capital',
        financialAccountId: cashAcct.id,
        postImmediately: true,
      })
      .expect(201);

    // ---- Phase 6: Document upload, magic-byte check, duplicate detection & confirm ----
    await request(server)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .field('branchId', branchAId)
      .field('documentType', 'RECEIPT')
      .attach('file', Buffer.from('NOT A REAL PDF FILE'), 'spoofed.pdf')
      .expect(400);

    const doc1 = await request(server)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .field('branchId', branchAId)
      .field('documentType', 'RECEIPT')
      .attach('file', MINIMAL_PNG, 'receipt-1.png')
      .expect(201);
    expect(doc1.body.mimeType).toBe('image/png');
    storageKeysToClean.push(doc1.body.storageKey as string);

    // Second identical upload flags exact SHA-256 duplicate
    const doc2 = await request(server)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .field('branchId', branchAId)
      .field('documentType', 'RECEIPT')
      .attach('file', MINIMAL_PNG, 'receipt-dup.png')
      .expect(201);
    storageKeysToClean.push(doc2.body.storageKey as string);
    expect(doc2.body.extraction?.duplicateCandidateDocumentId ?? null).toBe(doc1.body.id);

    // Review/edit extraction and confirm into balanced Expense GL entry
    await request(server)
      .patch(`/api/v1/documents/${doc1.body.id}/extraction`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .send({
        merchantName: 'Bole Stationery',
        subtotal: '1000.0000',
        taxAmount: '150.0000',
        totalAmount: '1150.0000',
      })
      .expect(200);

    const confirmRes = await request(server)
      .post(`/api/v1/documents/${doc1.body.id}/confirm`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .set('Idempotency-Key', randomUUID())
      .send({
        financialAccountId: cashAcct.id,
        txDate: today,
        totalAmount: '1150.0000',
        taxAmount: '150.0000',
        description: 'Packaging & stationery supplies',
        counterpartyName: 'Bole Stationery',
      })
      .expect(201);
    expect(confirmRes.body.transaction).toBeDefined();
    expect(confirmRes.body.document.ocrStatus).toBe('POSTED');

    // Cross-tenant isolation: Business B cannot view Business A's document
    await request(server)
      .get(`/api/v1/documents/${doc1.body.id}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .set('X-Business-Id', businessAId)
      .expect(403);

    // ---- Phase 7: Grounded AI Assistant & Insights ----
    const overview = await request(server)
      .get('/api/v1/dashboard/overview')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .expect(200);
    // Cash = 50,000 - 1,150 = 48,850.0000
    expect(overview.body.kpis.cashBalance).toBe('48850.0000');

    const conv = await request(server)
      .post('/api/v1/ai/conversations')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .send({ title: 'Cash & Profit Check' })
      .expect(201);

    const aiReply = await request(server)
      .post(`/api/v1/ai/conversations/${conv.body.id}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .send({ message: 'What is my liquid cash balance and profit summary?' })
      .expect(201);

    expect(aiReply.body.message.content).toContain(overview.body.kpis.totalLiquidCash as string);
    expect(aiReply.body.citations.length).toBeGreaterThanOrEqual(2);

    await request(server)
      .post(`/api/v1/ai/messages/${aiReply.body.message.id}/feedback`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .send({ feedback: 'UP', note: 'Matches ledger exactly' })
      .expect(201);

    const insights = await request(server)
      .get('/api/v1/insights')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .expect(200);
    expect(Array.isArray(insights.body)).toBe(true);

    // ---- Phase 8: Forecasting & Anomaly Scan (graceful whether ai-service is up or down) ----
    const fcRes = await request(server)
      .post('/api/v1/forecasting/refresh')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .send({ forecastType: 'CASH_FLOW', horizonDays: 30, branchId: branchAId })
      .expect(201);
    expect(fcRes.body.forecastType).toBe('CASH_FLOW');
    expect(fcRes.body.modelVersion).toBeDefined();

    const scanRes = await request(server)
      .post('/api/v1/anomalies/scan')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .send({ zThreshold: 3.0 })
      .expect(201);
    expect(typeof scanRes.body.evaluated).toBe('number');
    expect(typeof scanRes.body.serviceOffline).toBe('boolean');

    // ---- Phase 9: Bulk CSV Product Import (dryRun -> commit) ----
    const csvPayload = [
      'name,sku,sellingPrice,defaultPurchaseCost,unit,minStockLevel',
      'Red Teff 50kg,RTEFF-50,4800,4150,bag,4',
      'Sunflower Oil 5L,SUN-5L,1350,1150,bottle,6',
      'Bad Row,BAD-01,notanumber,100,pcs,1',
    ].join('\n');

    const dryRun = await request(server)
      .post('/api/v1/products/import')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .send({ csvText: csvPayload, dryRun: true })
      .expect(201);
    expect(dryRun.body.dryRun).toBe(true);
    expect(dryRun.body.validCount).toBe(2);
    expect(dryRun.body.errorCount).toBe(1);
    expect(dryRun.body.importedCount).toBe(0);

    const committed = await request(server)
      .post('/api/v1/products/import')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .send({ csvText: csvPayload, dryRun: false })
      .expect(201);
    expect(committed.body.importedCount).toBe(2);

    const productsList = await request(server)
      .get('/api/v1/products')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Business-Id', businessAId)
      .expect(200);
    const skus = (productsList.body as Array<{ sku: string }>).map((p) => p.sku);
    expect(skus).toContain('RTEFF-50');
    expect(skus).toContain('SUN-5L');
  }, 30000);
});

/**
 * Everwise 15-Step End-to-End Acceptance Verification Harness
 * Executes the complete acceptance flow from docs/ROADMAP_AND_RISKS.md
 * against the live running backend + PostgreSQL + Redis + Python AI sidecar.
 *
 * Usage:
 *   API_URL=http://localhost:3001/api/v1 node scripts/verify-e2e-15-steps.mjs
 */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const API_URL = (process.env.API_URL || 'http://localhost:3001/api/v1').replace(/\/$/, '');
const TODAY = new Date().toISOString().slice(0, 10);
const MINIMAL_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

async function api(path, { method = 'GET', token, businessId, idempotencyKey, body, formData } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (businessId) headers['X-Business-Id'] = businessId;
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  if (!formData && body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: formData ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

function step(n, label) {
  console.log(`  [${String(n).padStart(2, '0')}/15] ${label}`);
}

async function main() {
  console.log(`Running Everwise 15-Step Acceptance Scenario against ${API_URL}`);
  const suffix = Date.now();
  const email = `accept15.${suffix}@everwise-test.et`;
  const password = 'EverwiseAccept15!Pass';

  // 1. Register Owner
  step(1, 'Register Owner account');
  const reg = await api('/auth/register', {
    method: 'POST',
    body: { fullName: 'Selamawit Bekele', email, password },
  });
  assert.equal(reg.status, 201, `register failed: ${JSON.stringify(reg.data)}`);
  const token = reg.data.accessToken;

  // 2. Create Business & verify HQ branch + CoA + Periods
  step(2, 'Create Business and verify default Chart of Accounts');
  const biz = await api('/businesses', {
    method: 'POST',
    token,
    body: { name: `Acceptance Mart ${suffix}`, businessType: 'Retail Shop', city: 'Addis Ababa', taxPreset: 'VAT_15' },
  });
  assert.equal(biz.status, 201, `business create failed: ${JSON.stringify(biz.data)}`);
  const businessId = biz.data.business.id;
  const hqBranchId = biz.data.hqBranch.id;

  const coa = await api('/accounting/accounts', { token, businessId });
  assert.equal(coa.status, 200);
  assert.ok(coa.data.length >= 15, 'expected default Ethiopian SME Chart of Accounts');

  // 3. Complete Onboarding (create second branch)
  step(3, 'Create second branch (Multi-branch setup)');
  const br2 = await api('/branches', {
    method: 'POST',
    token,
    businessId,
    body: { code: 'BOLE', name: 'Bole Branch', city: 'Addis Ababa' },
  });
  assert.equal(br2.status, 201);

  const finAcctsRes = await api('/cash-flow/accounts', { token, businessId });
  assert.equal(finAcctsRes.status, 200);
  const cashAcct = finAcctsRes.data.find((a) => a.name === 'Main Cash Register');
  const bankAcct = finAcctsRes.data.find((a) => a.name === 'Commercial Bank Account');
  assert.ok(cashAcct && bankAcct, 'expected default financial accounts');

  // 4. Post Opening Capital Balance
  step(4, 'Post Opening Capital Balance (ETB 100,000.0000)');
  const capRes = await api('/transactions', {
    method: 'POST',
    token,
    businessId,
    idempotencyKey: randomUUID(),
    body: {
      branchId: hqBranchId,
      txType: 'CAPITAL_CONTRIBUTION',
      txDate: TODAY,
      amount: '100000.0000',
      description: 'Opening capital contribution',
      financialAccountId: bankAcct.id,
      postImmediately: true,
    },
  });
  assert.equal(capRes.status, 201, `capital failed: ${JSON.stringify(capRes.data)}`);

  // 5. Add Products via CSV Import (dryRun -> commit)
  step(5, 'Bulk import products via CSV (dryRun -> commit)');
  const csvText = [
    'name,sku,sellingPrice,defaultPurchaseCost,unit,minStockLevel',
    'White Teff 50kg,TEFF-ACC,5000,4000,bag,2',
    'Cooking Oil 5L,OIL-ACC,1200,900,bottle,5',
  ].join('\n');
  const dryRun = await api('/products/import', {
    method: 'POST',
    token,
    businessId,
    body: { csvText, dryRun: true },
  });
  assert.equal(dryRun.status, 201);
  assert.equal(dryRun.data.validCount, 2);
  assert.equal(dryRun.data.importedCount, 0);

  const commitImport = await api('/products/import', {
    method: 'POST',
    token,
    businessId,
    body: { csvText, dryRun: false },
  });
  assert.equal(commitImport.status, 201);
  assert.equal(commitImport.data.importedCount, 2);
  const products = (await api('/products', { token, businessId })).data;
  const teff = products.find((p) => p.sku === 'TEFF-ACC');
  assert.ok(teff);

  // 6. Upload Purchase Receipt
  step(6, 'Upload receipt image (magic-byte verified)');
  const fd = new FormData();
  fd.append('branchId', hqBranchId);
  fd.append('documentType', 'RECEIPT');
  fd.append('file', new Blob([MINIMAL_PNG], { type: 'image/png' }), 'accept-receipt.png');
  const docUp = await api('/documents/upload', { method: 'POST', token, businessId, formData: fd });
  assert.equal(docUp.status, 201, `upload failed: ${JSON.stringify(docUp.data)}`);
  const docId = docUp.data.id;

  // 7. Review OCR extraction
  step(7, 'Review and edit OCR extraction fields');
  const patchDoc = await api(`/documents/${docId}/extraction`, {
    method: 'PATCH',
    token,
    businessId,
    body: { merchantName: 'Merkato Packaging', subtotal: '500.0000', taxAmount: '75.0000', totalAmount: '575.0000' },
  });
  assert.equal(patchDoc.status, 200);

  // 8. Confirm Receipt -> Balanced Expense GL entry
  step(8, 'Confirm receipt and post balanced Expense GL entry');
  const confirmDoc = await api(`/documents/${docId}/confirm`, {
    method: 'POST',
    token,
    businessId,
    idempotencyKey: randomUUID(),
    body: {
      financialAccountId: bankAcct.id,
      txDate: TODAY,
      totalAmount: '575.0000',
      taxAmount: '75.0000',
      description: 'Store packaging supplies',
      counterpartyName: 'Merkato Packaging',
    },
  });
  assert.equal(confirmDoc.status, 201, `confirm failed: ${JSON.stringify(confirmDoc.data)}`);
  assert.equal(confirmDoc.data.document.ocrStatus, 'POSTED');

  // 9. Record Purchase (FIFO layer)
  step(9, 'Record inventory purchase (creates FIFO cost layer)');
  const purchase = await api('/purchases', {
    method: 'POST',
    token,
    businessId,
    idempotencyKey: randomUUID(),
    body: {
      branchId: hqBranchId,
      purchaseDate: TODAY,
      paymentType: 'CASH',
      financialAccountId: bankAcct.id,
      items: [{ productId: teff.id, quantity: '10', unitCost: '4000.000000' }],
    },
  });
  assert.equal(purchase.status, 201, `purchase failed: ${JSON.stringify(purchase.data)}`);

  // 10. Record Cash Sale & Credit Sale
  step(10, 'Record Cash Sale (3 bags) and Credit Sale (2 bags -> AR)');
  const cust = await api('/customers', {
    method: 'POST',
    token,
    businessId,
    body: { code: 'C-ACC-1', name: 'Bole Cafe', phone: '+251911000222', creditLimit: '50000.0000' },
  });
  assert.equal(cust.status, 201);

  const cashSale = await api('/sales', {
    method: 'POST',
    token,
    businessId,
    idempotencyKey: randomUUID(),
    body: {
      branchId: hqBranchId,
      saleDate: TODAY,
      paymentType: 'CASH',
      financialAccountId: cashAcct.id,
      items: [{ productId: teff.id, quantity: '3', unitPrice: '5000.0000' }],
    },
  });
  assert.equal(cashSale.status, 201, `cash sale failed: ${JSON.stringify(cashSale.data)}`);

  const creditSale = await api('/sales', {
    method: 'POST',
    token,
    businessId,
    idempotencyKey: randomUUID(),
    body: {
      branchId: hqBranchId,
      saleDate: TODAY,
      customerId: cust.data.id,
      paymentType: 'CREDIT',
      items: [{ productId: teff.id, quantity: '2', unitPrice: '5000.0000' }],
    },
  });
  assert.equal(creditSale.status, 201, `credit sale failed: ${JSON.stringify(creditSale.data)}`);

  // 11. Verify FIFO Inventory & COGS
  step(11, 'Verify remaining FIFO inventory (5 bags = ETB 20,000.0000)');
  const balances = (await api('/inventory/balances', { token, businessId })).data;
  const teffBal = balances.find((b) => b.product.id === teff.id);
  assert.equal(Number(teffBal.quantityOnHand), 5);
  assert.equal(teffBal.totalValue, '20000.0000');

  // 12. Verify Trial Balance & Financial Statements
  step(12, 'Verify Trial Balance sum-to-zero and Balance Sheet balanced');
  const tb = await api('/accounting/trial-balance', { token, businessId });
  assert.equal(tb.status, 200);
  assert.equal(tb.data.isBalanced, true, `Trial balance unbalanced: ${JSON.stringify(tb.data)}`);

  // 13. Verify Dashboard KPIs match authoritative GL
  step(13, 'Verify Dashboard KPIs reconcile to GL (Rev 25k, COGS 20k, AR 10k)');
  const ov = await api('/dashboard/overview', { token, businessId });
  assert.equal(ov.status, 200);
  assert.equal(ov.data.kpis.netRevenue, '25000.0000');
  assert.equal(ov.data.kpis.cogs, '20000.0000');
  assert.equal(ov.data.kpis.receivablesBalance, '10000.0000');
  assert.equal(ov.data.kpis.isBalanceSheetBalanced, true);

  // 14. Ask Everwise AI & assert numbers equal authoritative ledger KPIs
  step(14, 'Ask Everwise AI and assert grounded figures equal ledger KPIs');
  const conv = await api('/ai/conversations', { method: 'POST', token, businessId, body: { title: 'Acceptance Check' } });
  assert.equal(conv.status, 201);
  const reply = await api(`/ai/conversations/${conv.data.id}/messages`, {
    method: 'POST',
    token,
    businessId,
    body: { message: 'What is my net revenue, liquid cash, and accounts receivable?' },
  });
  assert.equal(reply.status, 201);
  assert.ok(reply.data.message.content.includes(ov.data.kpis.netRevenue), 'AI reply missing netRevenue');
  assert.ok(reply.data.message.content.includes(ov.data.kpis.totalLiquidCash), 'AI reply missing totalLiquidCash');
  assert.ok(reply.data.message.content.includes(ov.data.kpis.receivablesBalance), 'AI reply missing receivablesBalance');

  // 15. Verify Forecasting, Replenishment & Live AI Sidecar Anomaly Scan
  step(15, 'Verify live Forecast, Replenishment & Anomaly Scan integration');
  const fc = await api('/forecasting/refresh', {
    method: 'POST',
    token,
    businessId,
    body: { forecastType: 'SALES', horizonDays: 30, branchId: hqBranchId },
  });
  assert.equal(fc.status, 201);
  assert.ok(fc.data.pointsJson.length === 30, `expected 30 forecast points, got ${fc.data.pointsJson.length}`);

  const rep = await api('/forecasting/replenishment', { token, businessId });
  assert.equal(rep.status, 200);
  assert.equal(rep.data.items.length, 2);

  const scan = await api('/anomalies/scan', { method: 'POST', token, businessId, body: { zThreshold: 3.0 } });
  assert.equal(scan.status, 201);
  assert.equal(scan.data.serviceOffline, false, 'expected live Python AI sidecar response');

  console.log('\nPASS: All 15 Everwise End-to-End Acceptance Steps succeeded!');
  console.log(`Note: synthetic acceptance business created: ${biz.data.business.name} (${businessId})`);
}

main().catch((err) => {
  console.error('\nFAIL:', err);
  process.exit(1);
});

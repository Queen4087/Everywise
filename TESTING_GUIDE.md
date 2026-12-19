# Testing Guide — Everwise AI

This guide documents all automated test suites, verification commands, and the live PostgreSQL integration test workflow for **Everwise**.

---

## 1. Test Pyramid Summary

| Layer | Runner | Location | Coverage |
|---|---|---|---|
| **Backend Unit & Invariant Tests** | Jest | `backend/src/**/*.spec.ts` | `Decimal(18,4)` math, double-entry balancing, transaction posting maps, FIFO lot allocation, magic-byte upload guards, CSV import validation, RBAC guards, auth/team services, PDF/XLSX/CSV export service |
| **Backend E2E Integration Tests** | Jest + Supertest + PostgreSQL | `backend/test/*.e2e-spec.ts` | Auth/refresh rotation/multi-tenant isolation (`phase2`), GL immutability triggers/reversals/period locks/idempotency (`phase3`), 9 tx types/statements/exports/dashboard tie-out (`phase4`), FIFO inventory/sales/purchases/AR-AP/inter-branch transfers (`phase5`) |
| **Frontend Unit & Component Tests** | Vitest + React Testing Library | `frontend/src/**/*.test.ts(x)` | Auth routing, role-based navigation, Ethiopian calendar conversion |
| **Python AI Service Tests** | Pytest | `ai-service/tests/test_*.py` | Health/capability probes, receipt OCR parser & `Decimal` subtotal/tax/total checks, EWMA forecasting + WAPE backtest, MAD robust Z-score anomaly detection |

---

## 2. Running Automated Suites

### Backend Unit Tests & Build
```bash
cd backend
npm test
npm run build
```

### Backend E2E Integration Tests (Requires PostgreSQL + Redis)
Start infrastructure first:
```bash
docker compose up -d postgres redis
```

Load root `.env` variables and apply migrations:
```powershell
# Windows PowerShell
Get-Content .env | Where-Object { $_ -match '^[^#].*=' } | ForEach-Object {
  $k, $v = $_ -split '=', 2
  [System.Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim())
}
cd backend
npx prisma migrate deploy
npm run prisma:seed:demo
npm run test:e2e -- --runInBand
```

```bash
# macOS / Linux
set -a && source .env && set +a
cd backend
npx prisma migrate deploy
npm run prisma:seed:demo
npm run test:e2e -- --runInBand
```

### Frontend Tests & Production Build
```bash
cd frontend
npm test
npm run build
```

### Python AI Service Tests
```powershell
# Windows PowerShell
cd ai-service
.\.venv\Scripts\python.exe -m pytest
```
```bash
# macOS / Linux
cd ai-service
.venv/bin/python -m pytest
```

---

## 3. Demo Credentials (`Dire Dawa General Store`)

After running `npm run prisma:seed:demo`, the seeded 6-month multi-branch business is ready for manual QA:
- **Email:** `owner@diredawa-demo.et`
- **Password:** `EverwiseDemo2026!`
- **Branches:** `HQ` (Kezira Main Branch), `SAB` (Sabian Branch)
- **Seeded Data:** Opening capital, FIFO inventory layers, cash & credit sales, purchases, inter-branch transfers, operating expenses, AR/AP invoices.

---

## 4. End-to-End Acceptance Checklist

1. Register / Sign in as Business Owner and complete Onboarding Wizard.
2. Verify default Ethiopian SME Chart of Accounts & Fiscal Periods exist.
3. Add Products (or bulk import CSV via `Dry Run` -> `Commit`).
4. Post Opening Capital, Purchase, Cash Sale, and Credit Sale with `Idempotency-Key`.
5. Verify FIFO cost layers deplete oldest-first and COGS ties to `5010`.
6. Verify unpaid Credit Sale posts to Accounts Receivable (`1100`), never Cash.
7. Execute Inter-Branch Stock Transfer and confirm `1400 Inter-Branch Clearing` nets to zero on Consolidated view.
8. Verify Trial Balance debits equal credits (`difference = 0.0000`).
9. Upload a receipt in `/documents`, inspect per-field confidence badges, review/confirm, and verify balanced GL Expense entry.
10. Open `/reports` and export CSV, XLSX, and PDF statements.
11. Ask `/ai` for profit margin, liquid cash, expenses, and low-stock alerts; confirm numbers match Dashboard/GL figures.
12. Open `/forecasts`, generate a 30-day Sales / Cash-Flow forecast, run **Scan Expenses**, and verify anomaly alerts appear with robust Z-score explanations.

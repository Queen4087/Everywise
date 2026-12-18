# REST API Plan — Everwise

**Base URL:** `/api/v1`  
**Content Type:** `application/json` (except `/documents/upload` using `multipart/form-data` and exports returning binary streams)  
**Tenant Header:** `X-Business-Id: <uuid>` (required for all business-scoped routes)  
**Branch Filter:** `?branchId=<uuid>` (optional; omitted = consolidated authorized branches)  
**Idempotency Header:** `Idempotency-Key: <uuid>` (required on `POST` posting/payment/settlement endpoints)  
**OpenAPI / Swagger:** Served at `/api/docs` in non-production or authenticated admin mode.

---

## 1. Standard Response & Error Envelopes

### Success Envelope (List with Pagination)
```json
{
  "data": [...],
  "meta": {
    "page": 1,
    "limit": 25,
    "totalItems": 142,
    "totalPages": 6
  }
}
```

### Error Envelope
```json
{
  "statusCode": 422,
  "errorCode": "ACCOUNTING_UNBALANCED_JOURNAL",
  "message": "Journal entry debits (10000.0000) do not equal credits (9500.0000).",
  "details": [],
  "timestamp": "2026-12-18T00:00:00.000Z",
  "requestId": "req_01J..."
}
```

---

## 2. Endpoint Inventory by Module

### 2.1 Auth & Sessions (`/auth`)
- `POST /auth/register` — Register user account
- `POST /auth/login` — Authenticate, return access JWT + set `HttpOnly` refresh cookie
- `POST /auth/refresh` — Rotate refresh token & return fresh access JWT
- `POST /auth/logout` — Revoke current session
- `POST /auth/logout-all` — Revoke all sessions for current user
- `POST /auth/forgot-password` — Issue time-limited reset token
- `POST /auth/reset-password` — Consume token & update password hash
- `GET /auth/sessions` — List active sessions
- `DELETE /auth/sessions/:sessionId` — Revoke specific session
- `GET /auth/me` — Current user profile + business memberships

### 2.2 Businesses, Onboarding & Branches (`/businesses`, `/branches`)
- `GET /businesses` — List businesses user belongs to
- `POST /businesses` — Create business & seed default CoA/categories/settings
- `GET /businesses/:id` — Business details & settings
- `PATCH /businesses/:id` — Update profile, localization, fiscal year
- `POST /businesses/:id/onboarding` — Save/complete onboarding wizard step (`step`, `skip`, `payload`)
- `GET /businesses/:id/tax-configs` | `POST` | `PATCH /:taxId` — Effective-dated tax configuration
- `GET /branches` | `POST /branches` | `PATCH /branches/:id` | `DELETE /branches/:id`

### 2.3 Team, Roles & Invitations (`/team`, `/invitations`)
- `GET /team/members` — List members, roles & branch scopes
- `PATCH /team/members/:memberId` — Update role, branch access, status
- `DELETE /team/members/:memberId` — Remove/suspend member
- `GET /team/roles` — List system & custom roles with permissions
- `POST /invitations` — Send invitation
- `POST /invitations/accept` — Accept invitation token

### 2.4 Accounting Engine (`/accounting`)
- `GET /accounting/accounts` | `POST /accounting/accounts` | `PATCH /accounting/accounts/:id` — Chart of Accounts
- `GET /accounting/periods` | `POST /accounting/periods` | `POST /accounting/periods/:id/close` | `POST /accounting/periods/:id/reopen`
- `GET /accounting/journal-entries` — Paginated journal entries
- `GET /accounting/journal-entries/:id` — Full entry + lines
- `POST /accounting/journal-entries` — Create draft or post balanced manual/adjusting entry (`Idempotency-Key`)
- `POST /accounting/journal-entries/:id/post` — Post draft entry
- `POST /accounting/journal-entries/:id/reverse` — Create atomic reversal entry (requires reason)
- `GET /accounting/general-ledger` — Filterable ledger lines + running balance
- `GET /accounting/trial-balance` — Period/as-of trial balance

### 2.5 Transactions & Cash Flow (`/transactions`, `/cash-flow`)
- `GET /transactions` — Filter by type, date, branch, status, category, account, search
- `POST /transactions` — Create draft or post transaction (`Idempotency-Key`)
- `GET /transactions/:id` | `PATCH /transactions/:id` (draft only)
- `POST /transactions/:id/submit` | `POST /:id/approve` | `POST /:id/post` | `POST /:id/reverse`
- `GET /transactions/categories` | `POST /transactions/categories`
- `GET /cash-flow/accounts` | `POST /cash-flow/accounts` | `PATCH /cash-flow/accounts/:id`
- `GET /cash-flow/payment-methods` | `POST /cash-flow/payment-methods`
- `POST /cash-flow/transfers` — Inter-account transfer (`Idempotency-Key`)
- `GET /cash-flow/reconciliations` | `POST /cash-flow/reconciliations` | `POST /:id/complete`
- `GET /cash-flow/summary` — Inflows, outflows, balances, upcoming obligations

### 2.6 Inventory, Products, Sales & Purchases (`/products`, `/inventory`, `/sales`, `/purchases`)
- `GET /products` | `POST /products` | `GET /products/:id` | `PATCH /products/:id` | `DELETE /products/:id`
- `GET /products/categories` | `POST /products/categories`
- `GET /inventory/balances` — Per-branch stock levels & FIFO valuation
- `GET /inventory/movements` — Audit movement history
- `GET /inventory/alerts` — Low stock, fast/slow movers, suggested replenishment
- `POST /inventory/adjustments` — Stock count / damage / opening adjustment (`Idempotency-Key`)
- `POST /inventory/transfers` | `POST /inventory/transfers/:id/complete` — Inter-branch FIFO transfer
- `GET /sales` | `POST /sales` (`Idempotency-Key`) | `GET /sales/:id` | `POST /sales/:id/void`
- `GET /purchases` | `POST /purchases` (`Idempotency-Key`) | `GET /purchases/:id` | `POST /purchases/:id/void`

### 2.7 Customers & Suppliers (`/customers`, `/suppliers`)
- `GET /customers` | `POST /customers` | `GET /customers/:id` | `PATCH /customers/:id`
- `GET /customers/:id/statement` — Ledger statement + invoices
- `POST /customers/:id/payments` — Record customer receipt against invoice(s) (`Idempotency-Key`)
- `GET /suppliers` | `POST /suppliers` | `GET /suppliers/:id` | `PATCH /suppliers/:id`
- `GET /suppliers/:id/statement`
- `POST /suppliers/:id/payments` — Record supplier payment (`Idempotency-Key`)
- `GET /invoices/aging` — AR or AP aging buckets (`0-30`, `31-60`, `61-90`, `90+`)

### 2.8 Dashboard & Financial Reports (`/dashboard`, `/reports`)
- `GET /dashboard/overview` — KPIs, trends, branch metrics, recent insights
- `GET /reports/income-statement`
- `GET /reports/balance-sheet`
- `GET /reports/cash-flow-statement`
- `GET /reports/sales` | `/reports/expenses` | `/reports/inventory-valuation` | `/reports/product-profitability`
- `GET /reports/tax-summary`
- `POST /reports/export` — Export `PDF`, `XLSX`, or `CSV` (sync for small, BullMQ async job for large)
- `POST /imports/csv` — Validated CSV import with `dryRun=true|false`

### 2.9 Documents & AI Receipt Scanner (`/documents`)
- `POST /documents/upload` — Upload JPEG/PNG/PDF, compute SHA-256, queue OCR job
- `GET /documents` | `GET /documents/:id` — Status, signed preview URL, extraction result, duplicate candidates
- `PATCH /documents/:id/extraction` — Save user corrections
- `POST /documents/:id/confirm` — Confirm & create/post linked Expense or Purchase (`Idempotency-Key`)

### 2.10 Everwise AI Assistant & ML Forecasting (`/ai`, `/forecasting`, `/insights`)
- `GET /ai/conversations` | `POST /ai/conversations` | `GET /ai/conversations/:id` | `DELETE /ai/conversations/:id`
- `POST /ai/conversations/:id/messages` — Streamed (SSE) or JSON response backed by controlled NestJS AI tools
- `POST /ai/messages/:messageId/feedback` — Thumbs up/down + note
- `GET /ai/tools/*` — Internal service-authenticated endpoints called by Python AI Service (with forwarded user/business/branch context)
- `GET /forecasting/sales` | `/forecasting/cash-flow` | `/forecasting/product-demand`
- `POST /forecasting/refresh` — Queue ML forecast regeneration
- `GET /insights` | `POST /insights/:id/dismiss`
- `GET /anomalies` | `PATCH /anomalies/:id` — Acknowledge / resolve / mark false positive

### 2.11 Notifications, Audit & Admin (`/notifications`, `/audit-logs`, `/admin`, `/health`)
- `GET /notifications` | `PATCH /notifications/:id/read` | `POST /notifications/read-all`
- `GET /notifications/preferences` | `PUT /notifications/preferences`
- `GET /audit-logs` — Filterable audit trail
- `GET /admin/businesses` | `GET /admin/health` | `POST /admin/support-access/request`
- `GET /health/live` | `GET /health/ready`

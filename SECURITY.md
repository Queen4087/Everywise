# Security Architecture & Role-Permission Matrix — Everwise

---

## 1. Security Controls Overview

| Area | Control Specification |
|---|---|
| **Password Hashing** | Argon2id (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`) via `argon2` |
| **Access Tokens** | Short-lived JWT (`15m`), signed with `RS256` or `HS256` strong secret (`>= 256-bit`), carried in `Authorization: Bearer <token>` |
| **Refresh Tokens** | Opaque 256-bit random token stored hashed (SHA-256) in `user_sessions`, delivered via `HttpOnly; Secure; SameSite=Strict` cookie |
| **Refresh Token Rotation & Reuse Detection** | Every `/auth/refresh` issues a new token in the same `tokenFamilyId` and invalidates the previous one. Replaying an already-rotated token immediately revokes the entire `tokenFamilyId` session tree and logs a security audit event |
| **Business Isolation** | Every business endpoint requires `X-Business-Id` (or `:businessId`) validated against `business_members` (`status = 'ACTIVE'`). Database queries always scope by `businessId` |
| **Branch Isolation** | `BranchAccessGuard` intersects requested `branchId` (or `allBranches`) with `member_branch_access`. Unauthorized branch IDs return `403 Forbidden` |
| **File Upload Validation** | Allowlist (`image/jpeg`, `image/png`, `application/pdf`), max `10 MB`, magic-byte verification (never trust extension/MIME header alone), randomized UUID object keys, private bucket access via short-lived signed URLs |
| **Rate Limiting** | Redis-backed sliding window (`@nestjs/throttler`): strict limits on `/auth/login` (`10/min`), `/auth/register`, `/auth/forgot-password`, and `/ai/*` |
| **HTTP & App Hardening** | Helmet security headers, strict CORS origin allowlist, `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })`, Prisma parameterized queries, React JSX escaping + strict CSP |
| **Secrets & Logging** | Environment-only secrets (`.env` never committed); redaction filter strips `password`, `token`, `authorization`, `cookie`, and raw receipt PII from application logs |
| **Platform Admin Guardrail** | Platform Admins can manage subscriptions, health, and tenant metadata, **not** private financial data unless a Business Owner explicitly creates a time-bounded `support_access_grants` record (max 24h), with every read/action stamped to `audit_logs` |

---

## 2. Role & Permission Matrix

**Legend:** `C` = Create, `R` = Read, `U` = Update, `D` = Delete/Void/Reverse, `A` = Approve/Post, `X` = Export, `*` = Full Business Scope, `Scoped` = Assigned Branch(es) / Permitted Modules Only.

| Module / Capability | Business Owner | Accountant | Manager | Cashier | Employee | Platform Admin |
|---|---|---|---|---|---|---|
| **Business Profile & Settings** | `*` | `R` | `R` | `—` | `—` | Metadata only |
| **Branches Management** | `*` | `R` | `R` (assigned) | `R` (assigned) | `R` (assigned) | `—` |
| **Team & Invitations** | `*` | `R` | `R` (branch staff) | `—` | `—` | `—` |
| **Subscriptions & Billing** | `*` | `R` | `—` | `—` | `—` | `*` (platform) |
| **Audit Logs** | `R, X` | `R` (financial) | `—` | `—` | `—` | Support/System logs |
| **Chart of Accounts & Periods** | `*` | `C, R, U, Lock` | `R` | `—` | `—` | `—` |
| **Journal Entries & Reversals** | `C, R, Post, Rev` | `C, R, Post, Rev` | `—` | `—` | `—` | `—` |
| **Financial Statements (IS/BS/CF/TB)** | `R, X` | `R, X` | `R` (branch if permitted) | `—` | `—` | `—` |
| **Transactions (Income/Expense/etc.)** | `*` | `C, R, U(draft), A, Post, Rev` | `C, R, U(draft), A(scoped)` | `C(sales/pay), R(own/branch)` | Permitted only | `—` |
| **Cash / Bank / Mobile Accounts & Recon** | `*` | `C, R, U, Reconcile` | `R` (branch) | `R` (assigned till) | `—` | `—` |
| **Tax Configuration & Summaries** | `*` | `C, R, U, X` | `R` | `—` | `—` | `—` |
| **Products & Categories** | `*` | `R` | `C, R, U` | `R` | Permitted only | `—` |
| **Inventory Movements & Transfers** | `*` | `R` | `C, R, A` (scoped) | `Sale out` | Permitted only | `—` |
| **Sales & Invoices** | `*` | `R, Post, Void` | `C, R, U, Void` (scoped) | `C, R` (scoped) | Permitted only | `—` |
| **Purchases & Bills** | `*` | `C, R, Post, Void` | `C, R, U` (scoped) | `—` | Permitted only | `—` |
| **Customers & Receivables** | `*` | `C, R, U, X` | `C, R, U` (scoped) | `R(balances), C(pay)` | `—` | `—` |
| **Suppliers & Payables** | `*` | `C, R, U, X` | `C, R, U` (scoped) | `—` | `—` | `—` |
| **Documents & AI Receipt Scanner** | `*` | `Upload, Review, Confirm, Post` | `Upload, Review, Confirm` | `Upload` | Permitted only | `—` |
| **Everwise AI Assistant & Insights** | `*` | `R, Ask` (financial) | `R, Ask` (ops/branch) | `—` | `—` | `—` |
| **ML Forecasting & Anomaly Alerts** | `*` | `R, Acknowledge` | `R` (branch demand) | `—` | `—` | `—` |
| **Operational Reports & Exports** | `R, X` | `R, X` | `R, X` (scoped) | `Shift summary` | `—` | `—` |
| **Platform Health & Tenants** | `—` | `—` | `—` | `—` | `—` | `*` (audited support) |

### Granular Permission Codes (Seeded in `permissions`)
Examples enforced via `@RequirePermissions(...)`:
- `business:manage`, `branch:manage`, `team:manage`, `tax:manage`, `audit:read`
- `accounting:coa:manage`, `accounting:period:manage`, `accounting:journal:create`, `accounting:journal:post`, `accounting:journal:reverse`, `accounting:statements:read`
- `transactions:create`, `transactions:read`, `transactions:approve`, `transactions:post`, `transactions:reverse`
- `cash:accounts:manage`, `cash:reconcile`
- `inventory:products:manage`, `inventory:movements:manage`, `inventory:adjust`
- `sales:create`, `sales:read`, `sales:void`, `purchases:create`, `purchases:read`
- `customers:manage`, `customers:read_balance`, `suppliers:manage`
- `documents:upload`, `documents:review`, `documents:post`
- `ai:assistant:query`, `ai:forecasts:read`, `ai:anomalies:manage`
- `reports:read`, `reports:export`
- `platform:admin`

---

## 3. Data Retention & Deletion Policy (FR-42)

1. **Posted Accounting Records:** Retained immutably for audit/tax integrity; cannot be silently deleted while a business is active.
2. **Operational Soft Deletes:** Deleting a product, customer, supplier, or branch sets `deletedAt` if historical ledger references exist; hard delete allowed only when zero references exist.
3. **Business Closure / Export:** Business Owner can trigger a full data export archive (JSON/CSV/PDF) and schedule business deactivation; anonymized/purged after configurable retention window.
4. **Documents:** Original receipts deleted from S3 only when unlinked drafts are removed or upon authorized business purge.

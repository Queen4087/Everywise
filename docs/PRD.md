# Product Requirements Document (PRD) — Everwise AI

**Document Version:** 1.0 (Phase 0)  
**Product:** Everwise AI (`Everwise`)  
**Tagline:** *Make every business decision smarter.*  
**Target Market:** Ethiopian SMEs (Phase 1 launch), architected for multi-country/multi-currency expansion.

---

## 1. Executive Summary & Problem Statement

Small and medium-sized businesses (SMEs) in Ethiopia and emerging markets typically know their daily cash intake and immediate spending, yet lack real-time, decision-grade financial visibility. They struggle to answer fundamental operational questions:
- What is my **true net profit** after Cost of Goods Sold (COGS) and operating expenses, separate from cash on hand?
- Which products generate strong margins vs. silently lose money?
- How much is tied up in **accounts receivable** (credit sales) and owed in **accounts payable**?
- How healthy is each **branch**, and what is the consolidated picture without double-counting internal transfers?
- Will cash flow cover upcoming obligations over the next 30–90 days?

**Everwise** solves this by combining a strict **double-entry accounting engine**, **FIFO inventory costing**, **multi-branch operations**, **AI receipt OCR**, **conversational business intelligence (Everwise AI)**, and **explainable ML forecasting** into a single cohesive SaaS platform.

### Illustrative Business Clarity Example
Consider a retail SME with monthly activity:
- Sales Revenue: `ETB 450,000.00`
- Cost of Goods Sold (FIFO): `ETB 280,000.00`
- **Gross Profit:** `ETB 170,000.00` (`37.78%` margin)
- Operating Expenses: `ETB 65,000.00`
- Other Expenses: `ETB 20,000.00`
- **Estimated Net Profit:** `ETB 85,000.00` (`18.89%` net margin)

Everwise computes these figures authoritatively from balanced journal entries, decomposes the variance versus prior periods, distinguishes accrual profit from cash/bank/mobile-money balances, and explains the drivers in plain language.

---

## 2. Target Users & Business Verticals

### Supported Business Types (Extensible via Business Profile & CoA Templates)
- Grocery stores & supermarkets
- Restaurants & cafes
- General retail shops & boutiques
- Clothing & footwear stores
- Pharmacies & medical supply shops
- Wholesale & distribution businesses
- Electronics & appliance shops
- Service businesses (consulting, salons, repair, clinics)
- Other configurable SMEs

### Primary User Personas
1. **Business Owner** — Needs consolidated profit/cash health, branch comparisons, AI decision guidance, and team/subscription control.
2. **Accountant** — Needs chart of accounts, balanced double-entry journal posting, period locks, trial balance, reconciliations, and tax/financial statements.
3. **Branch Manager** — Needs daily sales/purchases, inventory levels, low-stock replenishment alerts, customer credit limits, and branch reports.
4. **Cashier** — Needs fast, accurate POS-style sales recording, receipt capture, and authorized customer balance checks without access to sensitive ledger admin.
5. **Employee** — Scoped to explicitly granted operational modules.
6. **Platform Administrator** — Manages platform tenants, subscriptions, system health, and explicitly audited, time-bounded support access.

---

## 3. Complete Functional Requirements (FR-01 to FR-42)

| ID | Requirement | Module | Priority | Acceptance Criteria Summary |
|---|---|---|---|---|
| **FR-01** | User registration & login | Auth | P0 | Email/phone + password registration with Argon2id hashing; JWT access + rotating refresh token login. |
| **FR-02** | Secure session management | Auth | P0 | View active sessions, revoke single/all sessions, automatic refresh token rotation & reuse detection. |
| **FR-03** | Create & manage businesses | Businesses | P0 | Multi-business ownership, switcher, profile settings (type, currency, FY start, timezone, location). |
| **FR-04** | Invite employees | Team | P0 | Signed, expiring email/link invitations scoped to business, role, and optional branch restrictions. |
| **FR-05** | Role-based permissions | Auth/RBAC | P0 | Server-side enforcement across 6 roles + granular permission checks on every API endpoint. |
| **FR-06** | Multi-branch management | Branches | P0 | Create/edit branches, assign staff/inventory/accounts, filter views, prevent cross-branch leaks. |
| **FR-07** | Create financial transactions | Transactions | P0 | Support Income, Expense, Capital Contribution, Owner Draw, Loan, Loan Repayment, Transfer, Asset Purchase, Liability Settlement with idempotency keys. |
| **FR-08** | Categorize income & expenses | Transactions | P0 | Business-scoped customizable categories mapped to default CoA accounts. |
| **FR-09** | Configure payment methods | Settings | P0 | Cash, Bank Transfer, Telebirr, CBE Birr, plus custom methods mapped to Financial Accounts (no false gateway processing claims). |
| **FR-10** | Double-entry bookkeeping | Accounting | P0 | Every posted financial event generates balanced journal lines (`SUM(debit) == SUM(credit)`). |
| **FR-11** | Balanced journal invariant | Accounting | P0 | Database + service atomic validation rejects any journal entry where debits != credits or lines < 2. |
| **FR-12** | Immutable posted entries | Accounting | P0 | Posted entries cannot be updated or deleted; corrections require reversal + replacement entries. |
| **FR-13** | Financial statements | Reports | P0 | Generate Income Statement, Balance Sheet, Cash Flow Statement, Trial Balance, General Ledger from posted ledger data. |
| **FR-14** | Upload financial documents | Documents | P1 | Secure upload (JPEG, PNG, PDF) with MIME/magic-byte check, size cap, and S3/Cloudinary storage. |
| **FR-15** | AI receipt OCR extraction | AI Receipts | P1 | Extract merchant, receipt no, date, line items, qty, unit price, subtotal, tax, total, payment details via Python OCR/LLM pipeline. |
| **FR-16** | Receipt review & confirmation | AI Receipts | P1 | Side-by-side preview, confidence badges per field, inline correction, explicit confirmation before posting. |
| **FR-17** | Duplicate receipt detection | AI Receipts | P1 | Detect duplicates via SHA-256 file hash + fuzzy match on `(merchant, receiptNo, date, total)`. |
| **FR-18** | Manage products & categories | Inventory | P0 | SKU, barcode, unit, cost, selling price, min stock, supplier, branch scope, active/archived status. |
| **FR-19** | Manage inventory movements | Inventory | P0 | Purchases, sales, adjustments, inter-branch transfers, returns, damaged write-offs, stock counts. |
| **FR-20** | Inventory costing updates COGS | Inventory | P0 | FIFO lot consumption computes exact COGS on sales/write-offs and posts Inventory/COGS journal entries. |
| **FR-21** | Manage customers | Customers | P0 | Profiles, credit limits, credit sales, payments, aging buckets, statements. |
| **FR-22** | Manage suppliers | Suppliers | P0 | Profiles, purchases, payables, payments, delivery records, aging, statements. |
| **FR-23** | Track receivables & payables | AR/AP | P0 | Unpaid credit sales remain AR (never counted as cash); unpaid bills remain AP until settled. |
| **FR-24** | Manage cash & bank accounts | Cash Flow | P0 | Cash, Bank, Mobile Money (Telebirr/CBE Birr) accounts, opening balances, transfers, reconciliations. |
| **FR-25** | Cash-flow reports | Cash Flow | P1 | Inflows, outflows, net movement, upcoming AR/AP obligations, operating/investing/financing breakdown. |
| **FR-26** | Everwise AI Q&A | AI Assistant | P1 | Answers natural-language questions exclusively via authenticated, business/branch-scoped backend tools. |
| **FR-27** | AI insights linked to evidence | Insights | P1 | Every insight card links directly to filtered reports, transactions, products, or invoices. |
| **FR-28** | Sales forecasting | ML/BI | P2 | Historical time-series forecasts with prediction intervals, model version, and explainable assumptions. |
| **FR-29** | Cash-flow forecasting | ML/BI | P2 | Combines historical cash flows + scheduled AR/AP obligations with uncertainty bands. |
| **FR-30** | Expense anomaly detection | ML/BI | P2 | Flags statistical/category outliers with explanation and review status (dismiss/investigate). |
| **FR-31** | Generate & export reports | Reports | P0 | Filterable reports exportable as PDF (with Everwise branding), Excel (`.xlsx`), and CSV. |
| **FR-32** | Notification center | Notifications | P1 | Real-time/in-app alerts for low stock, overdue AR, due AP, anomalies, OCR completion/failure, period close. |
| **FR-33** | Configurable tax settings | Settings/Tax | P0 | Effective-dated VAT, Withholding Tax, inclusive/exclusive pricing, tax summaries; disclaimer for professional review. |
| **FR-34** | Audit logging | Security | P0 | Immutable audit trail for auth, RBAC, posting, reversals, exports, settings, and admin support access. |
| **FR-35** | Search & filter records | Core UI | P0 | Global command search + server-side filtering, sorting, and pagination across all tables. |
| **FR-36** | Consolidated branch reports | Multi-Branch | P1 | Consolidated Income Statement/Balance Sheet/Cash Flow eliminating inter-branch transfers. |
| **FR-37** | Platform administration | Admin | P1 | Tenant/subscription management, health monitoring, strictly audited break-glass support workflow. |
| **FR-38** | Responsive UI & mobile PWA | Frontend | P0 | Responsive desktop, tablet, and mobile layouts + installable PWA manifest and service worker shell. |
| **FR-39** | Error recovery | Frontend/API | P0 | Graceful error boundaries, retryable queries, clear validation messages, safe idempotent retries. |
| **FR-40** | CSV data import | Data Ops | P2 | Validated CSV import templates (products, customers, suppliers, opening balances, transactions) with dry-run preview. |
| **FR-41** | Business data export | Data Ops | P1 | Authorized export of ledger, transactions, inventory, and customer/supplier records. |
| **FR-42** | Data retention & deletion | Compliance | P1 | Soft-delete for operational records; strict immutability for posted accounting entries; export + anonymization/deletion workflow for business closure. |

---

## 4. Complete Non-Functional Requirements (NFR-01 to NFR-64)

| Category | IDs | Requirements & Measurable Targets |
|---|---|---|
| **Security** | NFR-01 to NFR-14 | Argon2id password hashing; rotating refresh tokens with family revocation on reuse; server-side RBAC + business/branch isolation; MIME/size/magic-byte file validation + private signed URLs; env-only secrets; immutable audit logs; Prisma parameterized queries + React/CSP XSS defense; SameSite/CSRF token strategy; Redis-backed rate limiting; TLS/HTTPS in prod; tool-only AI access; zero secrets/PII tokens in logs. |
| **Performance** | NFR-15 to NFR-21 | Dashboard KPI API p95 `< 300ms`; composite DB indexes on `(businessId, branchId, date)`; cursor/offset pagination (max 100 rows/page); BullMQ async queues for OCR & heavy reports; Redis caching with event-based invalidation; Vite code splitting & asset compression. |
| **Reliability** | NFR-22 to NFR-29 | PostgreSQL `SERIALIZABLE` / transactional `REPEATABLE READ` + row locking for atomic posting; zero partial journal commits; BullMQ exponential backoff retries + DLQ; AI outage gracefully degrades without blocking accounting; automated `pg_dump` backups; `/health/live` & `/health/ready` probes; Sentry/structured error monitoring; `Idempotency-Key` protection on posting endpoints. |
| **Data Integrity** | NFR-30 to NFR-36 | `Decimal(18,4)` money & `Decimal(18,6)` qty/unit-cost everywhere (`decimal.js` in Node, `Decimal` in Python); zero float arithmetic; balanced journal check constraints; immutable posted ledger; inventory-to-GL reconciliation invariant; deterministic reproducible statements; traceable `sourceType`/`sourceId` links. |
| **Scalability & Maintainability** | NFR-37 to NFR-43 | Modular NestJS domains + feature-based React modules; `strict: true` TypeScript; OpenAPI/Swagger specs; versioned Prisma migrations; automated unit/integration/e2e test suites; ML model versioning in `ai_model_versions`. |
| **Usability & Accessibility** | NFR-44 to NFR-48 | Mobile-first responsive cards/drawers; WCAG AA contrast & keyboard navigation; Zod/React-Hook-Form field errors; consistent skeleton loaders, empty states, and confirmation dialogs. |
| **Localization** | NFR-49 to NFR-55 | `ETB` (`Br` / `ETB`) formatting + multi-currency readiness; full i18n for **English (`en`)**, **Amharic (`am`)**, **Afaan Oromo (`om`)**; UTF-8 Unicode; configurable Gregorian / Ethiopian calendar display helper, date formats, `Africa/Addis_Ababa` default timezone, configurable fiscal year start. |
| **Operations** | NFR-56 to NFR-64 | `.env` per environment; Docker Compose for local/staging; documented backup/restore, deployment, setup, testing, and known operational limits (e.g., no live payment gateway/SMS until configured). |

---

## 5. UI Navigation & Module Structure

### Main Sidebar Navigation (Role-Filtered)
1. **Overview** (`/dashboard`) — Financial KPIs, trends, branch summary, AI insight feed
2. **Transactions** (`/transactions`) — Unified transaction register, quick entry, drafts/approvals
3. **Accounting** (`/accounting`) — Chart of Accounts, Journal Entries, General Ledger, Trial Balance, Periods, Reconciliations
4. **Income** (`/income`) — Filtered revenue & receipt view
5. **Expenses** (`/expenses`) — Filtered expense & bill view
6. **Cash Flow** (`/cash-flow`) — Cash/Bank/Mobile Money accounts, transfers, cash-flow statement & forecast
7. **Sales** (`/sales`) — POS/Invoice sales, credit sales, returns
8. **Products** (`/products`) — Product catalog, categories, pricing & margins
9. **Inventory** (`/inventory`) — Stock balances, FIFO movements, adjustments, transfers, replenishment alerts
10. **Customers** (`/customers`) — Profiles, balances, invoices, aging, statements
11. **Suppliers** (`/suppliers`) — Profiles, purchases, payables, aging, statements
12. **AI Assistant** (`/ai-assistant`) — Everwise AI chat with tool-backed figures, charts & deep links
13. **Forecasting** (`/forecasting`) — Sales, cash-flow & demand forecasts with uncertainty intervals
14. **Insights** (`/insights`) — Automated business intelligence & anomaly alerts
15. **Analytics** (`/analytics`) — Product profitability, margin analysis, branch comparisons
16. **Financial Statements** (`/financial-statements`) — Income Statement, Balance Sheet, Cash Flow Statement
17. **Reports** (`/reports`) — AR/AP aging, Tax summary, Sales/Expense/Inventory reports, PDF/Excel/CSV export
18. **Documents** (`/documents`) — AI Receipt Scanner upload queue, OCR review screen, document archive
19. **Team** (`/team`) — Members, roles, invitations, branch assignments
20. **Branches** (`/branches`) — Multi-branch configuration & consolidated view
21. **Settings** (`/settings`) — Business profile, tax config, payment methods, localization, audit logs, billing

### Top Navigation Bar
- **Business Switcher** (for multi-business users)
- **Branch Selector** (`All Branches (Consolidated)` or specific authorized branch)
- **Global Command Search** (`Ctrl/Cmd + K`)
- **Global Date Range Filter** (Today, This Week, This Month, Quarter, Fiscal Year, Custom)
- **Language & Theme Toggle** (`EN / አማ / OM`, Light / Dark)
- **Notification Center** (unread badge + categorized drawer)
- **User Profile Menu** (profile, sessions, logout)

---

## 6. Demo Data Specification (`Dire Dawa General Store`)

For development, demos, and automated E2E verification, Everwise includes a strictly isolated demo dataset:
- **Business:** `Dire Dawa General Store` (Retail & Wholesale SME, Dire Dawa, Ethiopia; Currency: `ETB`; Branches: `Main Branch - Kezira`, `Sabian Retail Outlet`).
- **Flagging:** Marked `isDemo: true` at the business record level; demo login banner clearly displayed in UI; never mixed with real customer businesses.
- **Time Span:** 6 months of realistic transactions, sales, purchases, FIFO stock layers, operating expenses (rent, utilities, salaries, transport), Telebirr/CBE Birr/Cash/Bank movements, credit sales with partial collections, supplier payables, and balanced journal entries.
- **Demo Accounts:** Owner, Accountant, Manager, and Cashier (credentials configured strictly in seed/demo scripts for non-production or explicitly enabled demo mode).

---

## 7. Unresolved Questions for Stakeholder Review (Pre-Phase 1)

1. **Ethiopian Calendar Toggle:** Should the UI support displaying Ethiopian Calendar (EC) dates alongside Gregorian dates as a display preference while storing all database timestamps in ISO-8601 UTC? *(Recommended: Yes — store UTC ISO-8601 in PostgreSQL, render EC/GC in frontend formatters.)*
2. **LLM Provider Selection:** Which primary LLM API (e.g., Gemini, OpenAI, Anthropic, or self-hosted Ollama) will be provisioned for Phase 6/7? *(Architecture abstracts this behind an `LLMProvider` interface so any provider can be plugged in via env vars.)*
3. **Object Storage:** For local/initial deployment, should we default to MinIO (S3-compatible in Docker Compose) or Cloudinary? *(Recommended: S3-compatible interface defaulting to MinIO in Docker Compose.)*
4. **VAT Registration Threshold:** Should onboarding ask whether the business is VAT-registered (standard 15% in Ethiopia, configurable) or Turnover Tax (TOT) / non-VAT SME so default tax rules pre-populate cleanly? *(Recommended: Yes, as an optional configurable preset during onboarding.)*

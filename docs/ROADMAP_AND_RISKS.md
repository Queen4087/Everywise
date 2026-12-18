# Development Roadmap, Testing Strategy & Risk Register — Everwise

---

## 1. Phased Development Roadmap (Phases 0–10)

Each phase ends with verification tests, zero unresolved blocking errors, and a phase completion report prior to advancing.

| Phase | Scope & Deliverables | Exit Criteria / Verification |
|---|---|---|
| **Phase 0 (Complete)** | Planning, PRD, FR/NFR, System/DB/ER/Accounting/API/AI/Security architectures, Brand Guidelines & SVG marks, Roadmap & Risk Register. | Stakeholder approval of Phase 0 architecture & open questions. |
| **Phase 1** | Monorepo skeleton (`frontend/`, `backend/`, `ai-service/`), Vite+React+Tailwind+shadcn/ui, NestJS+Prisma, FastAPI, PostgreSQL, Redis, MinIO, Docker Compose, `.env.example`, `SETUP_GUIDE.md`. | `docker compose up` boots all services; `/health/ready` green; Prisma initial migration runs cleanly. |
| **Phase 2** | Auth (Argon2id, JWT, refresh rotation/reuse detection, sessions, password reset), RBAC + Permission guards, Business & Branch CRUD, Team invitations, Skippable Onboarding Wizard. | Automated auth/RBAC/multi-tenant isolation tests pass; onboarding creates business + default CoA. |
| **Phase 3** | Double-entry Accounting Engine: Chart of Accounts, Accounting Periods, Atomic Journal Posting (`Decimal(18,4)`), Reversals, Immutability DB triggers, General Ledger, Trial Balance, Statement foundation. | Accounting invariant tests pass (balanced check, immutability, reversal math, period lock, zero floats). |
| **Phase 4** | Financial Transactions (9 types), Categories, Payment Methods (Cash, Bank, Telebirr, CBE Birr), Financial Accounts, Reconciliations, Income Statement / Balance Sheet / Cash Flow / PDF+XLSX+CSV export, Live Overview Dashboard. | Dashboard numbers tie 100% to posted GL; idempotency tests pass; PDF/Excel/CSV exports verified. |
| **Phase 5** | Products, Categories, Purchases, Sales, FIFO Cost Layers & COGS posting, Stock Adjustments, Inter-Branch Transfers (consolidated elimination), Customers/Suppliers, AR/AP invoices & aging, `Dire Dawa General Store` 6-month seed. | FIFO lot consumption & COGS tests pass; unpaid credit sale stays AR (never cash); seed data loads cleanly. |
| **Phase 6** | Secure Document Upload (magic-byte + S3), BullMQ OCR Queue, Python PaddleOCR/Tesseract Extraction, Confidence Indicators, Duplicate Detection, Review & Confirm Screen, Expense/Purchase linking. | End-to-end receipt upload -> OCR -> edit -> confirm -> balanced journal entry test passes. |
| **Phase 7** | Everwise AI Assistant: Chat UI, SSE streaming, Controlled NestJS AI Tools (`/ai/tools/*`), LLM Provider Abstraction, Grounded Explanations, Supporting Report Links, Rule + AI Business Insights. | Tool authorization & branch-scope tests pass; AI answers match authoritative GL figures; missing-provider graceful message verified. |
| **Phase 8** | ML Pipelines: Sales Forecasting, Cash-Flow Forecasting (with AR/AP + uncertainty ranges), Expense Anomaly Detection, Product Demand/Replenishment, `ai_model_versions` & `AI_MODEL_EVALUATION.md` backtest scripts. | Backtest metrics logged in `ai_model_versions`; per-tenant isolation verified; anomaly alerts link to records. |
| **Phase 9** | Localization (`en`, `am`, `om`), Ethiopian calendar dual-display helper, Multi-Branch Consolidated Reporting, Notification Center & Preferences, Mobile/PWA optimization, CSV Import (`dryRun`). | i18n switching verified; inter-branch elimination verified; mobile responsive audit passes. |
| **Phase 10** | Security audit, Load/performance verification, DB Backup/Restore drill (`DEPLOYMENT_GUIDE.md`, `TESTING_GUIDE.md`), Error monitoring, Full 15-step E2E Acceptance Scenario. | All 15 E2E acceptance steps pass with verified ledger consistency and zero critical security findings. |

---

## 2. Comprehensive Testing & QA Strategy

1. **Backend Unit & Accounting Invariant Tests (Jest):**
   - `Decimal` arithmetic precision (`ETB 0.0001` boundary rounding).
   - Unbalanced journal rejection, negative/zero-line rejection, posted-entry immutability, reversal symmetry.
   - FIFO lot consumption across partial/multi-layer sales and inter-branch transfers.
   - Tax inclusive/exclusive rounding reconciliation.
2. **Backend Integration & Security Tests (Supertest + Test PostgreSQL/Redis):**
   - Cross-business isolation (`Business A` token + `X-Business-Id: B` -> `403`).
   - Branch-level permission enforcement for Cashier/Manager.
   - Refresh token rotation & family revocation on replay.
   - Idempotency key replay returning original response without duplicate posting.
   - AI tool endpoint authorization & branch filtering.
3. **Python AI Service Tests (Pytest):**
   - Receipt parser extraction & mathematical subtotal/tax/total consistency checks.
   - Forecast backtest pipeline (`WAPE`, `Pinball Loss`) and MAD/IsolationForest anomaly unit tests.
4. **Frontend Tests (Vitest + React Testing Library):**
   - Zod form validations, permission-gated navigation, receipt review uncertainty highlights, dashboard loading/empty/error states.
5. **15-Step End-to-End Acceptance Scenario (Playwright):**
   Register Owner -> Create Business -> Complete Onboarding -> Post Opening Balances -> Add Products -> Upload Purchase Receipt -> Review OCR Extraction -> Confirm Purchase -> Record Cash & Credit Sales -> Verify FIFO Inventory & COGS -> Generate IS/BS/CF Statements -> Verify Dashboard KPIs -> Ask Everwise AI a financial question -> Assert AI numbers equal authoritative ledger figures.

---

## 3. Technical Risks & Mitigation Strategies

| Risk | Severity | Likelihood | Mitigation Strategy |
|---|---|---|---|
| **Floating-point rounding drift in financial reports** | Critical | Medium | Enforce `DECIMAL(18,4)` in PostgreSQL, string serialization in JSON, `decimal.js` in Node, `Decimal` in Python, plus automated trial-balance sum-to-zero CI checks. |
| **LLM hallucinating financial numbers or leaking cross-tenant data** | Critical | Medium | LLM has zero SQL/DB access; communicates strictly through authenticated NestJS `/ai/tools/*` endpoints scoped by `(userId, businessId, allowedBranchIds)`. |
| **Poor OCR accuracy on crumpled/handwritten Ethiopian thermal receipts** | High | High | Preprocess images (deskew/contrast), surface per-field confidence badges (`<0.80` amber), enforce mandatory human review/edit screen, never auto-post. |
| **Double-posting due to poor mobile network retries** | High | High | Mandatory `Idempotency-Key` on all posting endpoints backed by PostgreSQL unique `(businessId, endpoint, key)` + Redis lock. |
| **Inter-branch transfer double-counting in consolidated P&L/Inventory** | High | Medium | Route inter-branch transfers through `1400 Inter-Branch Clearing` and exclude internal transfer movements from consolidated revenue/COGS. |
| **FIFO negative stock race conditions under concurrent cashiers** | High | Medium | Acquire PostgreSQL `SELECT ... FOR UPDATE` row locks on `(branchId, productId)` cost layers inside `SERIALIZABLE`/`REPEATABLE READ` transactions. |
| **Amharic (`አማርኛ`) / Ge'ez font rendering issues in PDF exports** | Medium | High | Bundle Unicode-compliant `Noto Sans Ethiopic` + `Plus Jakarta Sans` in PDF generation templates and test Amharic/Oromo PDF output in Phase 4/9. |
| **External LLM / AI service downtime blocking daily POS/accounting** | High | Medium | Decouple OCR/ML via BullMQ retries; NestJS accounting/POS never depends synchronously on Python AI availability. |

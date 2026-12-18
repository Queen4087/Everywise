# System Architecture — Everwise

**Product:** Everwise AI  
**Architecture Style:** Modular Monolith Core (NestJS) + Dedicated Python AI/ML Sidecar + React SPA  

---

## 1. Architectural Principles

1. **Single Authoritative Financial Core:** The NestJS backend and PostgreSQL database are the sole source of truth for authentication, permissions, business rules, inventory costing, transactions, and double-entry accounting.
2. **AI Service Isolation:** The Python FastAPI AI service performs OCR, structured receipt extraction, ML forecasting, anomaly detection, and natural-language orchestration—**never** direct database mutations or authoritative financial balance calculations.
3. **Strict Multi-Tenant & Branch Isolation:** Every business-scoped table carries `businessId` (and `branchId` where applicable). Every query executes through tenant-scoped repositories/guards validated against authenticated memberships.
4. **Precision & Atomicity:** Monetary values use `NUMERIC(18,4)` in PostgreSQL and `decimal.js` in TypeScript (`Decimal` in Python). Financial postings run inside ACID database transactions with `Idempotency-Key` protection.
5. **Modular Simplicity:** Avoid premature microservices. Domain boundaries inside NestJS communicate via typed service interfaces and domain events/BullMQ jobs.

---

## 2. High-Level Service Topology

```mermaid
flowchart LR
    User["SME User / Browser / Mobile PWA"] -->|HTTPS / REST + SSE| FE["React + TypeScript SPA (Vite + Tailwind + shadcn/ui)"]
    FE -->|REST JSON / JWT Bearer| API["NestJS Core API (TypeScript + Prisma)"]
    
    API -->|ACID SQL / Prisma| PG[("PostgreSQL 16 (Authoritative Ledger & Data)")]
    API -->|Queues / Rate Limits / Cache| REDIS[("Redis 7 + BullMQ")]
    REDIS -->|Async Jobs| WORKER["NestJS BullMQ Workers (OCR Dispatch, Reports, Alerts)"]
    
    API -->|Signed Upload / Fetch| OBJ[("S3-Compatible Storage / MinIO / Cloudinary")]
    WORKER -->|Internal Signed HTTP / mTLS or Service Token| AI["Python FastAPI AI Service"]
    API -->|Controlled Tool Calls / Chat| AI
    
    AI -->|OCR| OCR["PaddleOCR / Tesseract"]
    AI -->|Forecasts & Anomalies| ML["Pandas / Scikit-learn / XGBoost"]
    AI -->|Provider Abstraction| LLM["External / Self-Hosted LLM API"]
```

### Service Responsibilities
| Component | Technology | Responsibility |
|---|---|---|
| **Frontend (`frontend/`)** | React 18, TypeScript, Vite, Tailwind, shadcn/ui, TanStack Query, Recharts | Responsive UI, PWA, forms/validation, charts, role-aware UX, i18n (`en`, `am`, `om`) |
| **Core Backend (`backend/`)** | NestJS, TypeScript, Prisma ORM, Swagger, BullMQ | Auth/RBAC, multi-tenancy, accounting engine, FIFO inventory, AR/AP, reports, AI tool endpoints |
| **Background Workers** | NestJS BullMQ Workers on Redis | Receipt OCR orchestration, scheduled alert scans, PDF/Excel report generation, ML training triggers |
| **AI Service (`ai-service/`)** | Python 3.12, FastAPI, Pydantic, PaddleOCR/Tesseract, Scikit-learn, XGBoost | OCR parsing, duplicate similarity hints, LLM conversational orchestration, time-series forecasting, anomaly detection |
| **Primary Database** | PostgreSQL 16 | Normalized relational & financial ledger storage |
| **Cache & Queue** | Redis 7 | BullMQ job queues, rate-limit counters, short-TTL dashboard/permission caches |
| **Object Storage** | S3-compatible (MinIO locally) | Private encrypted storage for uploaded receipts, attachments, and generated report exports |

---

## 3. Backend Architecture (NestJS)

### Layered Modular Structure (`backend/src/`)
```text
backend/
  prisma/
    schema.prisma
    migrations/
    seed.ts                    # Dire Dawa General Store demo seed + baseline permissions
  src/
    main.ts                    # Helmet, CORS, ValidationPipe, Swagger, global prefix /api/v1
    app.module.ts
    common/
      config/                  # Typed env validation (Zod/Joi)
      database/                # PrismaService + transaction helper
      decorators/              # @CurrentUser, @CurrentBusiness, @RequirePermissions, @Idempotent
      guards/                  # JwtAuthGuard, BusinessMemberGuard, PermissionGuard, BranchAccessGuard
      interceptors/            # AuditLogInterceptor, IdempotencyInterceptor, LoggingInterceptor
      filters/                 # Global HttpExceptionFilter -> uniform error envelope
      utils/                   # decimal.utils.ts, date.utils.ts, hash.utils.ts
    modules/
      auth/                    # Register, login, refresh rotation, revocation, sessions, password reset
      users/                   # User profile, preferences
      businesses/              # Businesses, onboarding wizard, settings, tax configs
      branches/                # Branches, branch permissions
      team/                    # Roles, permissions, invitations, memberships
      accounting/              # CoA, periods, journal posting engine, reversals, GL, trial balance
      transactions/            # Income, expense, transfer, loan, equity transactions + workflow
      cash-flow/               # Financial accounts (cash/bank/mobile money), reconciliations
      inventory/               # Products, categories, FIFO lots, movements, adjustments, transfers
      parties/                 # Customers, suppliers, invoices, payments, aging
      sales-purchases/         # Sales & purchase orders/invoices tying inventory + AR/AP + GL
      documents/               # Secure upload, magic-byte validation, OCR queue & review confirmation
      reports/                 # Financial statements, operational reports, PDF/Excel/CSV exporters
      ai-tools/                # Authoritative read-only tools exposed to Everwise AI
      ai-assistant/            # Conversations, messages, streaming proxy to Python AI service
      forecasting/             # Forecast storage, insight generation, anomaly alert management
      notifications/           # In-app notifications, preferences, background triggers
      admin/                   # Platform admin tenant management & audited break-glass support
      health/                  # /health/live, /health/ready (PG, Redis, AI status)
```

### Request Execution Pipeline
1. **Rate Limiter (`ThrottlerGuard`):** Redis-backed per-IP and per-user rate limits.
2. **Authentication (`JwtAuthGuard`):** Verifies short-lived access JWT (`15m`).
3. **Tenant Context (`BusinessMemberGuard`):** Extracts `X-Business-Id` (or route `:businessId`), verifies active membership, attaches effective role & allowed branch IDs.
4. **Authorization (`PermissionGuard`):** Checks required permission codes (e.g., `accounting:journal:post`) and branch scope (`BranchAccessGuard`).
5. **Validation (`ValidationPipe`):** Whitelist + transform DTOs; monetary fields arrive as numeric strings validated via regex (`^\d+(\.\d{1,4})?$`) and parsed into `Decimal`.
6. **Idempotency (`IdempotencyInterceptor`):** On `POST` financial mutations requiring `Idempotency-Key`, checks `(businessId, endpoint, key)` in Redis/DB to prevent double-posting.
7. **Service + Atomic Prisma `$transaction`:** Executes domain logic, posts balanced journal entries, records `AuditLog`, invalidates business dashboard cache.

---

## 4. Frontend Architecture (React + TypeScript)

### Feature-Based Directory Structure (`frontend/src/`)
```text
frontend/
  public/
    favicon.svg
    manifest.webmanifest       # Everwise PWA manifest
  src/
    app/
      App.tsx                  # Providers (QueryClient, Theme, I18n, Auth, Router)
      store.ts                 # Lightweight client UI state (active business/branch, sidebar, date range)
    assets/
      branding/                # everwise-logo*.svg, everwise-icon.svg
    components/
      ui/                      # shadcn/ui primitives (Button, Card, Dialog, Table, Badge, etc.)
      layout/                  # AppShell, Sidebar, Topbar, BusinessSwitcher, BranchSelector, MobileNav
      charts/                  # Recharts wrappers (RevenueExpenseChart, CashFlowForecastChart, MarginBar)
      tables/                  # Server-paginated DataTable with sort/filter/export
      forms/                   # CurrencyInput (ETB/Decimal safe), DatePicker, FileDropzone
      shared/                  # EmptyState, ErrorState, LoadingSkeleton, ConfidenceBadge, DemoBanner
    features/
      auth/                    # Login, Register, ForgotPassword, AcceptInvitation
      onboarding/              # Multi-step skippable SME onboarding wizard
      dashboard/               # Overview KPIs, trends, AI insights widget, customizable cards
      businesses/              # Business switcher & creation modal
      branches/                # Branch management & branch comparison view
      transactions/            # List, quick entry, draft/review/approve/post flow, detail drawer
      accounting/              # Chart of Accounts, Journal Entries, GL, Trial Balance, Periods
      receipts/                # Upload, OCR status polling, side-by-side review & confirmation UI
      inventory/               # Products, categories, stock movements, adjustments, transfers, FIFO view
      customers/               # Customer directory, credit balance, aging, statement view
      suppliers/               # Supplier directory, payables, aging, statement view
      cash-flow/               # Cash/bank/Telebirr/CBE Birr accounts, transfers, reconciliation
      forecasting/             # Sales, cash-flow & product demand forecasts with uncertainty bands
      ai-assistant/            # Everwise AI chat interface, suggested prompts, inline charts, citations
      reports/                 # Statements (IS/BS/CF), operational reports, PDF/Excel/CSV export
      notifications/           # Notification drawer & preference settings
      settings/                # Business profile, tax config, payment methods, audit logs, i18n
      team/                    # Members, role assignment, invitations
    hooks/                     # usePermissions, useCurrencyFormat, useDebounce, useBranches
    services/                  # Typed Axios client + per-module API modules + interceptors (auto refresh)
    lib/                       # i18n (en, am, om), decimal formatting, Ethiopian calendar helper, Zod schemas
    types/                     # Shared API response & domain TypeScript interfaces
    routes/                    # Route definitions + ProtectedRoute + PermissionRoute
    styles/                    # Tailwind globals, Everwise CSS variables (light & dark themes)
```

### Key Frontend Decisions
- **Token Handling:** Access token kept in memory (React auth state); Refresh token stored in `HttpOnly; Secure; SameSite=Strict` cookie (for web) so XSS cannot exfiltrate refresh credentials. Axios response interceptor queues concurrent 401 requests during silent refresh.
- **Formatting Discipline:** All amounts come from API as decimal strings (e.g. `"85000.0000"`) and are formatted via `Intl.NumberFormat` + `decimal.js` without `Number()` precision loss on inputs.

---

## 5. Cross-Cutting Design Decisions (ADRs)

| ADR | Decision | Rationale |
|---|---|---|
| **ADR-01** | Store money as `DECIMAL(18,4)` and transmit as strings in JSON | Eliminates IEEE-754 floating-point drift across JS, JSON, and Python. |
| **ADR-02** | NestJS Modular Monolith + Python AI Sidecar | NestJS excels at typed enterprise REST/RBAC/Prisma; Python excels at PaddleOCR, Pandas, Scikit-learn, XGBoost, and LLM tooling. |
| **ADR-03** | FIFO Inventory via explicit `inventory_cost_layers` table | Ensures exact historical COGS reproducibility, auditability, and multi-branch transfer cost preservation. |
| **ADR-04** | Tool-Gated AI Assistant (`NestJS -> Python -> NestJS tools`) | LLM never sees raw SQL or DB credentials; every number cited by Everwise AI originates from deterministic NestJS accounting endpoints. |
| **ADR-05** | `HttpOnly` Refresh Cookie + In-Memory Access JWT + Token Family Tracking | Strong XSS/CSRF balance and immediate detection of stolen refresh token replay. |
| **ADR-06** | Separate `financial_transactions` (operational) and `journal_entries` (ledger) linked by `sourceType`/`sourceId` | Operational workflows (draft/review/approve) stay flexible while posted accounting entries remain strictly immutable. |

---

## 6. Deployment & Infrastructure Overview

- **Local Development:** `docker-compose.yml` runs `postgres:16`, `redis:7`, `minio` (S3), `backend` (NestJS), `ai-service` (FastAPI), and `frontend` (Vite).
- **Production Topology:** Reverse proxy (Nginx/Caddy/ALB with TLS 1.3) -> Frontend static CDN/Nginx + NestJS API containers + Worker containers + Private-network Python AI container + Managed PostgreSQL (daily automated backups + WAL archiving) + Managed Redis + Encrypted S3 bucket.
- **Health & Observability:** Structured JSON logs (pino/structlog) with request correlation ID (`X-Request-Id`) and zero sensitive secrets/tokens logged; `/health/live` & `/health/ready` endpoints; optional Sentry error reporting.

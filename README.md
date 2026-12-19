# Everwise AI

**Make every business decision smarter.**

Everwise is an AI-powered financial management and business intelligence platform designed for small and medium-sized businesses (SMEs), initially targeting the Ethiopian market (`ETB`, Telebirr, CBE Birr, configurable VAT/Withholding Tax, and English / Amharic / Afaan Oromo localization).

It combines a **strict double-entry accounting engine**, **FIFO inventory costing**, **multi-branch operations**, **AI receipt scanning**, **conversational business intelligence (Everwise AI)**, and **explainable ML forecasting**.

---

## Project Status

- **Current Phase:** **Phases 0–10 Implemented (Core Engine, Inventory/AR/AP, OCR, Grounded AI, Forecasting & Anomalies, i18n/Ethiopian Calendar/CSV Import, Guides)**
- **Verification Guides:** [Testing Guide](file:///C:/Users/HP/Documents/Everwise/TESTING_GUIDE.md) • [Deployment Guide](file:///C:/Users/HP/Documents/Everwise/DEPLOYMENT_GUIDE.md) • [Setup Guide](file:///C:/Users/HP/Documents/Everwise/SETUP_GUIDE.md)
- **Demo Business Seed:** `Dire Dawa General Store` (`owner@diredawa-demo.et` / `EverwiseDemo2026!`) via `npm --prefix backend run prisma:seed:demo`

---

## Architecture & Planning Documentation

| Document | Description |
|---|---|
| [Product Requirements Document](file:///C:/Users/HP/Documents/Everwise/docs/PRD.md) | Vision, target SMEs, complete FR-01–FR-42, NFR-01–NFR-64, UI navigation, demo business (`Dire Dawa General Store`), open questions |
| [System Architecture](file:///C:/Users/HP/Documents/Everwise/SYSTEM_ARCHITECTURE.md) | Service topology, NestJS backend modules, React frontend structure, design decisions (ADRs), infrastructure |
| [Database Design](file:///C:/Users/HP/Documents/Everwise/DATABASE_DESIGN.md) | Normalized PostgreSQL/Prisma schema, `DECIMAL(18,4)` money fields, FIFO layers, indexes, immutability |
| [Database ER Diagram](file:///C:/Users/HP/Documents/Everwise/DATABASE_ER_DIAGRAM.md) | Mermaid ER diagrams across Identity, Accounting, Inventory/Parties, AI/Documents, and Platform |
| [Accounting Rules](file:///C:/Users/HP/Documents/Everwise/ACCOUNTING_RULES.md) | Double-entry invariants, Ethiopian SME CoA template, worked journal examples, FIFO & tax policies |
| [API Documentation](file:///C:/Users/HP/Documents/Everwise/API_DOCUMENTATION.md) | Complete REST API endpoint plan, envelopes, idempotency, pagination |
| [AI Architecture](file:///C:/Users/HP/Documents/Everwise/AI_ARCHITECTURE.md) | Tool-gated Everwise AI Assistant, Receipt OCR pipeline, ML forecasting & anomaly pipelines |
| [AI Model Evaluation](file:///C:/Users/HP/Documents/Everwise/AI_MODEL_EVALUATION.md) | Evaluation metrics, promotion gates, versioning, drift monitoring |
| [Security & RBAC Matrix](file:///C:/Users/HP/Documents/Everwise/SECURITY.md) | Argon2id, refresh-token rotation, multi-tenant/branch isolation, 6-role permission matrix, retention |
| [Roadmap & Risks](file:///C:/Users/HP/Documents/Everwise/docs/ROADMAP_AND_RISKS.md) | Phases 1–10 roadmap, testing strategy, 15-step E2E scenario, technical risk register |
| [Brand Guidelines](file:///C:/Users/HP/Documents/Everwise/BRAND_GUIDELINES.md) | Official Everwise logo suite, color palette, typography, contrast & consistency rules |

### Brand Assets (`branding/`)
- [everwise-logo.svg](file:///C:/Users/HP/Documents/Everwise/branding/everwise-logo.svg)
- [everwise-logo-light.svg](file:///C:/Users/HP/Documents/Everwise/branding/everwise-logo-light.svg)
- [everwise-logo-dark.svg](file:///C:/Users/HP/Documents/Everwise/branding/everwise-logo-dark.svg)
- [everwise-icon.svg](file:///C:/Users/HP/Documents/Everwise/branding/everwise-icon.svg)
- [favicon.svg](file:///C:/Users/HP/Documents/Everwise/branding/favicon.svg)

---

## Documentation Slated for Subsequent Phases
- `.env.example`, `SETUP_GUIDE.md` -> **Phase 1** (when repository services and Docker Compose are initialized)
- `TESTING_GUIDE.md` -> **Phase 1–10** (populated alongside automated test suites)
- `DEPLOYMENT_GUIDE.md` -> **Phase 10** (production hardening & backup/recovery runbooks)

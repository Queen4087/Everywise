# Deployment Guide — Everwise AI

This guide outlines production deployment, hardening, database migrations, and backup/recovery procedures for **Everwise**.

---

## 1. Architecture Topology

- **`frontend/`**: Static React + Vite SPA served behind Nginx / CDN (`HTTPS` required).
- **`backend/`**: NestJS REST API (`PORT=3000`, global prefix `/api/v1`) backed by PostgreSQL 16 and Redis 7.
- **`ai-service/`**: Private Python FastAPI sidecar (`PORT=8000`) with **zero direct database access**. Accessible only over internal network with `X-Internal-Service-Token`.
- **Object Storage**: Private S3-compatible bucket (or mounted encrypted volume `DOCUMENT_STORAGE_DIR`) for uploaded receipts and invoices.

---

## 2. Production Environment Variables

Never deploy with `.env.example` defaults. Set all secrets in your secret manager:
- `NODE_ENV=production`
- `DATABASE_URL` — PostgreSQL 16 connection string with TLS (`?sslmode=require`)
- `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` — minimum 32 cryptographically random bytes each
- `AI_INTERNAL_SERVICE_TOKEN` — shared secret between `backend` and `ai-service` (never exposed to browser)
- `CORS_ORIGINS` — strict allowlist of your production frontend origin(s)
- `LLM_PROVIDER` — `none` (deterministic GL-grounded mode), `openai`, or `anthropic` + `LLM_API_KEY`
- `DOCUMENT_STORAGE_DIR` — private persistent volume outside any static/public directory

---

## 3. Release & Migration Procedure

1. **Take a pre-deployment database snapshot** (`pg_dump`).
2. **Build containers/artifacts:**
   ```bash
   cd backend && npm ci && npx prisma generate && npm run build
   cd frontend && npm ci && npm run build
   ```
3. **Run idempotent migrations before routing traffic:**
   ```bash
   cd backend && npx prisma migrate deploy
   ```
4. **Seed system RBAC baseline (idempotent):**
   ```bash
   cd backend && npm run prisma:seed
   ```
5. **Verify readiness probes:**
   - Core Backend: `GET /api/v1/health/ready` -> `200 OK`
   - AI Service (internal): `GET http://ai-service:8000/health/ready` -> `200 OK`

---

## 4. Backup & Restore Drill

### Daily Encrypted Backup
```bash
pg_dump "$DATABASE_URL" -Fc -f "everwise_backup_$(date +%Y%m%d_%H%M%S).dump"
```

### Restore Verification (Staging)
```bash
createdb everwise_restore_test
pg_restore -d everwise_restore_test --no-owner --no-privileges everwise_backup_YYYYMMDD_HHMMSS.dump
psql everwise_restore_test -c "SELECT COUNT(*) FROM journal_entries WHERE status = 'POSTED';"
psql everwise_restore_test -c "SELECT COALESCE(SUM(debit_amount) - SUM(credit_amount), 0) AS gl_imbalance FROM journal_entry_lines;"
```
**Expected result:** `gl_imbalance = 0.0000`.

---

## 5. Security Checklist

- [ ] TLS termination enforced at reverse proxy (`HSTS` enabled, HTTP redirects to HTTPS).
- [ ] `ai-service` port `8000`, PostgreSQL `5432`/`5434`, and Redis `6379`/`6380` are **not** publicly exposed.
- [ ] Swagger `/api/docs` and FastAPI `/docs` disabled in production (`NODE_ENV=production`).
- [ ] Receipt uploads verified by magic bytes and stored under UUID keys outside web root.
- [ ] Accounting period immutability triggers (`journal_entries` & `journal_entry_lines`) remain enabled.
- [ ] Rate limiting (`ThrottlerModule`) and `helmet` headers verified active.

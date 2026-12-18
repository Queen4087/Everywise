# Setup Guide — Everwise AI

This guide covers local development setup for **Everwise** (`frontend/`, `backend/`, `ai-service/`, PostgreSQL, Redis, and MinIO).

---

## 1. Prerequisites

- **Node.js:** `v22+` (`npm 10+`)
- **Python:** `3.12+` (for running `ai-service` outside Docker)
- **Docker Desktop & Docker Compose v2**

---

## 2. Environment Configuration

1. Copy the template (never commit `.env`):
   ```bash
   cp .env.example .env
   ```
2. Replace placeholder secrets (`JWT_ACCESS_SECRET`, `AI_INTERNAL_SERVICE_TOKEN`, `POSTGRES_PASSWORD`, `S3_SECRET_KEY`) before any shared or production deployment.

---

## 3. Option A — Full Docker Compose Stack

```bash
docker compose up -d --build
```

Services exposed locally:
- **Frontend (React + Vite):** `http://localhost:5173`
- **Core Backend (NestJS):** `http://localhost:3000/api/v1` (Swagger at `http://localhost:3000/api/docs`)
- **Python AI Service (FastAPI):** `http://localhost:8000` (Docs at `http://localhost:8000/docs`)
- **S3-Compatible Object Storage (SeaweedFS S3):** `http://localhost:9000` (Master UI: `http://localhost:9333`)

---

## 4. Option B — Hybrid Local Development (Infra in Docker, Apps Local)

1. Start PostgreSQL, Redis, and S3 object storage:
   ```bash
   docker compose up -d postgres redis s3-storage
   ```
2. **Backend:**
   ```bash
   cd backend
   npm install
   npx prisma generate
   npx prisma migrate dev --name init_foundation
   npm run start:dev
   ```
3. **Python AI Service:**
   ```bash
   cd ai-service
   python -m venv .venv
   # Windows PowerShell: .venv\Scripts\Activate.ps1
   # macOS/Linux: source .venv/bin/activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload --port 8000
   ```
4. **Frontend:**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

---

## 5. Verification Commands

- **Backend unit tests & build:** `npm --prefix backend test && npm --prefix backend run build`
- **Frontend unit tests & build:** `npm --prefix frontend test && npm --prefix frontend run build`
- **AI Service tests:** `pytest` inside `ai-service/`
- **Readiness probe:** `GET http://localhost:3000/api/v1/health/ready`

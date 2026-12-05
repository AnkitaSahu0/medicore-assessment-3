# MediCore — Hospital, Appointment & Patient Care Management Platform

MediCore is a full-stack synthetic healthcare operations platform built with **Next.js App Router (TypeScript, Tailwind CSS, TanStack Query, React Hook Form, Zod)**, **Node.js + Express + Drizzle ORM + PostgreSQL**, **Python 3 + FastAPI + Pydantic**, and **Redis + BullMQ**.

> **Synthetic Data Notice:** This platform is an educational engineering project. Use synthetic data and sandbox credentials only. Do not store real patient PHI or real payment data.

## Quick Start (Local Development)

### Prerequisites
- Node.js 22+ (tested on Node 24)
- Python 3.11+ (`fastapi`, `uvicorn`, `pydantic`, `httpx`, `pytest`)
- Optional for containerized Postgres/Redis stack: Docker & Docker Compose

### 1. Configure Environment
```bash
cp .env.example .env
```

### 2. Install Dependencies & Build API
```bash
npm install
npm --workspace=apps/api run build
```

### 3. Start All Three Services
- **Express Core API (`:4000`)**:
  ```bash
  npm --workspace=apps/api run start
  ```
- **Python FastAPI Analytics (`:8000`)**:
  ```bash
  cd services/analytics && uvicorn app.main:app --port 8000
  ```
- **Next.js Frontend (`:3000`)**:
  ```bash
  npm --workspace=apps/web run dev
  ```

## Docker Compose (Production-Like Stack)
```bash
docker compose up --build -d
```

## Automated Verification Commands
- **Express API Integration & Security Suite**: `npm --workspace=apps/api test`
- **FastAPI Analytics Tests & Benchmark**: `cd services/analytics && pytest -v && python benchmark.py`
- **Frontend Tests & Build**: `npm --workspace=apps/web test && npm --workspace=apps/web run build`

## Documentation & Diagrams
- [Architecture, Service Boundaries & ER Diagrams](file:///e:/Assessment-3/docs/architecture.md)
- [OpenAPI Specification](file:///e:/Assessment-3/docs/api/openapi.yaml) (also served live at `http://localhost:4000/api/v1/docs`)
- [Postman Collection](file:///e:/Assessment-3/docs/postman/medicore.postman_collection.json)
- [Deployment, Backups & Incident Contacts](file:///e:/Assessment-3/docs/DEPLOYMENT.md)
- [Incident Simulation Runbook](file:///e:/Assessment-3/docs/INCIDENT_RUNBOOK.md)
- [15 Assessments Traceability Matrix](file:///e:/Assessment-3/docs/ASSESSMENTS.md)

# MediCore System Architecture & Data Design

## 1. Service Boundaries & Ownership

| Service | Runtime | Responsibility | Authoritative Data |
| --- | --- | --- | --- |
| `apps/web` | Next.js 15 App Router (TypeScript) | Role-scoped UI, form validation, TanStack Query cache | None (stateless presentation) |
| `apps/api` | Node.js + Express + Drizzle ORM | Auth/JWT rotation, RBAC/consent enforcement, transactional clinical & billing state, FHIR R4 exchange | PostgreSQL 16 (21 relational tables) |
| `services/analytics` | Python 3 + FastAPI + Pydantic | Synthetic lab dataset validation, wait-time, utilization, turnaround analytics (non-diagnostic) | None (stateless computation) |
| Redis + BullMQ | Redis 7 | Idempotent notification outbox & retry-safe job queue (with in-process fallback locally) | Ephemeral job state; dead letters in `job_failures` |

## 2. System & Data-Flow Diagram

```mermaid
flowchart LR
  Browser[Next.js Web UI :3000] -->|HTTPS / JWT + Cookies| Proxy[Nginx TLS Proxy]
  Proxy -->|/api/v1/*| API[Express Core API :4000]
  API -->|SQL Transactions / Locks| PG[(PostgreSQL 16 Private)]
  API -->|Idempotent Jobs| Redis[(Redis / BullMQ)]
  API -->|Operational Telemetry| Py[FastAPI Analytics :8000]
  API -->|FHIR R4 JSON| FHIR[External FHIR Endpoint / Sandbox]
```

## 3. Core Database Entity-Relationship Diagram

```mermaid
erDiagram
  USERS ||--o| PATIENTS : "patient account"
  USERS ||--o| PROVIDERS : "clinician profile"
  DEPARTMENTS ||--o{ PROVIDERS : "employs"
  PROVIDERS ||--o{ PROVIDER_SCHEDULES : "weekly slots"
  PATIENTS ||--o{ CONSENTS : "grants/revokes"
  PATIENTS ||--o{ APPOINTMENTS : "books"
  PROVIDERS ||--o{ APPOINTMENTS : "attends"
  APPOINTMENTS ||--o| ENCOUNTERS : "initiates"
  ENCOUNTERS ||--o{ DIAGNOSES : "records"
  ENCOUNTERS ||--o{ PRESCRIPTIONS : "orders"
  ENCOUNTERS ||--o{ LAB_ORDERS : "orders"
  LAB_ORDERS ||--o| LAB_RESULTS : "produces"
  PATIENTS ||--o{ INVOICES : "billed"
  INVOICES ||--o{ INVOICE_ITEMS : "itemized"
  INVOICES ||--o{ PAYMENTS : "settled by"
  USERS ||--o{ AUDIT_LOGS : "audited"
```

## 4. Concurrency & Integrity Trade-Offs

- **Appointment Overlap Prevention**: Combines `SELECT ... FROM providers WHERE id = $1 FOR UPDATE` inside a PostgreSQL transaction with an explicit overlap check and a database `BEFORE INSERT OR UPDATE` trigger (`fn_prevent_overlapping_appointments`). Trade-off: per-provider serialization avoids race conditions under simultaneous booking bursts with minimal contention across different doctors.
- **Lab Patient-Match Guard**: Both the API service and PostgreSQL trigger `fn_verify_lab_result_patient_match` verify `lab_results.patient_id == lab_orders.patient_id` so results can never be attached to the wrong patient.
- **Local vs Production Database Driver**: Production/Docker uses PostgreSQL 16 (`DATABASE_DRIVER=postgres`); zero-config local evaluation supports `DATABASE_DRIVER=pgmem` using the exact same Drizzle schema and SQL DDL.

# MediCore — 15 Mandatory Assessments Traceability Matrix

| Assessment | Scope | Implementation Evidence | Verification |
| --- | --- | --- | --- |
| 01 | Healthcare role-based frontend | `apps/web/src/app/page.tsx`, `login`, `register`, `portal/*` (7 roles) | `apps/web/src/tests/role-routing.test.mjs`, `next build` |
| 02 | Hospital backend APIs | `apps/api/src/modules/{auth,departments,patients,appointments,encounters,prescriptions,labs,billing,fhir,admin}` | `apps/api/tests/api.integration.test.mjs` |
| 03 | Clinical relational database | `apps/api/src/db/schema.ts`, `migrations/0001_initial.sql` (21 tables + triggers) | `api.integration.test.mjs` |
| 04 | Clinical data security | `apps/api/src/services/authorization.service.ts`, `audit.service.ts`, JWT rotation | IDOR, RBAC & consent tests |
| 05 | Python clinical data processing | `services/analytics/app/processor.py`, `sample_data/`, `benchmark.py` | `pytest -v` + 10k-row benchmark |
| 06 | FastAPI clinical analytics | `services/analytics/app/main.py` (non-diagnostic operational endpoints) | `services/analytics/tests/test_analytics.py` |
| 07 | Appointment & care workflow engine | Overlap lock, TZ slot availability, waitlist auto-offer, Rx & lab state machines | `api.integration.test.mjs` |
| 08 | Healthcare interoperability | `apps/api/src/modules/fhir/fhir.routes.ts` + `notification.service.ts` | FHIR export/consent test + outbox logs |
| 09 | Docker healthcare environment | `docker-compose.yml`, 3 non-root `Dockerfile`s, internal DB network | `docker-compose.yml` healthchecks & volumes |
| 10 | Git & clinical change review | `.github/CODEOWNERS`, `.github/PULL_REQUEST_TEMPLATE.md` | Governance review rules |
| 11 | Healthcare CI/CD | `.github/workflows/ci.yml`, `.github/workflows/release.yml` | Automated test/audit/release gates |
| 12 | Privacy & workflow testing | `apps/api/tests/api.integration.test.mjs`, `test_analytics.py`, `role-routing.test.mjs` | All test suites passing |
| 13 | Healthcare API documentation | `docs/api/openapi.yaml`, `/api/v1/docs` Swagger UI, `docs/postman/medicore.postman_collection.json` | Live Swagger & Postman spec |
| 14 | Secure hospital deployment | `docs/DEPLOYMENT.md`, `infra/nginx/medicore.conf`, `infra/scripts/backup-restore-check.sh` | TLS + backup/restore validation |
| 15 | Healthcare incident simulation | `docs/INCIDENT_RUNBOOK.md`, DB triggers, audit logs, dead-letter recovery | Regression tests across 5 incidents |

## Known Limitations & Sandbox Boundaries
- Email/SMS notifications and payment methods operate in explicit **sandbox mode** (`NOTIFICATION_SANDBOX_MODE=true`, `card_sandbox` / `insurance_sandbox`) for synthetic assessment safety.
- External FHIR forwarding is optional (`FHIR_EXTERNAL_URL`); when unset, FHIR R4 resources are validated and logged locally in `fhir_sync_logs`.
- Local zero-config runs default to `DATABASE_DRIVER=pgmem` and `REDIS_ENABLED=false`; full container/production runs use PostgreSQL 16 + Redis 7 via `docker-compose.yml`.

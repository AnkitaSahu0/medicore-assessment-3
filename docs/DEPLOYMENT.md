# MediCore Deployment, Security & Operations Guide (Assessment 14)

## 1. Environment Separation
- **Local (`APP_ENV=local`)**: Runs with `DATABASE_DRIVER=pgmem` (or local Postgres) and `REDIS_ENABLED=false` (in-process retry-safe queue).
- **Staging / Production (`APP_ENV=docker` / `production`)**: Uses `docker-compose.yml` with private `internal: true` network isolating PostgreSQL 16 and Redis 7 from the public edge network. All containers run as non-root `medicore` users.

## 2. TLS / HTTPS Reverse Proxy
- See [medicore.conf](file:///e:/Assessment-3/infra/nginx/medicore.conf) for HTTP→HTTPS redirect, TLSv1.2/1.3, HSTS, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff`.

## 3. Secret Management
- Never commit `.env` files. Populate `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `POSTGRES_PASSWORD`, and `ANALYTICS_API_KEY` via CI/CD or host secret manager (minimum 32-byte random hex values).

## 4. Backup & Restore Validation
- Automated verification script: [backup-restore-check.sh](file:///e:/Assessment-3/infra/scripts/backup-restore-check.sh).
- Performs `pg_dump | gzip`, archive integrity test (`gzip -t`), restores into a disposable `medicore_restore_verify` database, validates row counts across `users` and `audit_logs`, and drops the temporary verification database.

## 5. Audit Retention & Monitoring
- `audit_logs` are append-only in application paths and retained for minimum 7 years in production archival storage.
- Health & readiness endpoints:
  - API: `GET /health`, `GET /ready`, `GET /metrics`
  - Analytics: `GET /health`, `GET /ready`

## 6. Incident Contacts (Synthetic Assessment Roster)
- **Primary On-Call Engineering**: `oncall-eng@medicore.hospital`
- **Clinical Safety & Privacy Officer**: `privacy-officer@medicore.hospital`
- **Database Operations**: `dba-oncall@medicore.hospital`

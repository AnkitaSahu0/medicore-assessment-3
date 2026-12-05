#!/usr/bin/env bash
set -euo pipefail

# MediCore PostgreSQL Backup & Restore Validation Script (Assessment 14)
BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/medicore_${TIMESTAMP}.sql.gz"
PG_CONTAINER="${PG_CONTAINER:-medicore-postgres-1}"
PG_USER="${POSTGRES_USER:-medicore}"
PG_DB="${POSTGRES_DB:-medicore}"

mkdir -p "${BACKUP_DIR}"

echo "[1/4] Creating compressed PostgreSQL logical backup -> ${BACKUP_FILE}"
docker exec "${PG_CONTAINER}" pg_dump -U "${PG_USER}" -d "${PG_DB}" | gzip > "${BACKUP_FILE}"

echo "[2/4] Verifying archive integrity"
gzip -t "${BACKUP_FILE}"

echo "[3/4] Performing isolated restore check into temporary database medicore_restore_verify"
docker exec "${PG_CONTAINER}" psql -U "${PG_USER}" -d postgres -c "DROP DATABASE IF EXISTS medicore_restore_verify;"
docker exec "${PG_CONTAINER}" psql -U "${PG_USER}" -d postgres -c "CREATE DATABASE medicore_restore_verify;"
gunzip -c "${BACKUP_FILE}" | docker exec -i "${PG_CONTAINER}" psql -U "${PG_USER}" -d medicore_restore_verify >/dev/null

echo "[4/4] Verifying row counts in restored database"
docker exec "${PG_CONTAINER}" psql -U "${PG_USER}" -d medicore_restore_verify -c "SELECT count(*) AS users_count FROM users; SELECT count(*) AS audit_count FROM audit_logs;"
docker exec "${PG_CONTAINER}" psql -U "${PG_USER}" -d postgres -c "DROP DATABASE medicore_restore_verify;"

echo "Backup & restore validation succeeded: ${BACKUP_FILE}"

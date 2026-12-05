# MediCore Incident Simulation & Investigation Runbook (Assessment 15)

All 5 required incident scenarios below are reproducible and covered by automated regression tests or diagnostic procedures.

## Incident 1: Unauthorized Cross-Patient Record Access (IDOR)
- **Symptom**: Patient A attempts `GET /api/v1/patients/<PatientB_ID>`.
- **Investigation**: Query `GET /api/v1/admin/audit-logs?outcome=deny` and inspect structured Pino logs by `x-request-id`.
- **Root Cause & Control**: `assertPatientAccess` compares `patient.userId !== actor.sub`, returns `403 FORBIDDEN`, and records `outcome: 'deny'` with reason `"Cross-patient access attempt blocked (IDOR protection)"`.
- **Regression Test**: `apps/api/tests/api.integration.test.mjs` — `"prevents cross-patient IDOR access and records deny in audit_logs"`.

## Incident 2: Concurrent Overlapping Doctor Appointment
- **Symptom**: Two receptionists or patients attempt to book overlapping slots for Dr. Arjun Mehta simultaneously.
- **Investigation**: API logs return `409 APPOINTMENT_CONFLICT` with `x-request-id`.
- **Root Cause & Control**: Transaction locks the `providers` row (`FOR UPDATE` in PostgreSQL), runs an overlap query, and is backed by trigger `fn_prevent_overlapping_appointments`.
- **Regression Test**: `apps/api/tests/api.integration.test.mjs` — `"prevents overlapping doctor appointments and supports waiting-list offer on cancellation"`.

## Incident 3: Delayed or Failed Sandbox Notifications
- **Symptom**: Patient did not receive appointment confirmation or lab result alert.
- **Investigation**: Check `GET /api/v1/admin/notifications` and `GET /api/v1/admin/job-failures`.
- **Recovery Path**: Fix transient failure and invoke `POST /api/v1/admin/notifications/:id/retry` (idempotent on `idempotency_key`, preventing duplicate sends).

## Incident 4: Database Outage / Dependency Loss
- **Symptom**: `/ready` returns `503 not_ready` while `/health` remains `200 ok`.
- **Investigation**: Inspect API container logs for DB connection errors and verify PostgreSQL container health (`pg_isready`).
- **Prevention**: Connection pool timeout (`5000ms`), Docker `depends_on: condition: service_healthy`, and automated backup/restore verification.

## Incident 5: Incorrect Lab Result Association
- **Symptom**: Lab technician submits a result payload referencing a different `patientId` than the originating `lab_order`.
- **Root Cause & Control**: Rejected at API validation (`400 Patient ID mismatch`) AND blocked at the PostgreSQL layer by trigger `fn_verify_lab_result_patient_match`.
- **Regression Test**: `apps/api/tests/api.integration.test.mjs` — `"enforces controlled encounter, prescription, lab patient-match, and billing workflows"`.

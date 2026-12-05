-- MediCore Initial PostgreSQL Schema Migration (0001)
-- Enforces clinical data integrity, constraints, indexes, and relationship safety.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(40) NOT NULL CHECK (role IN ('patient', 'receptionist', 'doctor', 'nurse', 'lab_technician', 'billing_officer', 'admin')),
  full_name VARCHAR(160) NOT NULL,
  phone VARCHAR(40),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users(email);
CREATE INDEX IF NOT EXISTS users_role_idx ON users(role);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  replaced_by_token_id UUID,
  user_agent TEXT,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS refresh_tokens_hash_idx ON refresh_tokens(token_hash);
CREATE INDEX IF NOT EXISTS refresh_tokens_user_idx ON refresh_tokens(user_id);

CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) NOT NULL,
  name VARCHAR(140) NOT NULL,
  description TEXT NOT NULL,
  floor_location VARCHAR(80) NOT NULL,
  phone_ext VARCHAR(20) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS departments_code_idx ON departments(code);

CREATE TABLE IF NOT EXISTS providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  specialty VARCHAR(120) NOT NULL,
  license_number VARCHAR(64) NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  consultation_fee_cents INTEGER NOT NULL DEFAULT 12000 CHECK (consultation_fee_cents >= 0),
  slot_duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK (slot_duration_minutes BETWEEN 10 AND 180),
  bio TEXT NOT NULL DEFAULT '',
  is_accepting_patients BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS providers_user_idx ON providers(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS providers_license_idx ON providers(license_number);
CREATE INDEX IF NOT EXISTS providers_dept_idx ON providers(department_id);

CREATE TABLE IF NOT EXISTS provider_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time VARCHAR(8) NOT NULL,
  end_time VARCHAR(8) NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (start_time < end_time)
);
CREATE INDEX IF NOT EXISTS provider_schedules_provider_day_idx ON provider_schedules(provider_id, day_of_week);

CREATE TABLE IF NOT EXISTS patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  mrn VARCHAR(40) NOT NULL,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NOT NULL,
  date_of_birth DATE NOT NULL,
  gender VARCHAR(32) NOT NULL,
  blood_group VARCHAR(12),
  phone VARCHAR(40) NOT NULL,
  email VARCHAR(255) NOT NULL,
  address TEXT NOT NULL,
  emergency_contact_name VARCHAR(120) NOT NULL,
  emergency_contact_phone VARCHAR(40) NOT NULL,
  allergies TEXT NOT NULL DEFAULT 'None reported',
  insurance_provider VARCHAR(120),
  insurance_policy_no VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS patients_mrn_idx ON patients(mrn);
CREATE UNIQUE INDEX IF NOT EXISTS patients_user_idx ON patients(user_id);
CREATE INDEX IF NOT EXISTS patients_name_idx ON patients(last_name, first_name);

CREATE TABLE IF NOT EXISTS consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  scope VARCHAR(64) NOT NULL CHECK (scope IN ('clinical_records', 'lab_results', 'prescriptions', 'fhir_exchange', 'billing_details')),
  granted_to_role VARCHAR(40),
  granted_to_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'granted' CHECK (status IN ('granted', 'revoked')),
  purpose TEXT NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  updated_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS consents_patient_scope_idx ON consents(patient_id, scope, status);

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  status VARCHAR(32) NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show')),
  reason TEXT NOT NULL,
  notes TEXT,
  idempotency_key VARCHAR(128),
  booked_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS appointments_provider_time_idx ON appointments(provider_id, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS appointments_patient_time_idx ON appointments(patient_id, starts_at);
CREATE UNIQUE INDEX IF NOT EXISTS appointments_idempotency_idx ON appointments(idempotency_key);

CREATE TABLE IF NOT EXISTS waiting_list (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  preferred_date DATE NOT NULL,
  priority VARCHAR(24) NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine', 'urgent')),
  status VARCHAR(24) NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'offered', 'converted', 'cancelled')),
  notes TEXT,
  promoted_appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS waiting_list_provider_status_idx ON waiting_list(provider_id, status, preferred_date);

CREATE TABLE IF NOT EXISTS encounters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
  nurse_id UUID REFERENCES users(id) ON DELETE SET NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'arrived' CHECK (status IN ('arrived', 'triaged', 'in_consultation', 'completed', 'cancelled')),
  chief_complaint TEXT NOT NULL,
  vitals_json JSONB,
  triage_notes TEXT,
  clinical_notes TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS encounters_appointment_idx ON encounters(appointment_id);
CREATE INDEX IF NOT EXISTS encounters_patient_idx ON encounters(patient_id, created_at);
CREATE INDEX IF NOT EXISTS encounters_provider_idx ON encounters(provider_id, status);

CREATE TABLE IF NOT EXISTS diagnoses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id UUID NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  recorded_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  icd10_code VARCHAR(24) NOT NULL,
  description TEXT NOT NULL,
  severity VARCHAR(24) NOT NULL DEFAULT 'moderate' CHECK (severity IN ('mild', 'moderate', 'severe')),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS diagnoses_encounter_idx ON diagnoses(encounter_id);
CREATE INDEX IF NOT EXISTS diagnoses_patient_idx ON diagnoses(patient_id);

CREATE TABLE IF NOT EXISTS prescriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id UUID NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  prescriber_id UUID NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
  medication_name VARCHAR(160) NOT NULL,
  rxnorm_code VARCHAR(32),
  dosage VARCHAR(80) NOT NULL,
  frequency VARCHAR(80) NOT NULL,
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  instructions TEXT NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'signed', 'dispensed', 'cancelled')),
  signed_at TIMESTAMPTZ,
  dispensed_at TIMESTAMPTZ,
  dispensed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS prescriptions_patient_idx ON prescriptions(patient_id, status);
CREATE INDEX IF NOT EXISTS prescriptions_encounter_idx ON prescriptions(encounter_id);

CREATE TABLE IF NOT EXISTS lab_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id UUID NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  ordered_by_provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
  test_code VARCHAR(40) NOT NULL,
  test_name VARCHAR(160) NOT NULL,
  specimen_type VARCHAR(64) NOT NULL,
  priority VARCHAR(24) NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine', 'urgent', 'stat')),
  status VARCHAR(24) NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'collected', 'processing', 'verified', 'cancelled')),
  clinical_indication TEXT NOT NULL DEFAULT '',
  collected_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  verified_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS lab_orders_patient_idx ON lab_orders(patient_id, status);
CREATE INDEX IF NOT EXISTS lab_orders_status_idx ON lab_orders(status, priority);

CREATE TABLE IF NOT EXISTS lab_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_order_id UUID NOT NULL REFERENCES lab_orders(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  value_numeric NUMERIC(12, 4),
  value_text TEXT NOT NULL,
  unit VARCHAR(40) NOT NULL,
  reference_low NUMERIC(12, 4),
  reference_high NUMERIC(12, 4),
  abnormal_flag VARCHAR(24) NOT NULL DEFAULT 'normal' CHECK (abnormal_flag IN ('normal', 'low', 'high', 'critical')),
  technician_notes TEXT,
  entered_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  verified_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS lab_results_order_idx ON lab_results(lab_order_id);
CREATE INDEX IF NOT EXISTS lab_results_patient_idx ON lab_results(patient_id);

CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number VARCHAR(40) NOT NULL,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  encounter_id UUID REFERENCES encounters(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'issued' CHECK (status IN ('draft', 'issued', 'partially_paid', 'paid', 'void')),
  subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  paid_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
  due_date DATE NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ,
  created_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_number_idx ON invoices(invoice_number);
CREATE INDEX IF NOT EXISTS invoices_patient_idx ON invoices(patient_id, status);

CREATE TABLE IF NOT EXISTS invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description VARCHAR(200) NOT NULL,
  category VARCHAR(32) NOT NULL CHECK (category IN ('consultation', 'laboratory', 'medication', 'procedure', 'facility')),
  reference_id UUID,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0)
);
CREATE INDEX IF NOT EXISTS invoice_items_invoice_idx ON invoice_items(invoice_id);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method VARCHAR(32) NOT NULL CHECK (method IN ('card_sandbox', 'insurance_sandbox', 'bank_transfer', 'cash')),
  reference_code VARCHAR(80) NOT NULL,
  idempotency_key VARCHAR(128),
  recorded_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS payments_invoice_idx ON payments(invoice_id);
CREATE UNIQUE INDEX IF NOT EXISTS payments_idempotency_idx ON payments(idempotency_key);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id VARCHAR(64) NOT NULL,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_role VARCHAR(40) NOT NULL,
  action VARCHAR(80) NOT NULL,
  resource_type VARCHAR(64) NOT NULL,
  resource_id VARCHAR(80),
  patient_id UUID REFERENCES patients(id) ON DELETE SET NULL,
  outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('allow', 'deny', 'error')),
  reason TEXT,
  metadata_json JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_logs_patient_idx ON audit_logs(patient_id, created_at);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON audit_logs(actor_user_id, created_at);
CREATE INDEX IF NOT EXISTS audit_logs_outcome_idx ON audit_logs(outcome, created_at);

CREATE TABLE IF NOT EXISTS fhir_sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_type VARCHAR(32) NOT NULL CHECK (resource_type IN ('Patient', 'Appointment', 'Encounter', 'Observation')),
  local_resource_id UUID NOT NULL,
  fhir_resource_id VARCHAR(120),
  direction VARCHAR(16) NOT NULL CHECK (direction IN ('outbound', 'inbound')),
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'synced', 'failed')),
  idempotency_key VARCHAR(128) NOT NULL,
  payload_json JSONB NOT NULL,
  response_code INTEGER,
  error_message TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS fhir_sync_idempotency_idx ON fhir_sync_logs(idempotency_key);
CREATE INDEX IF NOT EXISTS fhir_sync_resource_idx ON fhir_sync_logs(resource_type, local_resource_id);

CREATE TABLE IF NOT EXISTS notification_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  recipient_contact VARCHAR(160) NOT NULL,
  channel VARCHAR(16) NOT NULL CHECK (channel IN ('email', 'sms')),
  template_name VARCHAR(64) NOT NULL,
  subject VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  idempotency_key VARCHAR(128) NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS notification_idempotency_idx ON notification_outbox(idempotency_key);
CREATE INDEX IF NOT EXISTS notification_status_idx ON notification_outbox(status, scheduled_for);

CREATE TABLE IF NOT EXISTS job_failures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_name VARCHAR(80) NOT NULL,
  job_id VARCHAR(120) NOT NULL,
  job_name VARCHAR(80) NOT NULL,
  payload_json JSONB NOT NULL,
  error_message TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS job_failures_queue_idx ON job_failures(queue_name, resolved_at);

-- Database-level guard: prevent overlapping active appointments for the same provider
CREATE OR REPLACE FUNCTION fn_prevent_overlapping_appointments()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status NOT IN ('cancelled', 'no_show') THEN
    IF EXISTS (
      SELECT 1 FROM appointments a
      WHERE a.provider_id = NEW.provider_id
        AND a.id <> NEW.id
        AND a.status NOT IN ('cancelled', 'no_show')
        AND a.starts_at < NEW.ends_at
        AND a.ends_at > NEW.starts_at
    ) THEN
      RAISE EXCEPTION 'APPOINTMENT_CONFLICT: Provider already has an overlapping appointment during this time window'
        USING ERRCODE = '23P01';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_overlapping_appointments ON appointments;
CREATE TRIGGER trg_prevent_overlapping_appointments
BEFORE INSERT OR UPDATE ON appointments
FOR EACH ROW EXECUTE FUNCTION fn_prevent_overlapping_appointments();

-- Database-level guard: prevent associating a lab result with a different patient than the lab order
CREATE OR REPLACE FUNCTION fn_verify_lab_result_patient_match()
RETURNS TRIGGER AS $$
DECLARE
  order_patient_id UUID;
BEGIN
  SELECT patient_id INTO order_patient_id FROM lab_orders WHERE id = NEW.lab_order_id;
  IF order_patient_id IS NULL THEN
    RAISE EXCEPTION 'LAB_ORDER_NOT_FOUND: Lab order % does not exist', NEW.lab_order_id;
  END IF;
  IF NEW.patient_id <> order_patient_id THEN
    RAISE EXCEPTION 'PATIENT_MISMATCH: Lab result patient_id (%) does not match lab_order patient_id (%)',
      NEW.patient_id, order_patient_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_verify_lab_result_patient_match ON lab_results;
CREATE TRIGGER trg_verify_lab_result_patient_match
BEFORE INSERT OR UPDATE ON lab_results
FOR EACH ROW EXECUTE FUNCTION fn_verify_lab_result_patient_match();

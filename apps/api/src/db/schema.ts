import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  timestamp,
  date,
  numeric,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    role: varchar('role', { length: 40 }).notNull(), // patient | receptionist | doctor | nurse | lab_technician | billing_officer | admin
    fullName: varchar('full_name', { length: 160 }).notNull(),
    phone: varchar('phone', { length: 40 }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_email_idx').on(t.email), index('users_role_idx').on(t.role)]
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    replacedByTokenId: uuid('replaced_by_token_id'),
    userAgent: text('user_agent'),
    ipAddress: varchar('ip_address', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('refresh_tokens_hash_idx').on(t.tokenHash),
    index('refresh_tokens_user_idx').on(t.userId),
  ]
);

export const departments = pgTable(
  'departments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 32 }).notNull(),
    name: varchar('name', { length: 140 }).notNull(),
    description: text('description').notNull(),
    floorLocation: varchar('floor_location', { length: 80 }).notNull(),
    phoneExt: varchar('phone_ext', { length: 20 }).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('departments_code_idx').on(t.code)]
);

export const providers = pgTable(
  'providers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    specialty: varchar('specialty', { length: 120 }).notNull(),
    licenseNumber: varchar('license_number', { length: 64 }).notNull(),
    timezone: varchar('timezone', { length: 64 }).notNull().default('UTC'),
    consultationFeeCents: integer('consultation_fee_cents').notNull().default(12000),
    slotDurationMinutes: integer('slot_duration_minutes').notNull().default(30),
    bio: text('bio').notNull().default(''),
    isAcceptingPatients: boolean('is_accepting_patients').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('providers_user_idx').on(t.userId),
    uniqueIndex('providers_license_idx').on(t.licenseNumber),
    index('providers_dept_idx').on(t.departmentId),
  ]
);

export const providerSchedules = pgTable(
  'provider_schedules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'cascade' }),
    dayOfWeek: integer('day_of_week').notNull(), // 0 (Sun) - 6 (Sat)
    startTime: varchar('start_time', { length: 8 }).notNull(), // HH:MM
    endTime: varchar('end_time', { length: 8 }).notNull(), // HH:MM
    timezone: varchar('timezone', { length: 64 }).notNull().default('UTC'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('provider_schedules_provider_day_idx').on(t.providerId, t.dayOfWeek)]
);

export const patients = pgTable(
  'patients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    mrn: varchar('mrn', { length: 40 }).notNull(),
    firstName: varchar('first_name', { length: 80 }).notNull(),
    lastName: varchar('last_name', { length: 80 }).notNull(),
    dateOfBirth: date('date_of_birth').notNull(),
    gender: varchar('gender', { length: 32 }).notNull(),
    bloodGroup: varchar('blood_group', { length: 12 }),
    phone: varchar('phone', { length: 40 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    address: text('address').notNull(),
    emergencyContactName: varchar('emergency_contact_name', { length: 120 }).notNull(),
    emergencyContactPhone: varchar('emergency_contact_phone', { length: 40 }).notNull(),
    allergies: text('allergies').notNull().default('None reported'),
    insuranceProvider: varchar('insurance_provider', { length: 120 }),
    insurancePolicyNo: varchar('insurance_policy_no', { length: 80 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('patients_mrn_idx').on(t.mrn),
    uniqueIndex('patients_user_idx').on(t.userId),
    index('patients_name_idx').on(t.lastName, t.firstName),
  ]
);

export const consents = pgTable(
  'consents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    scope: varchar('scope', { length: 64 }).notNull(), // clinical_records | lab_results | prescriptions | fhir_exchange | billing_details
    grantedToRole: varchar('granted_to_role', { length: 40 }),
    grantedToUserId: uuid('granted_to_user_id').references(() => users.id, { onDelete: 'set null' }),
    status: varchar('status', { length: 24 }).notNull().default('granted'), // granted | revoked
    purpose: text('purpose').notNull(),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    updatedByUserId: uuid('updated_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
  },
  (t) => [
    index('consents_patient_scope_idx').on(t.patientId, t.scope, t.status),
  ]
);

export const appointments = pgTable(
  'appointments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'restrict' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    timezone: varchar('timezone', { length: 64 }).notNull().default('UTC'),
    status: varchar('status', { length: 32 }).notNull().default('scheduled'), // scheduled | checked_in | in_progress | completed | cancelled | no_show
    reason: text('reason').notNull(),
    notes: text('notes'),
    idempotencyKey: varchar('idempotency_key', { length: 128 }),
    bookedByUserId: uuid('booked_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    cancelledReason: text('cancelled_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('appointments_provider_time_idx').on(t.providerId, t.startsAt, t.endsAt),
    index('appointments_patient_time_idx').on(t.patientId, t.startsAt),
    uniqueIndex('appointments_idempotency_idx').on(t.idempotencyKey),
  ]
);

export const waitingList = pgTable(
  'waiting_list',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    preferredDate: date('preferred_date').notNull(),
    priority: varchar('priority', { length: 24 }).notNull().default('routine'), // routine | urgent
    status: varchar('status', { length: 24 }).notNull().default('waiting'), // waiting | offered | converted | cancelled
    notes: text('notes'),
    promotedAppointmentId: uuid('promoted_appointment_id').references(() => appointments.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('waiting_list_provider_status_idx').on(t.providerId, t.status, t.preferredDate)]
);

export const encounters = pgTable(
  'encounters',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    appointmentId: uuid('appointment_id').references(() => appointments.id, { onDelete: 'set null' }),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'restrict' }),
    nurseId: uuid('nurse_id').references(() => users.id, { onDelete: 'set null' }),
    status: varchar('status', { length: 32 }).notNull().default('arrived'), // arrived | triaged | in_consultation | completed | cancelled
    chiefComplaint: text('chief_complaint').notNull(),
    vitalsJson: jsonb('vitals_json').$type<{
      bloodPressure?: string;
      heartRateBpm?: number;
      temperatureC?: number;
      spo2Pct?: number;
      respiratoryRate?: number;
      weightKg?: number;
    }>(),
    triageNotes: text('triage_notes'),
    clinicalNotes: text('clinical_notes'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('encounters_appointment_idx').on(t.appointmentId),
    index('encounters_patient_idx').on(t.patientId, t.createdAt),
    index('encounters_provider_idx').on(t.providerId, t.status),
  ]
);

export const diagnoses = pgTable(
  'diagnoses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    encounterId: uuid('encounter_id')
      .notNull()
      .references(() => encounters.id, { onDelete: 'cascade' }),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    recordedByUserId: uuid('recorded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    icd10Code: varchar('icd10_code', { length: 24 }).notNull(),
    description: text('description').notNull(),
    severity: varchar('severity', { length: 24 }).notNull().default('moderate'), // mild | moderate | severe
    isPrimary: boolean('is_primary').notNull().default(false),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('diagnoses_encounter_idx').on(t.encounterId), index('diagnoses_patient_idx').on(t.patientId)]
);

export const prescriptions = pgTable(
  'prescriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    encounterId: uuid('encounter_id')
      .notNull()
      .references(() => encounters.id, { onDelete: 'cascade' }),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    prescriberId: uuid('prescriber_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'restrict' }),
    medicationName: varchar('medication_name', { length: 160 }).notNull(),
    rxnormCode: varchar('rxnorm_code', { length: 32 }),
    dosage: varchar('dosage', { length: 80 }).notNull(),
    frequency: varchar('frequency', { length: 80 }).notNull(),
    durationDays: integer('duration_days').notNull(),
    quantity: integer('quantity').notNull(),
    instructions: text('instructions').notNull().default(''),
    status: varchar('status', { length: 24 }).notNull().default('draft'), // draft | signed | dispensed | cancelled
    signedAt: timestamp('signed_at', { withTimezone: true }),
    dispensedAt: timestamp('dispensed_at', { withTimezone: true }),
    dispensedByUserId: uuid('dispensed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('prescriptions_patient_idx').on(t.patientId, t.status),
    index('prescriptions_encounter_idx').on(t.encounterId),
  ]
);

export const labOrders = pgTable(
  'lab_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    encounterId: uuid('encounter_id')
      .notNull()
      .references(() => encounters.id, { onDelete: 'cascade' }),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    orderedByProviderId: uuid('ordered_by_provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'restrict' }),
    testCode: varchar('test_code', { length: 40 }).notNull(),
    testName: varchar('test_name', { length: 160 }).notNull(),
    specimenType: varchar('specimen_type', { length: 64 }).notNull(),
    priority: varchar('priority', { length: 24 }).notNull().default('routine'), // routine | urgent | stat
    status: varchar('status', { length: 24 }).notNull().default('ordered'), // ordered | collected | processing | verified | cancelled
    clinicalIndication: text('clinical_indication').notNull().default(''),
    collectedAt: timestamp('collected_at', { withTimezone: true }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('lab_orders_patient_idx').on(t.patientId, t.status),
    index('lab_orders_status_idx').on(t.status, t.priority),
  ]
);

export const labResults = pgTable(
  'lab_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    labOrderId: uuid('lab_order_id')
      .notNull()
      .references(() => labOrders.id, { onDelete: 'cascade' }),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    valueNumeric: numeric('value_numeric', { precision: 12, scale: 4 }),
    valueText: text('value_text').notNull(),
    unit: varchar('unit', { length: 40 }).notNull(),
    referenceLow: numeric('reference_low', { precision: 12, scale: 4 }),
    referenceHigh: numeric('reference_high', { precision: 12, scale: 4 }),
    abnormalFlag: varchar('abnormal_flag', { length: 24 }).notNull().default('normal'), // normal | low | high | critical
    technicianNotes: text('technician_notes'),
    enteredByUserId: uuid('entered_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('lab_results_order_idx').on(t.labOrderId),
    index('lab_results_patient_idx').on(t.patientId),
  ]
);

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceNumber: varchar('invoice_number', { length: 40 }).notNull(),
    patientId: uuid('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    encounterId: uuid('encounter_id').references(() => encounters.id, { onDelete: 'set null' }),
    status: varchar('status', { length: 24 }).notNull().default('issued'), // draft | issued | partially_paid | paid | void
    subtotalCents: integer('subtotal_cents').notNull(),
    taxCents: integer('tax_cents').notNull().default(0),
    discountCents: integer('discount_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull(),
    paidCents: integer('paid_cents').notNull().default(0),
    dueDate: date('due_date').notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('invoices_number_idx').on(t.invoiceNumber),
    index('invoices_patient_idx').on(t.patientId, t.status),
  ]
);

export const invoiceItems = pgTable(
  'invoice_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    description: varchar('description', { length: 200 }).notNull(),
    category: varchar('category', { length: 32 }).notNull(), // consultation | laboratory | medication | procedure | facility
    referenceId: uuid('reference_id'),
    quantity: integer('quantity').notNull().default(1),
    unitPriceCents: integer('unit_price_cents').notNull(),
    totalCents: integer('total_cents').notNull(),
  },
  (t) => [index('invoice_items_invoice_idx').on(t.invoiceId)]
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    amountCents: integer('amount_cents').notNull(),
    method: varchar('method', { length: 32 }).notNull(), // card_sandbox | insurance_sandbox | bank_transfer | cash
    referenceCode: varchar('reference_code', { length: 80 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 128 }),
    recordedByUserId: uuid('recorded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    paidAt: timestamp('paid_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('payments_invoice_idx').on(t.invoiceId),
    uniqueIndex('payments_idempotency_idx').on(t.idempotencyKey),
  ]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    requestId: varchar('request_id', { length: 64 }).notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorRole: varchar('actor_role', { length: 40 }).notNull(),
    action: varchar('action', { length: 80 }).notNull(),
    resourceType: varchar('resource_type', { length: 64 }).notNull(),
    resourceId: varchar('resource_id', { length: 80 }),
    patientId: uuid('patient_id').references(() => patients.id, { onDelete: 'set null' }),
    outcome: varchar('outcome', { length: 24 }).notNull(), // allow | deny | error
    reason: text('reason'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
    ipAddress: varchar('ip_address', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_patient_idx').on(t.patientId, t.createdAt),
    index('audit_logs_actor_idx').on(t.actorUserId, t.createdAt),
    index('audit_logs_outcome_idx').on(t.outcome, t.createdAt),
  ]
);

export const fhirSyncLogs = pgTable(
  'fhir_sync_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    resourceType: varchar('resource_type', { length: 32 }).notNull(), // Patient | Appointment | Encounter | Observation
    localResourceId: uuid('local_resource_id').notNull(),
    fhirResourceId: varchar('fhir_resource_id', { length: 120 }),
    direction: varchar('direction', { length: 16 }).notNull(), // outbound | inbound
    status: varchar('status', { length: 24 }).notNull().default('pending'), // pending | synced | failed
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    responseCode: integer('response_code'),
    errorMessage: text('error_message'),
    attempts: integer('attempts').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('fhir_sync_idempotency_idx').on(t.idempotencyKey),
    index('fhir_sync_resource_idx').on(t.resourceType, t.localResourceId),
  ]
);

export const notificationOutbox = pgTable(
  'notification_outbox',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recipientUserId: uuid('recipient_user_id').references(() => users.id, { onDelete: 'set null' }),
    recipientContact: varchar('recipient_contact', { length: 160 }).notNull(),
    channel: varchar('channel', { length: 16 }).notNull(), // email | sms
    templateName: varchar('template_name', { length: 64 }).notNull(),
    subject: varchar('subject', { length: 200 }).notNull(),
    body: text('body').notNull(),
    status: varchar('status', { length: 24 }).notNull().default('queued'), // queued | sent | failed
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('notification_idempotency_idx').on(t.idempotencyKey),
    index('notification_status_idx').on(t.status, t.scheduledFor),
  ]
);

export const jobFailures = pgTable(
  'job_failures',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    queueName: varchar('queue_name', { length: 80 }).notNull(),
    jobId: varchar('job_id', { length: 120 }).notNull(),
    jobName: varchar('job_name', { length: 80 }).notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    errorMessage: text('error_message').notNull(),
    attempts: integer('attempts').notNull().default(1),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('job_failures_queue_idx').on(t.queueName, t.resolvedAt)]
);

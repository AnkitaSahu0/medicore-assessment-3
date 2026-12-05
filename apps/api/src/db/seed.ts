import { count } from 'drizzle-orm';
import { getDbContext, schema } from './index.js';
import { hashPassword } from '../utils/crypto.js';
import { env } from '../config/env.js';

export async function seedDatabase(): Promise<{ seeded: boolean }> {
  const { db } = await getDbContext();
  const [existingUsers] = await db.select({ total: count() }).from(schema.users);
  if (Number(existingUsers?.total ?? 0) > 0) {
    return { seeded: false };
  }

  const passwordHash = hashPassword(env.seedDefaultPassword);

  // 1. Departments
  const deptRows = await db
    .insert(schema.departments)
    .values([
      {
        code: 'CARD',
        name: 'Cardiology & Vascular Care',
        description: 'Comprehensive cardiovascular diagnostics, stress testing, and outpatient heart care.',
        floorLocation: 'Building A, Floor 3',
        phoneExt: '3100',
      },
      {
        code: 'GMED',
        name: 'Internal & General Medicine',
        description: 'Primary adult medicine, preventive checkups, chronic disease management, and triage.',
        floorLocation: 'Building A, Floor 1',
        phoneExt: '1100',
      },
      {
        code: 'PED',
        name: 'Pediatrics & Adolescent Care',
        description: 'Child wellness exams, immunizations, developmental screening, and acute care.',
        floorLocation: 'Building B, Floor 2',
        phoneExt: '2200',
      },
      {
        code: 'PATH',
        name: 'Clinical Pathology & Laboratory',
        description: 'Hematology, clinical chemistry, microbiology, and rapid STAT diagnostics.',
        floorLocation: 'Building B, Lower Level 1',
        phoneExt: '4050',
      },
    ])
    .returning();

  const cardDept = deptRows[0];
  const gmedDept = deptRows[1];
  const pedDept = deptRows[2];

  // 2. Users for all 7 roles required by the MediCore handbook
  const userRows = await db
    .insert(schema.users)
    .values([
      {
        email: 'admin@medicore.hospital',
        passwordHash,
        role: 'admin',
        fullName: 'Eleanor Vance',
        phone: '+1-555-0100',
      },
      {
        email: 'doctor@medicore.hospital',
        passwordHash,
        role: 'doctor',
        fullName: 'Dr. Arjun Mehta',
        phone: '+1-555-0101',
      },
      {
        email: 'doctor.lin@medicore.hospital',
        passwordHash,
        role: 'doctor',
        fullName: 'Dr. Claire Lin',
        phone: '+1-555-0102',
      },
      {
        email: 'nurse@medicore.hospital',
        passwordHash,
        role: 'nurse',
        fullName: 'Maya Alvarez, RN',
        phone: '+1-555-0103',
      },
      {
        email: 'reception@medicore.hospital',
        passwordHash,
        role: 'receptionist',
        fullName: 'Daniel Brooks',
        phone: '+1-555-0104',
      },
      {
        email: 'lab@medicore.hospital',
        passwordHash,
        role: 'lab_technician',
        fullName: 'Priya Nair, MLS',
        phone: '+1-555-0105',
      },
      {
        email: 'billing@medicore.hospital',
        passwordHash,
        role: 'billing_officer',
        fullName: 'Samuel Grant',
        phone: '+1-555-0106',
      },
      {
        email: 'patient@medicore.hospital',
        passwordHash,
        role: 'patient',
        fullName: 'Olivia Carter',
        phone: '+1-555-0191',
      },
      {
        email: 'marcus.patient@medicore.hospital',
        passwordHash,
        role: 'patient',
        fullName: 'Marcus Chen',
        phone: '+1-555-0192',
      },
    ])
    .returning();

  const byEmail = new Map(userRows.map((u) => [u.email, u]));
  const adminUser = byEmail.get('admin@medicore.hospital')!;
  const drMehta = byEmail.get('doctor@medicore.hospital')!;
  const drLin = byEmail.get('doctor.lin@medicore.hospital')!;
  const nurseUser = byEmail.get('nurse@medicore.hospital')!;
  const receptionUser = byEmail.get('reception@medicore.hospital')!;
  const labUser = byEmail.get('lab@medicore.hospital')!;
  const billingUser = byEmail.get('billing@medicore.hospital')!;
  const oliviaUser = byEmail.get('patient@medicore.hospital')!;
  const marcusUser = byEmail.get('marcus.patient@medicore.hospital')!;

  // 3. Providers & Schedules
  const providerRows = await db
    .insert(schema.providers)
    .values([
      {
        userId: drMehta.id,
        departmentId: cardDept.id,
        specialty: 'Interventional Cardiology',
        licenseNumber: 'MC-CARD-88412',
        timezone: 'UTC',
        consultationFeeCents: 18500,
        slotDurationMinutes: 30,
        bio: '14 years leading preventive cardiology and non-invasive vascular clinics.',
        isAcceptingPatients: true,
      },
      {
        userId: drLin.id,
        departmentId: gmedDept.id,
        specialty: 'Internal Medicine',
        licenseNumber: 'MC-GMED-77219',
        timezone: 'UTC',
        consultationFeeCents: 13500,
        slotDurationMinutes: 30,
        bio: 'Board-certified internist focusing on metabolic health and continuity care.',
        isAcceptingPatients: true,
      },
      {
        userId: nurseUser.id,
        departmentId: pedDept.id,
        specialty: 'Clinical Triage & Care Coordination',
        licenseNumber: 'MC-RN-44102',
        timezone: 'UTC',
        consultationFeeCents: 0,
        slotDurationMinutes: 20,
        bio: 'Senior triage nurse coordinating vitals intake and inpatient transitions.',
        isAcceptingPatients: false,
      },
    ])
    .returning();

  const provMehta = providerRows[0];
  const provLin = providerRows[1];

  // Mon-Sat schedules (days 1..6 + 0 for flexible weekend clinic)
  const scheduleValues = [0, 1, 2, 3, 4, 5, 6].flatMap((day) => [
    {
      providerId: provMehta.id,
      dayOfWeek: day,
      startTime: '08:00',
      endTime: '17:00',
      timezone: 'UTC',
    },
    {
      providerId: provLin.id,
      dayOfWeek: day,
      startTime: '09:00',
      endTime: '18:00',
      timezone: 'UTC',
    },
  ]);
  await db.insert(schema.providerSchedules).values(scheduleValues);

  // 4. Synthetic Patients
  const patientRows = await db
    .insert(schema.patients)
    .values([
      {
        userId: oliviaUser.id,
        mrn: 'MRN-2026-100421',
        firstName: 'Olivia',
        lastName: 'Carter',
        dateOfBirth: '1989-04-14',
        gender: 'female',
        bloodGroup: 'O+',
        phone: '+1-555-0191',
        email: oliviaUser.email,
        address: '412 Mercer Avenue, Suite 4B, Harborview',
        emergencyContactName: 'Ethan Carter',
        emergencyContactPhone: '+1-555-0199',
        allergies: 'Penicillin (mild rash)',
        insuranceProvider: 'Apex Health Shield',
        insurancePolicyNo: 'AHS-9920144',
      },
      {
        userId: marcusUser.id,
        mrn: 'MRN-2026-100422',
        firstName: 'Marcus',
        lastName: 'Chen',
        dateOfBirth: '1976-11-02',
        gender: 'male',
        bloodGroup: 'A+',
        phone: '+1-555-0192',
        email: marcusUser.email,
        address: '88 Oakridge Terrace, Westside',
        emergencyContactName: 'Grace Chen',
        emergencyContactPhone: '+1-555-0198',
        allergies: 'None reported',
        insuranceProvider: 'Meridian Care Group',
        insurancePolicyNo: 'MCG-5540129',
      },
    ])
    .returning();

  const olivia = patientRows[0];
  const marcus = patientRows[1];

  // 5. Consents for Olivia & Marcus
  const allScopes = [
    'clinical_records',
    'lab_results',
    'prescriptions',
    'fhir_exchange',
    'billing_details',
  ] as const;

  await db.insert(schema.consents).values([
    ...allScopes.map((scope) => ({
      patientId: olivia.id,
      scope,
      status: 'granted' as const,
      purpose: 'Full outpatient care, diagnostics, billing, and FHIR interoperability',
      updatedByUserId: oliviaUser.id,
    })),
    {
      patientId: marcus.id,
      scope: 'clinical_records',
      status: 'granted',
      purpose: 'Primary consultation consent',
      updatedByUserId: marcusUser.id,
    },
    {
      patientId: marcus.id,
      scope: 'billing_details',
      status: 'granted',
      purpose: 'Billing consent',
      updatedByUserId: marcusUser.id,
    },
  ]);

  // 6. Appointments (non-overlapping future and historical slots)
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  tomorrow.setUTCHours(10, 0, 0, 0);
  const tomorrowEnd = new Date(tomorrow.getTime() + 30 * 60 * 1000);

  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  yesterday.setUTCHours(9, 0, 0, 0);
  const yesterdayEnd = new Date(yesterday.getTime() + 30 * 60 * 1000);

  const apptRows = await db
    .insert(schema.appointments)
    .values([
      {
        patientId: olivia.id,
        providerId: provMehta.id,
        departmentId: cardDept.id,
        startsAt: yesterday,
        endsAt: yesterdayEnd,
        timezone: 'UTC',
        status: 'completed',
        reason: 'Annual blood pressure & lipid follow-up',
        bookedByUserId: receptionUser.id,
      },
      {
        patientId: olivia.id,
        providerId: provLin.id,
        departmentId: gmedDept.id,
        startsAt: tomorrow,
        endsAt: tomorrowEnd,
        timezone: 'UTC',
        status: 'scheduled',
        reason: 'Preventive wellness review & lab discussion',
        bookedByUserId: oliviaUser.id,
      },
      {
        patientId: marcus.id,
        providerId: provMehta.id,
        departmentId: cardDept.id,
        startsAt: tomorrow,
        endsAt: tomorrowEnd,
        timezone: 'UTC',
        status: 'checked_in',
        reason: 'Resting ECG and chest tightness evaluation',
        bookedByUserId: receptionUser.id,
      },
    ])
    .returning();

  // 7. Encounter, Diagnosis, Prescription, Lab Order + Lab Result
  const [enc] = await db
    .insert(schema.encounters)
    .values({
      appointmentId: apptRows[0].id,
      patientId: olivia.id,
      providerId: provMehta.id,
      nurseId: nurseUser.id,
      status: 'completed',
      chiefComplaint: 'Routine cardiovascular follow-up; mild morning fatigue',
      vitalsJson: {
        bloodPressure: '124/78',
        heartRateBpm: 72,
        temperatureC: 36.7,
        spo2Pct: 99,
        respiratoryRate: 16,
        weightKg: 63.5,
      },
      triageNotes: 'Alert, oriented, vitals stable on arrival.',
      clinicalNotes: 'Reviewed ambulatory BP log. Ordered fasting lipid panel and CBC. Continue lifestyle regimen.',
      startedAt: yesterday,
      completedAt: yesterdayEnd,
    })
    .returning();

  await db.insert(schema.diagnoses).values({
    encounterId: enc.id,
    patientId: olivia.id,
    recordedByUserId: drMehta.id,
    icd10Code: 'I10',
    description: 'Essential (primary) hypertension, well controlled',
    severity: 'mild',
    isPrimary: true,
  });

  await db.insert(schema.prescriptions).values({
    encounterId: enc.id,
    patientId: olivia.id,
    prescriberId: provMehta.id,
    medicationName: 'Lisinopril',
    rxnormCode: '314076',
    dosage: '10 mg',
    frequency: 'Once daily in the morning',
    durationDays: 30,
    quantity: 30,
    instructions: 'Take with water. Monitor blood pressure twice weekly.',
    status: 'signed',
    signedAt: yesterdayEnd,
  });

  const [labOrder] = await db
    .insert(schema.labOrders)
    .values({
      encounterId: enc.id,
      patientId: olivia.id,
      orderedByProviderId: provMehta.id,
      testCode: 'LIPID',
      testName: 'Fasting Lipid Panel (LDL/HDL/Triglycerides)',
      specimenType: 'Venous Serum',
      priority: 'routine',
      status: 'verified',
      clinicalIndication: 'Cardiovascular risk stratification',
      collectedAt: yesterday,
      verifiedAt: yesterdayEnd,
      verifiedByUserId: labUser.id,
    })
    .returning();

  await db.insert(schema.labResults).values({
    labOrderId: labOrder.id,
    patientId: olivia.id,
    valueNumeric: '176.0000',
    valueText: '176 mg/dL (Total Cholesterol)',
    unit: 'mg/dL',
    referenceLow: '120.0000',
    referenceHigh: '200.0000',
    abnormalFlag: 'normal',
    technicianNotes: 'Sample processed within 42 minutes; quality control passed.',
    enteredByUserId: labUser.id,
    verifiedByUserId: labUser.id,
    verifiedAt: yesterdayEnd,
  });

  // 8. Invoice & Item
  const [inv] = await db
    .insert(schema.invoices)
    .values({
      invoiceNumber: 'INV-2026-100001',
      patientId: olivia.id,
      encounterId: enc.id,
      status: 'issued',
      subtotalCents: 24500,
      taxCents: 0,
      discountCents: 0,
      totalCents: 24500,
      paidCents: 0,
      dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      createdByUserId: billingUser.id,
    })
    .returning();

  await db.insert(schema.invoiceItems).values([
    {
      invoiceId: inv.id,
      description: 'Cardiology Follow-Up Consultation (Dr. Arjun Mehta)',
      category: 'consultation',
      referenceId: enc.id,
      quantity: 1,
      unitPriceCents: 18500,
      totalCents: 18500,
    },
    {
      invoiceId: inv.id,
      description: 'Fasting Lipid Panel (Clinical Pathology)',
      category: 'laboratory',
      referenceId: labOrder.id,
      quantity: 1,
      unitPriceCents: 6000,
      totalCents: 6000,
    },
  ]);

  // 9. Initial Audit Record
  await db.insert(schema.auditLogs).values({
    requestId: 'seed-bootstrap',
    actorUserId: adminUser.id,
    actorRole: 'admin',
    action: 'system.seed',
    resourceType: 'database',
    outcome: 'allow',
    reason: 'Initial synthetic hospital environment seeded',
  });

  return { seeded: true };
}

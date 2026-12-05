import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../createApp.js';
import { createDbContext, runMigrations, setDbContext, type DbContext } from '../db/index.js';
import { seedDatabase } from '../db/seed.js';
import { env } from '../config/env.js';

describe('MediCore API — RBAC, Consent, Concurrency, Clinical & FHIR Integration', () => {
  let ctx: DbContext;
  let app: ReturnType<typeof createApp>;
  let tokens: Record<string, string> = {};
  let oliviaPatientId = '';
  let marcusPatientId = '';
  let drMehtaProviderId = '';
  let encounterId = '';

  before(async () => {
    ctx = await createDbContext({ driver: 'pgmem' });
    setDbContext(ctx);
    await runMigrations(ctx);
    await seedDatabase();
    app = createApp();

    const roles = [
      ['admin', 'admin@medicore.hospital'],
      ['doctor', 'doctor@medicore.hospital'],
      ['nurse', 'nurse@medicore.hospital'],
      ['receptionist', 'reception@medicore.hospital'],
      ['lab', 'lab@medicore.hospital'],
      ['billing', 'billing@medicore.hospital'],
      ['patient', 'patient@medicore.hospital'],
      ['marcus', 'marcus.patient@medicore.hospital'],
    ];

    for (const [key, email] of roles) {
      const res = await request(app).post('/api/v1/auth/login').send({
        email,
        password: env.seedDefaultPassword,
      });
      assert.equal(res.status, 200, `Login failed for ${email}`);
      tokens[key] = res.body.data.accessToken;
      if (key === 'patient') oliviaPatientId = res.body.data.user.patientId;
      if (key === 'marcus') marcusPatientId = res.body.data.user.patientId;
    }

    const provRes = await request(app).get('/api/v1/providers');
    assert.equal(provRes.status, 200);
    drMehtaProviderId = provRes.body.data.find((p: any) =>
      p.fullName.includes('Arjun Mehta')
    ).id;
  });

  after(async () => {
    await ctx.close();
  });

  it('blocks unauthenticated access and invalid login attempts safely', async () => {
    const unauth = await request(app).get('/api/v1/patients');
    assert.equal(unauth.status, 401);

    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'doctor@medicore.hospital',
      password: 'WrongPassword123',
    });
    assert.equal(badLogin.status, 401);
    assert.equal(badLogin.body.success, false);
    assert.equal(badLogin.body.error.stack, undefined);
  });

  it('prevents cross-patient IDOR access and records deny in audit_logs', async () => {
    const res = await request(app)
      .get(`/api/v1/patients/${marcusPatientId}`)
      .set('Authorization', `Bearer ${tokens.patient}`);
    assert.equal(res.status, 403);

    const auditRes = await request(app)
      .get('/api/v1/admin/audit-logs?outcome=deny')
      .set('Authorization', `Bearer ${tokens.admin}`);
    assert.equal(auditRes.status, 200);
    const hasIdorDeny = auditRes.body.data.some(
      (a: any) => a.patientId === marcusPatientId && a.outcome === 'deny'
    );
    assert.equal(hasIdorDeny, true);
  });

  it('enforces least-privilege RBAC for receptionist and billing roles', async () => {
    // Receptionist can read demographics, but allergies field must be stripped
    const patRes = await request(app)
      .get(`/api/v1/patients/${oliviaPatientId}`)
      .set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(patRes.status, 200);
    assert.equal(patRes.body.data.allergies, undefined);

    // Receptionist cannot read clinical encounters or lab results
    const encRes = await request(app)
      .get('/api/v1/encounters')
      .set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(encRes.status, 403);

    // Billing officer cannot read lab results
    const labRes = await request(app)
      .get(`/api/v1/labs/results/${oliviaPatientId}`)
      .set('Authorization', `Bearer ${tokens.billing}`);
    assert.equal(labRes.status, 403);
  });

  it('enforces consent-aware access for clinical and FHIR workflows', async () => {
    // Olivia revokes fhir_exchange consent
    const revokeRes = await request(app)
      .post(`/api/v1/patients/${oliviaPatientId}/consents`)
      .set('Authorization', `Bearer ${tokens.patient}`)
      .send({
        scope: 'fhir_exchange',
        status: 'revoked',
        purpose: 'Patient paused external FHIR sharing',
      });
    assert.equal(revokeRes.status, 201);

    // Doctor attempt to export FHIR Patient is blocked
    const fhirBlocked = await request(app)
      .get(`/api/v1/fhir/Patient/${oliviaPatientId}`)
      .set('Authorization', `Bearer ${tokens.doctor}`);
    assert.equal(fhirBlocked.status, 403);

    // Re-grant restores FHIR access
    const grantRes = await request(app)
      .post(`/api/v1/patients/${oliviaPatientId}/consents`)
      .set('Authorization', `Bearer ${tokens.patient}`)
      .send({
        scope: 'fhir_exchange',
        status: 'granted',
        purpose: 'Re-enabled interoperability',
      });
    assert.equal(grantRes.status, 201);

    const fhirOk = await request(app)
      .get(`/api/v1/fhir/Patient/${oliviaPatientId}`)
      .set('Authorization', `Bearer ${tokens.doctor}`);
    assert.equal(fhirOk.status, 200);
    assert.equal(fhirOk.body.resourceType, 'Patient');
  });

  it('prevents overlapping doctor appointments and supports waiting-list offer on cancellation', async () => {
    const slotDay = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    slotDay.setUTCHours(11, 0, 0, 0);
    const slotEnd = new Date(slotDay.getTime() + 30 * 60 * 1000);

    // First booking succeeds
    const first = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({
        patientId: oliviaPatientId,
        providerId: drMehtaProviderId,
        startsAt: slotDay.toISOString(),
        endsAt: slotEnd.toISOString(),
        reason: 'Cardiology stress test consultation',
        idempotencyKey: 'test-appt-1',
      });
    assert.equal(first.status, 201);

    // Idempotent replay returns same record
    const replay = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({
        patientId: oliviaPatientId,
        providerId: drMehtaProviderId,
        startsAt: slotDay.toISOString(),
        endsAt: slotEnd.toISOString(),
        reason: 'Cardiology stress test consultation',
        idempotencyKey: 'test-appt-1',
      });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.idempotentReplay, true);

    // Overlapping booking for Marcus with same doctor fails with 409
    const overlapStart = new Date(slotDay.getTime() + 15 * 60 * 1000);
    const overlapEnd = new Date(overlapStart.getTime() + 30 * 60 * 1000);
    const conflict = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({
        patientId: marcusPatientId,
        providerId: drMehtaProviderId,
        startsAt: overlapStart.toISOString(),
        endsAt: overlapEnd.toISOString(),
        reason: 'Overlapping request',
      });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error.code, 'APPOINTMENT_CONFLICT');

    // Marcus joins waiting list, then Olivia cancels -> waitlist item becomes 'offered'
    const waitRes = await request(app)
      .post('/api/v1/appointments/waiting-list')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({
        patientId: marcusPatientId,
        providerId: drMehtaProviderId,
        preferredDate: slotDay.toISOString().slice(0, 10),
        priority: 'urgent',
      });
    assert.equal(waitRes.status, 201);

    const cancelRes = await request(app)
      .patch(`/api/v1/appointments/${first.body.data.id}/status`)
      .set('Authorization', `Bearer ${tokens.patient}`)
      .send({ status: 'cancelled', cancelledReason: 'Schedule change' });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.waitlistOffered.status, 'offered');
  });

  it('enforces controlled encounter, prescription, lab patient-match, and billing workflows', async () => {
    // Create encounter
    const encRes = await request(app)
      .post('/api/v1/encounters')
      .set('Authorization', `Bearer ${tokens.nurse}`)
      .send({
        patientId: oliviaPatientId,
        providerId: drMehtaProviderId,
        chiefComplaint: 'Palpitations and dizziness check',
      });
    assert.equal(encRes.status, 201);
    encounterId = encRes.body.data.id;

    // Nurse triage
    const triageRes = await request(app)
      .patch(`/api/v1/encounters/${encounterId}/triage`)
      .set('Authorization', `Bearer ${tokens.nurse}`)
      .send({
        vitals: { bloodPressure: '128/82', heartRateBpm: 84, temperatureC: 36.8, spo2Pct: 98 },
        triageNotes: 'Mildly anxious, stable SpO2',
      });
    assert.equal(triageRes.status, 200);
    assert.equal(triageRes.body.data.status, 'triaged');

    // Doctor creates draft prescription; cannot dispense before signing
    const rxRes = await request(app)
      .post('/api/v1/prescriptions')
      .set('Authorization', `Bearer ${tokens.doctor}`)
      .send({
        encounterId,
        medicationName: 'Atorvastatin',
        dosage: '20 mg',
        frequency: 'Once nightly',
        durationDays: 30,
        quantity: 30,
        status: 'draft',
      });
    assert.equal(rxRes.status, 201);

    const badDispense = await request(app)
      .patch(`/api/v1/prescriptions/${rxRes.body.data.id}/transition`)
      .set('Authorization', `Bearer ${tokens.nurse}`)
      .send({ status: 'dispensed' });
    assert.equal(badDispense.status, 409);

    // Doctor signs, nurse dispenses
    const signRes = await request(app)
      .patch(`/api/v1/prescriptions/${rxRes.body.data.id}/transition`)
      .set('Authorization', `Bearer ${tokens.doctor}`)
      .send({ status: 'signed' });
    assert.equal(signRes.status, 200);

    const dispenseRes = await request(app)
      .patch(`/api/v1/prescriptions/${rxRes.body.data.id}/transition`)
      .set('Authorization', `Bearer ${tokens.nurse}`)
      .send({ status: 'dispensed' });
    assert.equal(dispenseRes.status, 200);
    assert.equal(dispenseRes.body.data.status, 'dispensed');

    // Lab order + patient-mismatch block
    const orderRes = await request(app)
      .post('/api/v1/labs/orders')
      .set('Authorization', `Bearer ${tokens.doctor}`)
      .send({
        encounterId,
        testCode: 'TSH',
        testName: 'Thyroid Stimulating Hormone',
        specimenType: 'Serum',
        priority: 'urgent',
      });
    assert.equal(orderRes.status, 201);

    const mismatchRes = await request(app)
      .post(`/api/v1/labs/orders/${orderRes.body.data.id}/results`)
      .set('Authorization', `Bearer ${tokens.lab}`)
      .send({
        patientId: marcusPatientId,
        valueNumeric: 2.1,
        valueText: '2.1 mIU/L',
        unit: 'mIU/L',
        referenceLow: 0.4,
        referenceHigh: 4.0,
      });
    assert.equal(mismatchRes.status, 400);

    const validLabRes = await request(app)
      .post(`/api/v1/labs/orders/${orderRes.body.data.id}/results`)
      .set('Authorization', `Bearer ${tokens.lab}`)
      .send({
        patientId: oliviaPatientId,
        valueNumeric: 2.1,
        valueText: '2.1 mIU/L',
        unit: 'mIU/L',
        referenceLow: 0.4,
        referenceHigh: 4.0,
      });
    assert.equal(validLabRes.status, 201);
    assert.equal(validLabRes.body.data.abnormalFlag, 'normal');

    // Billing invoice + idempotent payment + overpayment guard
    const invRes = await request(app)
      .post('/api/v1/billing/invoices')
      .set('Authorization', `Bearer ${tokens.billing}`)
      .send({
        patientId: oliviaPatientId,
        encounterId,
        dueDate: '2026-12-30',
        items: [{ description: 'TSH Assay', category: 'laboratory', quantity: 1, unitPriceCents: 4500 }],
      });
    assert.equal(invRes.status, 201);

    const overpay = await request(app)
      .post(`/api/v1/billing/invoices/${invRes.body.data.id}/payments`)
      .set('Authorization', `Bearer ${tokens.patient}`)
      .send({ amountCents: 9999, method: 'card_sandbox' });
    assert.equal(overpay.status, 400);

    const pay = await request(app)
      .post(`/api/v1/billing/invoices/${invRes.body.data.id}/payments`)
      .set('Authorization', `Bearer ${tokens.patient}`)
      .send({ amountCents: 4500, method: 'card_sandbox', idempotencyKey: 'pay-tsh-1' });
    assert.equal(pay.status, 201);
    assert.equal(pay.body.data.invoice.status, 'paid');
  });
});

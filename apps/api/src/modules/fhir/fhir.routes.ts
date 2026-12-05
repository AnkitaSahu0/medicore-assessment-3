import crypto from 'node:crypto';
import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDbContext, schema } from '../../db/index.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { assertPatientAccess, type AuthActor } from '../../services/authorization.service.js';
import { NotFoundError, ValidationError } from '../../utils/errors.js';
import { env } from '../../config/env.js';

export const fhirRouter = Router();

const syncRequestSchema = z.object({
  resourceType: z.enum(['Patient', 'Appointment', 'Encounter', 'Observation']),
  localResourceId: z.string().uuid(),
  direction: z.enum(['outbound', 'inbound']).default('outbound'),
  idempotencyKey: z.string().max(128).optional(),
});

function toFhirPatient(p: typeof schema.patients.$inferSelect) {
  return {
    resourceType: 'Patient',
    id: p.id,
    meta: { profile: ['http://hl7.org/fhir/StructureDefinition/Patient'] },
    identifier: [
      {
        use: 'official',
        system: 'urn:medicore:mrn',
        value: p.mrn,
      },
    ],
    active: true,
    name: [{ use: 'official', family: p.lastName, given: [p.firstName] }],
    telecom: [
      { system: 'phone', value: p.phone, use: 'mobile' },
      { system: 'email', value: p.email },
    ],
    gender: p.gender === 'non_binary' ? 'other' : p.gender === 'prefer_not_to_say' ? 'unknown' : p.gender,
    birthDate: p.dateOfBirth,
    address: [{ text: p.address }],
  };
}

function toFhirAppointment(a: typeof schema.appointments.$inferSelect) {
  const statusMap: Record<string, string> = {
    scheduled: 'booked',
    checked_in: 'arrived',
    in_progress: 'fulfilled',
    completed: 'fulfilled',
    cancelled: 'cancelled',
    no_show: 'noshow',
  };
  return {
    resourceType: 'Appointment',
    id: a.id,
    status: statusMap[a.status] ?? 'booked',
    description: a.reason,
    start: a.startsAt.toISOString(),
    end: a.endsAt.toISOString(),
    participant: [
      { actor: { reference: `Patient/${a.patientId}` }, status: 'accepted' },
      { actor: { reference: `Practitioner/${a.providerId}` }, status: 'accepted' },
    ],
  };
}

function toFhirEncounter(e: typeof schema.encounters.$inferSelect) {
  const statusMap: Record<string, string> = {
    arrived: 'arrived',
    triaged: 'triaged',
    in_consultation: 'in-progress',
    completed: 'finished',
    cancelled: 'cancelled',
  };
  return {
    resourceType: 'Encounter',
    id: e.id,
    status: statusMap[e.status] ?? 'in-progress',
    class: {
      system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode',
      code: 'AMB',
      display: 'ambulatory',
    },
    subject: { reference: `Patient/${e.patientId}` },
    period: {
      start: e.startedAt.toISOString(),
      ...(e.completedAt ? { end: e.completedAt.toISOString() } : {}),
    },
    reasonCode: [{ text: e.chiefComplaint }],
  };
}

function toFhirObservation(
  r: typeof schema.labResults.$inferSelect,
  order: typeof schema.labOrders.$inferSelect
) {
  return {
    resourceType: 'Observation',
    id: r.id,
    status: r.verifiedAt ? 'final' : 'preliminary',
    category: [
      {
        coding: [
          {
            system: 'http://terminology.hl7.org/CodeSystem/observation-category',
            code: 'laboratory',
            display: 'Laboratory',
          },
        ],
      },
    ],
    code: {
      coding: [{ system: 'urn:medicore:lab-test', code: order.testCode, display: order.testName }],
      text: order.testName,
    },
    subject: { reference: `Patient/${r.patientId}` },
    effectiveDateTime: (r.verifiedAt ?? r.createdAt).toISOString(),
    ...(r.valueNumeric !== null
      ? {
          valueQuantity: {
            value: Number(r.valueNumeric),
            unit: r.unit,
          },
        }
      : { valueString: r.valueText }),
    ...(r.referenceLow !== null || r.referenceHigh !== null
      ? {
          referenceRange: [
            {
              ...(r.referenceLow !== null ? { low: { value: Number(r.referenceLow), unit: r.unit } } : {}),
              ...(r.referenceHigh !== null ? { high: { value: Number(r.referenceHigh), unit: r.unit } } : {}),
            },
          ],
        }
      : {}),
  };
}

fhirRouter.get(
  '/Patient/:id',
  authenticate,
  requireRoles('patient', 'doctor', 'nurse', 'admin'),
  async (req, res, next) => {
    try {
      const patientId = String(req.params.id);
      const patient = await assertPatientAccess({
        actor: req.user as AuthActor,
        patientId,
        scope: 'fhir_exchange',
        allowedRoles: ['patient', 'doctor', 'nurse', 'admin'],
        action: 'fhir.patient.export',
        resourceType: 'fhir_patient',
        resourceId: patientId,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      res.type('application/fhir+json').json(toFhirPatient(patient));
    } catch (err) {
      next(err);
    }
  }
);

fhirRouter.get(
  '/Appointment/:id',
  authenticate,
  requireRoles('patient', 'doctor', 'nurse', 'receptionist', 'admin'),
  async (req, res, next) => {
    try {
      const { db } = await getDbContext();
      const [appt] = await db
        .select()
        .from(schema.appointments)
        .where(eq(schema.appointments.id, String(req.params.id)))
        .limit(1);

      if (!appt) throw new NotFoundError('Appointment');

      await assertPatientAccess({
        actor: req.user as AuthActor,
        patientId: appt.patientId,
        scope: 'fhir_exchange',
        allowedRoles: ['patient', 'doctor', 'nurse', 'receptionist', 'admin'],
        action: 'fhir.appointment.export',
        resourceType: 'fhir_appointment',
        resourceId: appt.id,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      res.type('application/fhir+json').json(toFhirAppointment(appt));
    } catch (err) {
      next(err);
    }
  }
);

fhirRouter.get(
  '/Encounter/:id',
  authenticate,
  requireRoles('patient', 'doctor', 'nurse', 'admin'),
  async (req, res, next) => {
    try {
      const { db } = await getDbContext();
      const [enc] = await db
        .select()
        .from(schema.encounters)
        .where(eq(schema.encounters.id, String(req.params.id)))
        .limit(1);

      if (!enc) throw new NotFoundError('Encounter');

      await assertPatientAccess({
        actor: req.user as AuthActor,
        patientId: enc.patientId,
        scope: 'fhir_exchange',
        allowedRoles: ['patient', 'doctor', 'nurse', 'admin'],
        action: 'fhir.encounter.export',
        resourceType: 'fhir_encounter',
        resourceId: enc.id,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      res.type('application/fhir+json').json(toFhirEncounter(enc));
    } catch (err) {
      next(err);
    }
  }
);

fhirRouter.get(
  '/Observation/:id',
  authenticate,
  requireRoles('patient', 'doctor', 'nurse', 'lab_technician', 'admin'),
  async (req, res, next) => {
    try {
      const { db } = await getDbContext();
      const [result] = await db
        .select()
        .from(schema.labResults)
        .where(eq(schema.labResults.id, String(req.params.id)))
        .limit(1);

      if (!result) throw new NotFoundError('Observation');

      const [order] = await db
        .select()
        .from(schema.labOrders)
        .where(eq(schema.labOrders.id, result.labOrderId))
        .limit(1);

      if (!order) throw new NotFoundError('LabOrder');

      await assertPatientAccess({
        actor: req.user as AuthActor,
        patientId: result.patientId,
        scope: 'fhir_exchange',
        allowedRoles: ['patient', 'doctor', 'nurse', 'lab_technician', 'admin'],
        action: 'fhir.observation.export',
        resourceType: 'fhir_observation',
        resourceId: result.id,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      res.type('application/fhir+json').json(toFhirObservation(result, order));
    } catch (err) {
      next(err);
    }
  }
);

fhirRouter.post(
  '/exchange/sync',
  authenticate,
  requireRoles('doctor', 'lab_technician', 'admin'),
  async (req, res, next) => {
    try {
      const input = syncRequestSchema.parse(req.body);
      const { db } = await getDbContext();
      const idempotencyKey =
        input.idempotencyKey ??
        req.header('idempotency-key') ??
        `fhir-${input.resourceType}-${input.localResourceId}-${crypto.randomUUID()}`;

      const [existing] = await db
        .select()
        .from(schema.fhirSyncLogs)
        .where(eq(schema.fhirSyncLogs.idempotencyKey, idempotencyKey))
        .limit(1);

      if (existing) {
        res.json({ success: true, data: existing, idempotentReplay: true, requestId: req.requestId });
        return;
      }

      let patientId: string;
      let payload: Record<string, unknown>;

      if (input.resourceType === 'Patient') {
        const [p] = await db
          .select()
          .from(schema.patients)
          .where(eq(schema.patients.id, input.localResourceId))
          .limit(1);
        if (!p) throw new NotFoundError('Patient');
        patientId = p.id;
        payload = toFhirPatient(p);
      } else if (input.resourceType === 'Appointment') {
        const [a] = await db
          .select()
          .from(schema.appointments)
          .where(eq(schema.appointments.id, input.localResourceId))
          .limit(1);
        if (!a) throw new NotFoundError('Appointment');
        patientId = a.patientId;
        payload = toFhirAppointment(a);
      } else if (input.resourceType === 'Encounter') {
        const [e] = await db
          .select()
          .from(schema.encounters)
          .where(eq(schema.encounters.id, input.localResourceId))
          .limit(1);
        if (!e) throw new NotFoundError('Encounter');
        patientId = e.patientId;
        payload = toFhirEncounter(e);
      } else {
        const [r] = await db
          .select()
          .from(schema.labResults)
          .where(eq(schema.labResults.id, input.localResourceId))
          .limit(1);
        if (!r) throw new NotFoundError('Observation');
        const [order] = await db
          .select()
          .from(schema.labOrders)
          .where(eq(schema.labOrders.id, r.labOrderId))
          .limit(1);
        if (!order) throw new ValidationError('Lab order missing for observation');
        patientId = r.patientId;
        payload = toFhirObservation(r, order);
      }

      await assertPatientAccess({
        actor: req.user as AuthActor,
        patientId,
        scope: 'fhir_exchange',
        allowedRoles: ['doctor', 'lab_technician', 'admin'],
        action: `fhir.sync.${input.resourceType}`,
        resourceType: 'fhir_sync',
        resourceId: input.localResourceId,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      let status: 'synced' | 'failed' = 'synced';
      let responseCode = 200;
      let errorMessage: string | null = null;
      const fhirResourceId = `${input.resourceType}/${input.localResourceId}`;

      // If an external FHIR server is configured, dispatch with bounded timeout + retry
      if (env.fhirExternalUrl) {
        const maxAttempts = 2;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 4000);
            const resp = await fetch(`${env.fhirExternalUrl}/${input.resourceType}`, {
              method: 'POST',
              headers: {
                'content-type': 'application/fhir+json',
                'x-idempotency-key': idempotencyKey,
              },
              body: JSON.stringify(payload),
              signal: controller.signal,
            });
            clearTimeout(timer);
            responseCode = resp.status;
            if (resp.ok) {
              status = 'synced';
              errorMessage = null;
              break;
            }
            status = 'failed';
            errorMessage = `External FHIR server returned HTTP ${resp.status}`;
          } catch (err) {
            status = 'failed';
            responseCode = 504;
            errorMessage = err instanceof Error ? err.message : 'External FHIR request failed';
          }
        }
      }

      const [logEntry] = await db
        .insert(schema.fhirSyncLogs)
        .values({
          resourceType: input.resourceType,
          localResourceId: input.localResourceId,
          fhirResourceId,
          direction: input.direction,
          status,
          idempotencyKey,
          payloadJson: payload,
          responseCode,
          errorMessage,
          attempts: 1,
        })
        .returning();

      res.status(status === 'synced' ? 201 : 502).json({
        success: status === 'synced',
        data: logEntry,
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  }
);

fhirRouter.get(
  '/exchange/logs',
  authenticate,
  requireRoles('doctor', 'lab_technician', 'admin'),
  async (req, res, next) => {
    try {
      const { db } = await getDbContext();
      const rows = await db
        .select()
        .from(schema.fhirSyncLogs)
        .orderBy(desc(schema.fhirSyncLogs.createdAt))
        .limit(50);

      res.json({ success: true, data: rows, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDbContext, schema } from '../../db/index.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import {
  assertPatientAccess,
  getPatientByUserId,
  getProviderByUserId,
  type AuthActor,
} from '../../services/authorization.service.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';

export const encountersRouter = Router();

const createEncounterSchema = z.object({
  appointmentId: z.string().uuid().optional(),
  patientId: z.string().uuid(),
  providerId: z.string().uuid(),
  chiefComplaint: z.string().trim().min(3).max(500),
});

const triageSchema = z.object({
  vitals: z.object({
    bloodPressure: z.string().max(30).optional(),
    heartRateBpm: z.number().int().min(20).max(260).optional(),
    temperatureC: z.number().min(30).max(45).optional(),
    spo2Pct: z.number().int().min(50).max(100).optional(),
    respiratoryRate: z.number().int().min(5).max(80).optional(),
    weightKg: z.number().min(1).max(400).optional(),
  }),
  triageNotes: z.string().trim().max(1000).optional(),
});

const clinicalUpdateSchema = z.object({
  status: z.enum(['in_consultation', 'completed', 'cancelled']),
  clinicalNotes: z.string().trim().max(3000).optional(),
});

const diagnosisSchema = z.object({
  icd10Code: z.string().trim().min(2).max(24).toUpperCase(),
  description: z.string().trim().min(3).max(400),
  severity: z.enum(['mild', 'moderate', 'severe']).default('moderate'),
  isPrimary: z.boolean().default(false),
});

encountersRouter.get(
  '/',
  authenticate,
  requireRoles('patient', 'doctor', 'nurse', 'admin'),
  async (req, res, next) => {
    try {
      const actor = req.user as AuthActor;
      const { db } = await getDbContext();

      let whereClause;
      if (actor.role === 'patient') {
        const own = await getPatientByUserId(actor.sub);
        if (!own) {
          res.json({ success: true, data: [], requestId: req.requestId });
          return;
        }
        whereClause = eq(schema.encounters.patientId, own.id);
      } else if (actor.role === 'doctor') {
        const prov = await getProviderByUserId(actor.sub);
        if (prov && req.query.patientId) {
          await assertPatientAccess({
            actor,
            patientId: String(req.query.patientId),
            scope: 'clinical_records',
            allowedRoles: ['doctor', 'nurse', 'admin'],
            action: 'encounter.list',
            resourceType: 'encounter',
            requestId: req.requestId,
            ipAddress: req.ip,
          });
          whereClause = eq(schema.encounters.patientId, String(req.query.patientId));
        } else if (prov) {
          whereClause = eq(schema.encounters.providerId, prov.id);
        }
      } else if (req.query.patientId) {
        await assertPatientAccess({
          actor,
          patientId: String(req.query.patientId),
          scope: 'clinical_records',
          allowedRoles: ['doctor', 'nurse', 'admin'],
          action: 'encounter.list',
          resourceType: 'encounter',
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        whereClause = eq(schema.encounters.patientId, String(req.query.patientId));
      }

      const rows = await db
        .select({
          id: schema.encounters.id,
          appointmentId: schema.encounters.appointmentId,
          patientId: schema.encounters.patientId,
          patientFirstName: schema.patients.firstName,
          patientLastName: schema.patients.lastName,
          patientMrn: schema.patients.mrn,
          providerId: schema.encounters.providerId,
          providerName: schema.users.fullName,
          status: schema.encounters.status,
          chiefComplaint: schema.encounters.chiefComplaint,
          vitalsJson: schema.encounters.vitalsJson,
          triageNotes: schema.encounters.triageNotes,
          clinicalNotes: schema.encounters.clinicalNotes,
          startedAt: schema.encounters.startedAt,
          completedAt: schema.encounters.completedAt,
        })
        .from(schema.encounters)
        .innerJoin(schema.patients, eq(schema.encounters.patientId, schema.patients.id))
        .innerJoin(schema.providers, eq(schema.encounters.providerId, schema.providers.id))
        .innerJoin(schema.users, eq(schema.providers.userId, schema.users.id))
        .where(whereClause)
        .orderBy(desc(schema.encounters.startedAt))
        .limit(50);

      res.json({ success: true, data: rows, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

encountersRouter.get(
  '/:id',
  authenticate,
  requireRoles('patient', 'doctor', 'nurse', 'admin'),
  async (req, res, next) => {
    try {
      const encounterId = String(req.params.id);
      const actor = req.user as AuthActor;
      const { db } = await getDbContext();

      const [enc] = await db
        .select()
        .from(schema.encounters)
        .where(eq(schema.encounters.id, encounterId))
        .limit(1);

      if (!enc) {
        throw new NotFoundError('Encounter');
      }

      await assertPatientAccess({
        actor,
        patientId: enc.patientId,
        scope: 'clinical_records',
        allowedRoles: ['patient', 'doctor', 'nurse', 'admin'],
        action: 'encounter.read',
        resourceType: 'encounter',
        resourceId: enc.id,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const [diagRows, rxRows, labRows] = await Promise.all([
        db.select().from(schema.diagnoses).where(eq(schema.diagnoses.encounterId, enc.id)),
        db.select().from(schema.prescriptions).where(eq(schema.prescriptions.encounterId, enc.id)),
        db.select().from(schema.labOrders).where(eq(schema.labOrders.encounterId, enc.id)),
      ]);

      res.json({
        success: true,
        data: {
          ...enc,
          diagnoses: diagRows,
          prescriptions: rxRows,
          labOrders: labRows,
        },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  }
);

encountersRouter.post(
  '/',
  authenticate,
  requireRoles('receptionist', 'nurse', 'doctor', 'admin'),
  async (req, res, next) => {
    try {
      const input = createEncounterSchema.parse(req.body);
      const actor = req.user as AuthActor;

      await assertPatientAccess({
        actor,
        patientId: input.patientId,
        allowedRoles: ['receptionist', 'nurse', 'doctor', 'admin'],
        action: 'encounter.create',
        resourceType: 'encounter',
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const { db } = await getDbContext();
      const created = await db.transaction(async (tx) => {
        const [enc] = await tx
          .insert(schema.encounters)
          .values({
            appointmentId: input.appointmentId ?? null,
            patientId: input.patientId,
            providerId: input.providerId,
            status: 'arrived',
            chiefComplaint: input.chiefComplaint,
          })
          .returning();

        if (input.appointmentId) {
          await tx
            .update(schema.appointments)
            .set({ status: 'in_progress', updatedAt: new Date() })
            .where(eq(schema.appointments.id, input.appointmentId));
        }
        return enc;
      });

      res.status(201).json({ success: true, data: created, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

encountersRouter.patch(
  '/:id/triage',
  authenticate,
  requireRoles('nurse', 'doctor', 'admin'),
  async (req, res, next) => {
    try {
      const encounterId = String(req.params.id);
      const input = triageSchema.parse(req.body);
      const actor = req.user as AuthActor;
      const { db } = await getDbContext();

      const [enc] = await db
        .select()
        .from(schema.encounters)
        .where(eq(schema.encounters.id, encounterId))
        .limit(1);

      if (!enc) {
        throw new NotFoundError('Encounter');
      }

      if (enc.status === 'completed' || enc.status === 'cancelled') {
        throw new ConflictError('Cannot triage a closed encounter', 'ENCOUNTER_CLOSED');
      }

      await assertPatientAccess({
        actor,
        patientId: enc.patientId,
        scope: 'clinical_records',
        allowedRoles: ['nurse', 'doctor', 'admin'],
        action: 'encounter.triage',
        resourceType: 'encounter',
        resourceId: enc.id,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const [updated] = await db
        .update(schema.encounters)
        .set({
          nurseId: actor.sub,
          vitalsJson: input.vitals,
          triageNotes: input.triageNotes ?? enc.triageNotes,
          status: enc.status === 'arrived' ? 'triaged' : enc.status,
          updatedAt: new Date(),
        })
        .where(eq(schema.encounters.id, encounterId))
        .returning();

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

encountersRouter.patch(
  '/:id/clinical',
  authenticate,
  requireRoles('doctor', 'admin'),
  async (req, res, next) => {
    try {
      const encounterId = String(req.params.id);
      const input = clinicalUpdateSchema.parse(req.body);
      const actor = req.user as AuthActor;
      const { db } = await getDbContext();

      const [enc] = await db
        .select()
        .from(schema.encounters)
        .where(eq(schema.encounters.id, encounterId))
        .limit(1);

      if (!enc) {
        throw new NotFoundError('Encounter');
      }

      await assertPatientAccess({
        actor,
        patientId: enc.patientId,
        scope: 'clinical_records',
        allowedRoles: ['doctor', 'admin'],
        action: 'encounter.clinical_update',
        resourceType: 'encounter',
        resourceId: enc.id,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const validTransitions: Record<string, string[]> = {
        arrived: ['in_consultation', 'cancelled'],
        triaged: ['in_consultation', 'completed', 'cancelled'],
        in_consultation: ['completed', 'cancelled'],
        completed: [],
        cancelled: [],
      };

      if (!validTransitions[enc.status]?.includes(input.status)) {
        throw new ConflictError(
          `Cannot transition encounter from '${enc.status}' to '${input.status}'`,
          'INVALID_TRANSITION'
        );
      }

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(schema.encounters)
          .set({
            status: input.status,
            clinicalNotes: input.clinicalNotes ?? enc.clinicalNotes,
            completedAt: input.status === 'completed' ? new Date() : enc.completedAt,
            updatedAt: new Date(),
          })
          .where(eq(schema.encounters.id, encounterId))
          .returning();

        if (input.status === 'completed' && enc.appointmentId) {
          await tx
            .update(schema.appointments)
            .set({ status: 'completed', updatedAt: new Date() })
            .where(eq(schema.appointments.id, enc.appointmentId));
        }

        return row;
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

encountersRouter.post(
  '/:id/diagnoses',
  authenticate,
  requireRoles('doctor'),
  async (req, res, next) => {
    try {
      const encounterId = String(req.params.id);
      const input = diagnosisSchema.parse(req.body);
      const actor = req.user as AuthActor;
      const { db } = await getDbContext();

      const [enc] = await db
        .select()
        .from(schema.encounters)
        .where(eq(schema.encounters.id, encounterId))
        .limit(1);

      if (!enc) {
        throw new NotFoundError('Encounter');
      }

      if (enc.status === 'cancelled') {
        throw new ForbiddenError('Cannot add diagnosis to a cancelled encounter');
      }

      await assertPatientAccess({
        actor,
        patientId: enc.patientId,
        scope: 'clinical_records',
        allowedRoles: ['doctor'],
        action: 'diagnosis.create',
        resourceType: 'diagnosis',
        resourceId: enc.id,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const [created] = await db
        .insert(schema.diagnoses)
        .values({
          encounterId: enc.id,
          patientId: enc.patientId,
          recordedByUserId: actor.sub,
          icd10Code: input.icd10Code,
          description: input.description,
          severity: input.severity,
          isPrimary: input.isPrimary,
        })
        .returning();

      res.status(201).json({ success: true, data: created, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

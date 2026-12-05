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

export const prescriptionsRouter = Router();

const createRxSchema = z.object({
  encounterId: z.string().uuid(),
  medicationName: z.string().trim().min(2).max(160),
  rxnormCode: z.string().max(32).optional(),
  dosage: z.string().trim().min(1).max(80),
  frequency: z.string().trim().min(2).max(80),
  durationDays: z.number().int().min(1).max(365),
  quantity: z.number().int().min(1).max(1000),
  instructions: z.string().max(500).default(''),
  status: z.enum(['draft', 'signed']).default('draft'),
});

const transitionSchema = z.object({
  status: z.enum(['signed', 'dispensed', 'cancelled']),
});

const RX_TRANSITIONS: Record<string, string[]> = {
  draft: ['signed', 'cancelled'],
  signed: ['dispensed', 'cancelled'],
  dispensed: [],
  cancelled: [],
};

prescriptionsRouter.get(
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
        whereClause = eq(schema.prescriptions.patientId, own.id);
      } else if (req.query.patientId) {
        await assertPatientAccess({
          actor,
          patientId: String(req.query.patientId),
          scope: 'prescriptions',
          allowedRoles: ['doctor', 'nurse', 'admin'],
          action: 'prescription.list',
          resourceType: 'prescription',
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        whereClause = eq(schema.prescriptions.patientId, String(req.query.patientId));
      }

      const rows = await db
        .select({
          id: schema.prescriptions.id,
          encounterId: schema.prescriptions.encounterId,
          patientId: schema.prescriptions.patientId,
          patientFirstName: schema.patients.firstName,
          patientLastName: schema.patients.lastName,
          patientMrn: schema.patients.mrn,
          prescriberId: schema.prescriptions.prescriberId,
          prescriberName: schema.users.fullName,
          medicationName: schema.prescriptions.medicationName,
          rxnormCode: schema.prescriptions.rxnormCode,
          dosage: schema.prescriptions.dosage,
          frequency: schema.prescriptions.frequency,
          durationDays: schema.prescriptions.durationDays,
          quantity: schema.prescriptions.quantity,
          instructions: schema.prescriptions.instructions,
          status: schema.prescriptions.status,
          signedAt: schema.prescriptions.signedAt,
          dispensedAt: schema.prescriptions.dispensedAt,
          createdAt: schema.prescriptions.createdAt,
        })
        .from(schema.prescriptions)
        .innerJoin(schema.patients, eq(schema.prescriptions.patientId, schema.patients.id))
        .innerJoin(schema.providers, eq(schema.prescriptions.prescriberId, schema.providers.id))
        .innerJoin(schema.users, eq(schema.providers.userId, schema.users.id))
        .where(whereClause)
        .orderBy(desc(schema.prescriptions.createdAt))
        .limit(100);

      res.json({ success: true, data: rows, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

prescriptionsRouter.post(
  '/',
  authenticate,
  requireRoles('doctor'),
  async (req, res, next) => {
    try {
      const input = createRxSchema.parse(req.body);
      const actor = req.user as AuthActor;
      const { db } = await getDbContext();

      const provider = await getProviderByUserId(actor.sub);
      if (!provider) {
        throw new ForbiddenError('Only credentialed clinical providers may prescribe');
      }

      const [enc] = await db
        .select()
        .from(schema.encounters)
        .where(eq(schema.encounters.id, input.encounterId))
        .limit(1);

      if (!enc) {
        throw new NotFoundError('Encounter');
      }
      if (enc.status === 'cancelled') {
        throw new ConflictError('Cannot prescribe on a cancelled encounter');
      }

      await assertPatientAccess({
        actor,
        patientId: enc.patientId,
        scope: 'prescriptions',
        allowedRoles: ['doctor'],
        action: 'prescription.create',
        resourceType: 'prescription',
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const [created] = await db
        .insert(schema.prescriptions)
        .values({
          encounterId: enc.id,
          patientId: enc.patientId,
          prescriberId: provider.id,
          medicationName: input.medicationName,
          rxnormCode: input.rxnormCode ?? null,
          dosage: input.dosage,
          frequency: input.frequency,
          durationDays: input.durationDays,
          quantity: input.quantity,
          instructions: input.instructions,
          status: input.status,
          signedAt: input.status === 'signed' ? new Date() : null,
        })
        .returning();

      res.status(201).json({ success: true, data: created, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

prescriptionsRouter.patch(
  '/:id/transition',
  authenticate,
  requireRoles('doctor', 'nurse', 'admin'),
  async (req, res, next) => {
    try {
      const rxId = String(req.params.id);
      const input = transitionSchema.parse(req.body);
      const actor = req.user as AuthActor;
      const { db } = await getDbContext();

      const [rx] = await db
        .select()
        .from(schema.prescriptions)
        .where(eq(schema.prescriptions.id, rxId))
        .limit(1);

      if (!rx) {
        throw new NotFoundError('Prescription');
      }

      if (input.status === 'signed' && actor.role !== 'doctor') {
        throw new ForbiddenError('Only a doctor may sign a prescription');
      }

      const allowedNext = RX_TRANSITIONS[rx.status] ?? [];
      if (!allowedNext.includes(input.status)) {
        throw new ConflictError(
          `Controlled workflow blocked: cannot move prescription from '${rx.status}' to '${input.status}'`,
          'INVALID_RX_TRANSITION'
        );
      }

      await assertPatientAccess({
        actor,
        patientId: rx.patientId,
        scope: 'prescriptions',
        allowedRoles: ['doctor', 'nurse', 'admin'],
        action: `prescription.transition.${input.status}`,
        resourceType: 'prescription',
        resourceId: rx.id,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const [updated] = await db
        .update(schema.prescriptions)
        .set({
          status: input.status,
          signedAt: input.status === 'signed' ? new Date() : rx.signedAt,
          dispensedAt: input.status === 'dispensed' ? new Date() : rx.dispensedAt,
          dispensedByUserId: input.status === 'dispensed' ? actor.sub : rx.dispensedByUserId,
          updatedAt: new Date(),
        })
        .where(eq(schema.prescriptions.id, rxId))
        .returning();

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

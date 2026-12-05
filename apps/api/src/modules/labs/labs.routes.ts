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
import { queueNotification } from '../../services/notification.service.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../utils/errors.js';

export const labsRouter = Router();

const createLabOrderSchema = z.object({
  encounterId: z.string().uuid(),
  testCode: z.string().trim().min(2).max(40).toUpperCase(),
  testName: z.string().trim().min(2).max(160),
  specimenType: z.string().trim().min(2).max(64),
  priority: z.enum(['routine', 'urgent', 'stat']).default('routine'),
  clinicalIndication: z.string().max(400).default(''),
});

const orderStatusSchema = z.object({
  status: z.enum(['collected', 'processing', 'cancelled']),
});

const submitResultSchema = z.object({
  patientId: z.string().uuid().optional(),
  valueNumeric: z.number().optional(),
  valueText: z.string().trim().min(1).max(300),
  unit: z.string().trim().min(1).max(40),
  referenceLow: z.number().optional(),
  referenceHigh: z.number().optional(),
  abnormalFlag: z.enum(['normal', 'low', 'high', 'critical']).optional(),
  technicianNotes: z.string().max(500).optional(),
  verifyNow: z.boolean().default(true),
});

const LAB_TRANSITIONS: Record<string, string[]> = {
  ordered: ['collected', 'cancelled'],
  collected: ['processing', 'cancelled'],
  processing: ['verified', 'cancelled'],
  verified: [],
  cancelled: [],
};

function computeAbnormalFlag(
  val?: number,
  low?: number,
  high?: number
): 'normal' | 'low' | 'high' | 'critical' {
  if (val === undefined) return 'normal';
  if (low !== undefined && val < low) {
    return val < low * 0.7 ? 'critical' : 'low';
  }
  if (high !== undefined && val > high) {
    return val > high * 1.4 ? 'critical' : 'high';
  }
  return 'normal';
}

labsRouter.get(
  '/orders',
  authenticate,
  requireRoles('patient', 'doctor', 'nurse', 'lab_technician', 'admin'),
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
        whereClause = eq(schema.labOrders.patientId, own.id);
      } else if (req.query.patientId) {
        await assertPatientAccess({
          actor,
          patientId: String(req.query.patientId),
          scope: 'lab_results',
          allowedRoles: ['doctor', 'nurse', 'lab_technician', 'admin'],
          action: 'lab_order.list',
          resourceType: 'lab_order',
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        whereClause = eq(schema.labOrders.patientId, String(req.query.patientId));
      }

      const orders = await db
        .select({
          id: schema.labOrders.id,
          encounterId: schema.labOrders.encounterId,
          patientId: schema.labOrders.patientId,
          patientFirstName: schema.patients.firstName,
          patientLastName: schema.patients.lastName,
          patientMrn: schema.patients.mrn,
          orderedByProviderId: schema.labOrders.orderedByProviderId,
          testCode: schema.labOrders.testCode,
          testName: schema.labOrders.testName,
          specimenType: schema.labOrders.specimenType,
          priority: schema.labOrders.priority,
          status: schema.labOrders.status,
          clinicalIndication: schema.labOrders.clinicalIndication,
          collectedAt: schema.labOrders.collectedAt,
          verifiedAt: schema.labOrders.verifiedAt,
          createdAt: schema.labOrders.createdAt,
          resultId: schema.labResults.id,
          resultValueText: schema.labResults.valueText,
          resultUnit: schema.labResults.unit,
          abnormalFlag: schema.labResults.abnormalFlag,
        })
        .from(schema.labOrders)
        .innerJoin(schema.patients, eq(schema.labOrders.patientId, schema.patients.id))
        .leftJoin(schema.labResults, eq(schema.labResults.labOrderId, schema.labOrders.id))
        .where(whereClause)
        .orderBy(desc(schema.labOrders.createdAt))
        .limit(100);

      res.json({ success: true, data: orders, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

labsRouter.post(
  '/orders',
  authenticate,
  requireRoles('doctor'),
  async (req, res, next) => {
    try {
      const input = createLabOrderSchema.parse(req.body);
      const actor = req.user as AuthActor;
      const { db } = await getDbContext();

      const provider = await getProviderByUserId(actor.sub);
      if (!provider) {
        throw new ForbiddenError('Only a credentialed doctor may place lab orders');
      }

      const [enc] = await db
        .select()
        .from(schema.encounters)
        .where(eq(schema.encounters.id, input.encounterId))
        .limit(1);

      if (!enc) {
        throw new NotFoundError('Encounter');
      }

      await assertPatientAccess({
        actor,
        patientId: enc.patientId,
        scope: 'clinical_records',
        allowedRoles: ['doctor'],
        action: 'lab_order.create',
        resourceType: 'lab_order',
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const [created] = await db
        .insert(schema.labOrders)
        .values({
          encounterId: enc.id,
          patientId: enc.patientId,
          orderedByProviderId: provider.id,
          testCode: input.testCode,
          testName: input.testName,
          specimenType: input.specimenType,
          priority: input.priority,
          clinicalIndication: input.clinicalIndication,
          status: 'ordered',
        })
        .returning();

      res.status(201).json({ success: true, data: created, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

labsRouter.patch(
  '/orders/:id/status',
  authenticate,
  requireRoles('lab_technician', 'nurse', 'doctor', 'admin'),
  async (req, res, next) => {
    try {
      const orderId = String(req.params.id);
      const input = orderStatusSchema.parse(req.body);
      const { db } = await getDbContext();

      const [order] = await db
        .select()
        .from(schema.labOrders)
        .where(eq(schema.labOrders.id, orderId))
        .limit(1);

      if (!order) {
        throw new NotFoundError('Lab order');
      }

      const allowedNext = LAB_TRANSITIONS[order.status] ?? [];
      if (!allowedNext.includes(input.status)) {
        throw new ConflictError(
          `Cannot transition lab order from '${order.status}' to '${input.status}'`,
          'INVALID_LAB_TRANSITION'
        );
      }

      const [updated] = await db
        .update(schema.labOrders)
        .set({
          status: input.status,
          collectedAt: input.status === 'collected' ? new Date() : order.collectedAt,
          updatedAt: new Date(),
        })
        .where(eq(schema.labOrders.id, orderId))
        .returning();

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

labsRouter.post(
  '/orders/:id/results',
  authenticate,
  requireRoles('lab_technician', 'doctor', 'admin'),
  async (req, res, next) => {
    try {
      const orderId = String(req.params.id);
      const input = submitResultSchema.parse(req.body);
      const actor = req.user as AuthActor;
      const { db } = await getDbContext();

      const [order] = await db
        .select()
        .from(schema.labOrders)
        .where(eq(schema.labOrders.id, orderId))
        .limit(1);

      if (!order) {
        throw new NotFoundError('Lab order');
      }

      if (order.status === 'cancelled' || order.status === 'verified') {
        throw new ConflictError(`Cannot submit result for lab order in '${order.status}' state`);
      }

      // Guard against Assessment 15 incorrect lab result association
      if (input.patientId && input.patientId !== order.patientId) {
        throw new ValidationError(
          'Patient ID mismatch: supplied patientId does not match the lab order patient'
        );
      }

      if (
        input.referenceLow !== undefined &&
        input.referenceHigh !== undefined &&
        input.referenceLow > input.referenceHigh
      ) {
        throw new ValidationError('referenceLow cannot exceed referenceHigh');
      }

      const computedFlag =
        input.abnormalFlag ??
        computeAbnormalFlag(input.valueNumeric, input.referenceLow, input.referenceHigh);

      const result = await db.transaction(async (tx) => {
        const now = new Date();
        const [inserted] = await tx
          .insert(schema.labResults)
          .values({
            labOrderId: order.id,
            patientId: order.patientId,
            valueNumeric: input.valueNumeric !== undefined ? String(input.valueNumeric) : null,
            valueText: input.valueText,
            unit: input.unit,
            referenceLow: input.referenceLow !== undefined ? String(input.referenceLow) : null,
            referenceHigh: input.referenceHigh !== undefined ? String(input.referenceHigh) : null,
            abnormalFlag: computedFlag,
            technicianNotes: input.technicianNotes ?? null,
            enteredByUserId: actor.sub,
            verifiedByUserId: input.verifyNow ? actor.sub : null,
            verifiedAt: input.verifyNow ? now : null,
          })
          .returning();

        await tx
          .update(schema.labOrders)
          .set({
            status: input.verifyNow ? 'verified' : 'processing',
            verifiedByUserId: input.verifyNow ? actor.sub : order.verifiedByUserId,
            verifiedAt: input.verifyNow ? now : order.verifiedAt,
            updatedAt: now,
          })
          .where(eq(schema.labOrders.id, order.id));

        return inserted;
      });

      const [patient] = await db
        .select()
        .from(schema.patients)
        .where(eq(schema.patients.id, order.patientId))
        .limit(1);

      if (patient && input.verifyNow) {
        await queueNotification({
          recipientUserId: patient.userId,
          recipientContact: patient.email,
          channel: 'email',
          templateName: 'lab_result_verified',
          subject: `Lab Result Ready: ${order.testName}`,
          body: `Your ${order.testName} (${order.testCode}) laboratory result has been verified and is available in your patient portal.`,
          idempotencyKey: `lab-verified-${order.id}`,
        });
      }

      res.status(201).json({ success: true, data: result, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

labsRouter.get(
  '/results/:patientId',
  authenticate,
  requireRoles('patient', 'doctor', 'nurse', 'lab_technician', 'admin'),
  async (req, res, next) => {
    try {
      const patientId = String(req.params.patientId);
      const actor = req.user as AuthActor;

      await assertPatientAccess({
        actor,
        patientId,
        scope: 'lab_results',
        allowedRoles: ['patient', 'doctor', 'nurse', 'lab_technician', 'admin'],
        action: 'lab_result.read',
        resourceType: 'lab_result',
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const { db } = await getDbContext();
      const rows = await db
        .select({
          id: schema.labResults.id,
          labOrderId: schema.labResults.labOrderId,
          testCode: schema.labOrders.testCode,
          testName: schema.labOrders.testName,
          specimenType: schema.labOrders.specimenType,
          valueNumeric: schema.labResults.valueNumeric,
          valueText: schema.labResults.valueText,
          unit: schema.labResults.unit,
          referenceLow: schema.labResults.referenceLow,
          referenceHigh: schema.labResults.referenceHigh,
          abnormalFlag: schema.labResults.abnormalFlag,
          technicianNotes: schema.labResults.technicianNotes,
          verifiedAt: schema.labResults.verifiedAt,
        })
        .from(schema.labResults)
        .innerJoin(schema.labOrders, eq(schema.labResults.labOrderId, schema.labOrders.id))
        .where(eq(schema.labResults.patientId, patientId))
        .orderBy(desc(schema.labResults.createdAt));

      res.json({ success: true, data: rows, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

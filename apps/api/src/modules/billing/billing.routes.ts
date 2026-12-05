import crypto from 'node:crypto';
import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDbContext, schema } from '../../db/index.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import {
  assertPatientAccess,
  getPatientByUserId,
  type AuthActor,
} from '../../services/authorization.service.js';
import { queueNotification } from '../../services/notification.service.js';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors.js';

export const billingRouter = Router();

const createInvoiceSchema = z.object({
  patientId: z.string().uuid(),
  encounterId: z.string().uuid().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  taxCents: z.number().int().min(0).default(0),
  discountCents: z.number().int().min(0).default(0),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(2).max(200),
        category: z.enum(['consultation', 'laboratory', 'medication', 'procedure', 'facility']),
        referenceId: z.string().uuid().optional(),
        quantity: z.number().int().min(1).max(100),
        unitPriceCents: z.number().int().min(0),
      })
    )
    .min(1),
});

const recordPaymentSchema = z.object({
  amountCents: z.number().int().positive(),
  method: z.enum(['card_sandbox', 'insurance_sandbox', 'bank_transfer', 'cash']),
  referenceCode: z.string().trim().min(3).max(80).optional(),
  idempotencyKey: z.string().max(128).optional(),
});

billingRouter.get(
  '/invoices',
  authenticate,
  requireRoles('patient', 'billing_officer', 'admin'),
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
        whereClause = eq(schema.invoices.patientId, own.id);
      } else if (req.query.patientId) {
        await assertPatientAccess({
          actor,
          patientId: String(req.query.patientId),
          scope: 'billing_details',
          allowedRoles: ['billing_officer', 'admin'],
          action: 'invoice.list',
          resourceType: 'invoice',
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        whereClause = eq(schema.invoices.patientId, String(req.query.patientId));
      }

      const rows = await db
        .select({
          id: schema.invoices.id,
          invoiceNumber: schema.invoices.invoiceNumber,
          patientId: schema.invoices.patientId,
          patientFirstName: schema.patients.firstName,
          patientLastName: schema.patients.lastName,
          patientMrn: schema.patients.mrn,
          encounterId: schema.invoices.encounterId,
          status: schema.invoices.status,
          subtotalCents: schema.invoices.subtotalCents,
          taxCents: schema.invoices.taxCents,
          discountCents: schema.invoices.discountCents,
          totalCents: schema.invoices.totalCents,
          paidCents: schema.invoices.paidCents,
          dueDate: schema.invoices.dueDate,
          issuedAt: schema.invoices.issuedAt,
          paidAt: schema.invoices.paidAt,
        })
        .from(schema.invoices)
        .innerJoin(schema.patients, eq(schema.invoices.patientId, schema.patients.id))
        .where(whereClause)
        .orderBy(desc(schema.invoices.issuedAt))
        .limit(100);

      res.json({ success: true, data: rows, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

billingRouter.get(
  '/invoices/:id',
  authenticate,
  requireRoles('patient', 'billing_officer', 'admin'),
  async (req, res, next) => {
    try {
      const invoiceId = String(req.params.id);
      const actor = req.user as AuthActor;
      const { db } = await getDbContext();

      const [inv] = await db
        .select()
        .from(schema.invoices)
        .where(eq(schema.invoices.id, invoiceId))
        .limit(1);

      if (!inv) {
        throw new NotFoundError('Invoice');
      }

      await assertPatientAccess({
        actor,
        patientId: inv.patientId,
        scope: 'billing_details',
        allowedRoles: ['patient', 'billing_officer', 'admin'],
        action: 'invoice.read',
        resourceType: 'invoice',
        resourceId: inv.id,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const [items, paymentRows] = await Promise.all([
        db.select().from(schema.invoiceItems).where(eq(schema.invoiceItems.invoiceId, inv.id)),
        db.select().from(schema.payments).where(eq(schema.payments.invoiceId, inv.id)),
      ]);

      res.json({
        success: true,
        data: { ...inv, items, payments: paymentRows },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  }
);

billingRouter.post(
  '/invoices',
  authenticate,
  requireRoles('billing_officer', 'admin'),
  async (req, res, next) => {
    try {
      const input = createInvoiceSchema.parse(req.body);
      const actor = req.user as AuthActor;

      const patient = await assertPatientAccess({
        actor,
        patientId: input.patientId,
        allowedRoles: ['billing_officer', 'admin'],
        action: 'invoice.create',
        resourceType: 'invoice',
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const subtotalCents = input.items.reduce(
        (sum, item) => sum + item.quantity * item.unitPriceCents,
        0
      );
      const totalCents = Math.max(0, subtotalCents + input.taxCents - input.discountCents);
      const invoiceNumber = `INV-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;

      const { db } = await getDbContext();
      const created = await db.transaction(async (tx) => {
        const [inv] = await tx
          .insert(schema.invoices)
          .values({
            invoiceNumber,
            patientId: input.patientId,
            encounterId: input.encounterId ?? null,
            status: totalCents === 0 ? 'paid' : 'issued',
            subtotalCents,
            taxCents: input.taxCents,
            discountCents: input.discountCents,
            totalCents,
            paidCents: 0,
            dueDate: input.dueDate,
            createdByUserId: actor.sub,
          })
          .returning();

        const itemRows = await tx
          .insert(schema.invoiceItems)
          .values(
            input.items.map((item) => ({
              invoiceId: inv.id,
              description: item.description,
              category: item.category,
              referenceId: item.referenceId ?? null,
              quantity: item.quantity,
              unitPriceCents: item.unitPriceCents,
              totalCents: item.quantity * item.unitPriceCents,
            }))
          )
          .returning();

        return { ...inv, items: itemRows };
      });

      await queueNotification({
        recipientUserId: patient.userId,
        recipientContact: patient.email,
        channel: 'email',
        templateName: 'invoice_issued',
        subject: `MediCore Invoice ${created.invoiceNumber}`,
        body: `An invoice of $${(created.totalCents / 100).toFixed(2)} has been issued with due date ${created.dueDate}.`,
        idempotencyKey: `invoice-issued-${created.id}`,
      });

      res.status(201).json({ success: true, data: created, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

billingRouter.post(
  '/invoices/:id/payments',
  authenticate,
  requireRoles('patient', 'billing_officer', 'admin'),
  async (req, res, next) => {
    try {
      const invoiceId = String(req.params.id);
      const input = recordPaymentSchema.parse(req.body);
      const actor = req.user as AuthActor;
      const { db } = await getDbContext();

      const idempotencyKey =
        input.idempotencyKey ?? req.header('idempotency-key') ?? null;

      if (idempotencyKey) {
        const [existingPayment] = await db
          .select()
          .from(schema.payments)
          .where(eq(schema.payments.idempotencyKey, idempotencyKey))
          .limit(1);
        if (existingPayment) {
          res.json({ success: true, data: existingPayment, idempotentReplay: true, requestId: req.requestId });
          return;
        }
      }

      const [inv] = await db
        .select()
        .from(schema.invoices)
        .where(eq(schema.invoices.id, invoiceId))
        .limit(1);

      if (!inv) {
        throw new NotFoundError('Invoice');
      }

      await assertPatientAccess({
        actor,
        patientId: inv.patientId,
        allowedRoles: ['patient', 'billing_officer', 'admin'],
        action: 'invoice.payment.create',
        resourceType: 'invoice',
        resourceId: inv.id,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      if (inv.status === 'void' || inv.status === 'paid') {
        throw new ConflictError(`Cannot accept payment on an invoice in '${inv.status}' status`);
      }

      const remaining = inv.totalCents - inv.paidCents;
      if (input.amountCents > remaining) {
        throw new ValidationError(
          `Payment amount (${input.amountCents} cents) exceeds remaining balance (${remaining} cents)`
        );
      }

      const result = await db.transaction(async (tx) => {
        const refCode = input.referenceCode ?? `PAY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const [payment] = await tx
          .insert(schema.payments)
          .values({
            invoiceId: inv.id,
            amountCents: input.amountCents,
            method: input.method,
            referenceCode: refCode,
            idempotencyKey,
            recordedByUserId: actor.sub,
          })
          .returning();

        const newPaid = inv.paidCents + input.amountCents;
        const newStatus = newPaid >= inv.totalCents ? 'paid' : 'partially_paid';

        const [updatedInvoice] = await tx
          .update(schema.invoices)
          .set({
            paidCents: newPaid,
            status: newStatus,
            paidAt: newStatus === 'paid' ? new Date() : inv.paidAt,
            updatedAt: new Date(),
          })
          .where(eq(schema.invoices.id, inv.id))
          .returning();

        return { payment, invoice: updatedInvoice };
      });

      res.status(201).json({ success: true, data: result, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

billingRouter.patch(
  '/invoices/:id/void',
  authenticate,
  requireRoles('billing_officer', 'admin'),
  async (req, res, next) => {
    try {
      const invoiceId = String(req.params.id);
      const { db } = await getDbContext();
      const [inv] = await db
        .select()
        .from(schema.invoices)
        .where(eq(schema.invoices.id, invoiceId))
        .limit(1);

      if (!inv) {
        throw new NotFoundError('Invoice');
      }
      if (inv.paidCents > 0) {
        throw new ConflictError('Cannot void an invoice that already has recorded payments');
      }

      const [updated] = await db
        .update(schema.invoices)
        .set({ status: 'void', updatedAt: new Date() })
        .where(eq(schema.invoices.id, invoiceId))
        .returning();

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

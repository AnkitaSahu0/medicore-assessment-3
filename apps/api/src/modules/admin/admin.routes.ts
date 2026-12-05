import { Router } from 'express';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDbContext, schema } from '../../db/index.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { hashPassword } from '../../utils/crypto.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { recordAudit } from '../../services/audit.service.js';
import { processNotificationOutbox } from '../../services/queue.service.js';
import { env } from '../../config/env.js';

export const adminRouter = Router();

const createStaffSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  role: z.enum(['receptionist', 'doctor', 'nurse', 'lab_technician', 'billing_officer', 'admin']),
  fullName: z.string().trim().min(2).max(160),
  phone: z.string().max(40).optional(),
  departmentId: z.string().uuid().optional(),
  specialty: z.string().max(120).optional(),
  licenseNumber: z.string().max(64).optional(),
  timezone: z.string().max(64).default('UTC'),
});

adminRouter.get(
  '/audit-logs',
  authenticate,
  requireRoles('admin'),
  async (req, res, next) => {
    try {
      const { db } = await getDbContext();
      const limit = Math.min(Number(req.query.limit ?? 50), 200);
      const outcome = req.query.outcome ? String(req.query.outcome) : undefined;

      const rows = await db
        .select()
        .from(schema.auditLogs)
        .where(outcome ? eq(schema.auditLogs.outcome, outcome) : undefined)
        .orderBy(desc(schema.auditLogs.createdAt))
        .limit(limit);

      res.json({ success: true, data: rows, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get(
  '/notifications',
  authenticate,
  requireRoles('admin', 'receptionist'),
  async (req, res, next) => {
    try {
      const { db } = await getDbContext();
      const rows = await db
        .select()
        .from(schema.notificationOutbox)
        .orderBy(desc(schema.notificationOutbox.createdAt))
        .limit(50);

      res.json({ success: true, data: rows, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/notifications/:id/retry',
  authenticate,
  requireRoles('admin', 'receptionist'),
  async (req, res, next) => {
    try {
      const outboxId = String(req.params.id);
      await processNotificationOutbox(outboxId);
      const { db } = await getDbContext();
      const [updated] = await db
        .select()
        .from(schema.notificationOutbox)
        .where(eq(schema.notificationOutbox.id, outboxId))
        .limit(1);
      if (!updated) throw new NotFoundError('Notification');
      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get(
  '/job-failures',
  authenticate,
  requireRoles('admin'),
  async (req, res, next) => {
    try {
      const { db } = await getDbContext();
      const rows = await db
        .select()
        .from(schema.jobFailures)
        .orderBy(desc(schema.jobFailures.createdAt))
        .limit(50);

      res.json({ success: true, data: rows, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/job-failures/:id/resolve',
  authenticate,
  requireRoles('admin'),
  async (req, res, next) => {
    try {
      const { db } = await getDbContext();
      const [updated] = await db
        .update(schema.jobFailures)
        .set({ resolvedAt: new Date() })
        .where(eq(schema.jobFailures.id, String(req.params.id)))
        .returning();
      if (!updated) throw new NotFoundError('JobFailure');
      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get(
  '/users',
  authenticate,
  requireRoles('admin'),
  async (req, res, next) => {
    try {
      const { db } = await getDbContext();
      const rows = await db
        .select({
          id: schema.users.id,
          email: schema.users.email,
          role: schema.users.role,
          fullName: schema.users.fullName,
          phone: schema.users.phone,
          isActive: schema.users.isActive,
          createdAt: schema.users.createdAt,
        })
        .from(schema.users)
        .orderBy(desc(schema.users.createdAt));

      res.json({ success: true, data: rows, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/users',
  authenticate,
  requireRoles('admin'),
  async (req, res, next) => {
    try {
      const input = createStaffSchema.parse(req.body);
      const { db } = await getDbContext();
      const normalizedEmail = input.email.toLowerCase();

      const [existing] = await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(eq(schema.users.email, normalizedEmail))
        .limit(1);

      if (existing) {
        throw new ConflictError('User with this email already exists', 'EMAIL_EXISTS');
      }

      const created = await db.transaction(async (tx) => {
        const [userRow] = await tx
          .insert(schema.users)
          .values({
            email: normalizedEmail,
            passwordHash: hashPassword(input.password),
            role: input.role,
            fullName: input.fullName,
            phone: input.phone ?? null,
          })
          .returning();

        const user = {
          id: userRow.id,
          email: userRow.email,
          role: userRow.role,
          fullName: userRow.fullName,
          phone: userRow.phone,
          isActive: userRow.isActive,
        };

        if (input.role === 'doctor' && input.departmentId) {
          await tx.insert(schema.providers).values({
            userId: user.id,
            departmentId: input.departmentId,
            specialty: input.specialty ?? 'General Medicine',
            licenseNumber: input.licenseNumber ?? `LIC-${Date.now()}`,
            timezone: input.timezone,
          });
        }

        return user;
      });

      await recordAudit({
        requestId: req.requestId,
        actorUserId: req.user!.sub,
        actorRole: req.user!.role,
        action: 'admin.user.create',
        resourceType: 'user',
        resourceId: created.id,
        outcome: 'allow',
        ipAddress: req.ip,
      });

      res.status(201).json({ success: true, data: created, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

// Operational overview combining DB counts + FastAPI analytics service (with resilient fallback)
adminRouter.get(
  '/analytics/overview',
  authenticate,
  requireRoles('admin', 'doctor', 'billing_officer', 'lab_technician', 'receptionist'),
  async (req, res, next) => {
    try {
      const { db } = await getDbContext();
      const [
        appointmentsRows,
        encountersRows,
        labOrdersRows,
        invoicesRows,
        auditRows,
      ] = await Promise.all([
        db.select().from(schema.appointments),
        db.select().from(schema.encounters),
        db.select().from(schema.labOrders),
        db.select().from(schema.invoices),
        db
          .select({ count: sql<number>`count(*)` })
          .from(schema.auditLogs)
          .where(eq(schema.auditLogs.outcome, 'deny')),
      ]);

      let pythonAnalytics: unknown = null;
      let analyticsSource = 'express-fallback';

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2500);
        const resp = await fetch(`${env.analyticsServiceUrl}/api/v1/analytics/operational-summary`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-service-key': env.analyticsApiKey,
          },
          body: JSON.stringify({
            appointments: appointmentsRows.map((a) => ({
              appointment_id: a.id,
              department_id: a.departmentId,
              provider_id: a.providerId,
              starts_at: a.startsAt.toISOString(),
              ends_at: a.endsAt.toISOString(),
              status: a.status,
            })),
            lab_orders: labOrdersRows.map((l) => ({
              order_id: l.id,
              test_code: l.testCode,
              priority: l.priority,
              status: l.status,
              ordered_at: l.createdAt.toISOString(),
              collected_at: l.collectedAt ? l.collectedAt.toISOString() : null,
              verified_at: l.verifiedAt ? l.verifiedAt.toISOString() : null,
            })),
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (resp.ok) {
          pythonAnalytics = await resp.json();
          analyticsSource = 'fastapi-analytics';
        }
      } catch {
        // Resilient degradation when analytics microservice is offline
      }

      const totalBilledCents = invoicesRows.reduce((acc, inv) => acc + inv.totalCents, 0);
      const totalCollectedCents = invoicesRows.reduce((acc, inv) => acc + inv.paidCents, 0);

      res.json({
        success: true,
        data: {
          analyticsSource,
          counts: {
            totalAppointments: appointmentsRows.length,
            activeEncounters: encountersRows.filter((e) => e.status !== 'completed' && e.status !== 'cancelled').length,
            pendingLabOrders: labOrdersRows.filter((l) => l.status !== 'verified' && l.status !== 'cancelled').length,
            totalBilledCents,
            totalCollectedCents,
            deniedAccessAttempts: Number(auditRows[0]?.count ?? 0),
          },
          operationalAnalytics: pythonAnalytics,
        },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  }
);

import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDbContext, schema } from '../../db/index.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { NotFoundError, ValidationError } from '../../utils/errors.js';
import { recordAudit } from '../../services/audit.service.js';

export const departmentsRouter = Router();

const createDepartmentSchema = z.object({
  code: z.string().trim().min(2).max(32).toUpperCase(),
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().min(5).max(500),
  floorLocation: z.string().trim().min(2).max(80),
  phoneExt: z.string().trim().min(2).max(20),
});

const scheduleBlockSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  timezone: z.string().min(2).max(64).default('UTC'),
  isActive: z.boolean().default(true),
});

// Public directory of active hospital departments (no sensitive patient data)
departmentsRouter.get('/departments', async (req, res, next) => {
  try {
    const { db } = await getDbContext();
    const rows = await db
      .select()
      .from(schema.departments)
      .where(eq(schema.departments.isActive, true));

    res.json({ success: true, data: rows, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

departmentsRouter.post(
  '/departments',
  authenticate,
  requireRoles('admin'),
  async (req, res, next) => {
    try {
      const input = createDepartmentSchema.parse(req.body);
      const { db } = await getDbContext();
      const [created] = await db.insert(schema.departments).values(input).returning();

      await recordAudit({
        requestId: req.requestId,
        actorUserId: req.user!.sub,
        actorRole: req.user!.role,
        action: 'department.create',
        resourceType: 'department',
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

// Public directory of clinical providers + their departments & weekly schedules
departmentsRouter.get('/providers', async (req, res, next) => {
  try {
    const { db } = await getDbContext();
    const providerRows = await db
      .select({
        id: schema.providers.id,
        userId: schema.providers.userId,
        fullName: schema.users.fullName,
        departmentId: schema.providers.departmentId,
        departmentName: schema.departments.name,
        departmentCode: schema.departments.code,
        specialty: schema.providers.specialty,
        licenseNumber: schema.providers.licenseNumber,
        timezone: schema.providers.timezone,
        consultationFeeCents: schema.providers.consultationFeeCents,
        slotDurationMinutes: schema.providers.slotDurationMinutes,
        bio: schema.providers.bio,
        isAcceptingPatients: schema.providers.isAcceptingPatients,
      })
      .from(schema.providers)
      .innerJoin(schema.users, eq(schema.providers.userId, schema.users.id))
      .innerJoin(schema.departments, eq(schema.providers.departmentId, schema.departments.id));

    const scheduleRows = await db
      .select()
      .from(schema.providerSchedules)
      .where(eq(schema.providerSchedules.isActive, true));

    const enriched = providerRows.map((p) => ({
      ...p,
      schedules: scheduleRows.filter((s) => s.providerId === p.id),
    }));

    res.json({ success: true, data: enriched, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

departmentsRouter.put(
  '/providers/:id/schedules',
  authenticate,
  requireRoles('admin', 'doctor'),
  async (req, res, next) => {
    try {
      const providerId = String(req.params.id);
      const blocks = z.array(scheduleBlockSchema).min(1).parse(req.body?.schedules);

      for (const b of blocks) {
        if (b.startTime >= b.endTime) {
          throw new ValidationError('Schedule startTime must be earlier than endTime');
        }
      }

      const { db } = await getDbContext();
      const [provider] = await db
        .select()
        .from(schema.providers)
        .where(eq(schema.providers.id, providerId))
        .limit(1);

      if (!provider) {
        throw new NotFoundError('Provider');
      }

      if (req.user!.role === 'doctor' && provider.userId !== req.user!.sub) {
        throw new ValidationError('Doctors may only update their own schedule');
      }

      const updated = await db.transaction(async (tx) => {
        await tx
          .delete(schema.providerSchedules)
          .where(eq(schema.providerSchedules.providerId, providerId));
        return tx
          .insert(schema.providerSchedules)
          .values(blocks.map((b) => ({ ...b, providerId })))
          .returning();
      });

      await recordAudit({
        requestId: req.requestId,
        actorUserId: req.user!.sub,
        actorRole: req.user!.role,
        action: 'provider.schedules.update',
        resourceType: 'provider',
        resourceId: providerId,
        outcome: 'allow',
        ipAddress: req.ip,
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

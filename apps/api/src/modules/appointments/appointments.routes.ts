import crypto from 'node:crypto';
import { Router } from 'express';
import { and, asc, desc, eq, gte, lt, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDbContext, schema } from '../../db/index.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import {
  assertPatientAccess,
  getPatientByUserId,
  getProviderByUserId,
  type AuthActor,
} from '../../services/authorization.service.js';
import { recordAudit } from '../../services/audit.service.js';
import { queueNotification } from '../../services/notification.service.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../utils/errors.js';

export const appointmentsRouter = Router();

const createAppointmentSchema = z.object({
  patientId: z.string().uuid(),
  providerId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }).optional(),
  timezone: z.string().min(2).max(64).default('UTC'),
  reason: z.string().trim().min(3).max(400),
  notes: z.string().max(1000).optional(),
  idempotencyKey: z.string().max(128).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(['checked_in', 'in_progress', 'completed', 'cancelled', 'no_show']),
  cancelledReason: z.string().max(400).optional(),
});

const waitlistCreateSchema = z.object({
  patientId: z.string().uuid(),
  providerId: z.string().uuid(),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  priority: z.enum(['routine', 'urgent']).default('routine'),
  notes: z.string().max(400).optional(),
});

const ALLOWED_STATUS_TRANSITIONS: Record<string, string[]> = {
  scheduled: ['checked_in', 'cancelled', 'no_show'],
  checked_in: ['in_progress', 'cancelled', 'no_show'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
  no_show: [],
};

function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function getLocalDayAndMinutes(date: Date, timeZone: string): { dayOfWeek: number; minutes: number; dateStr: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const dayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const hour = Number(map.hour === '24' ? '0' : map.hour);
  const minute = Number(map.minute);
  return {
    dayOfWeek: dayMap[map.weekday] ?? date.getUTCDay(),
    minutes: hour * 60 + minute,
    dateStr: `${map.year}-${map.month}-${map.day}`,
  };
}

appointmentsRouter.get('/availability', authenticate, async (req, res, next) => {
  try {
    const providerId = String(req.query.providerId ?? '');
    const dateStr = String(req.query.date ?? '');
    if (!providerId || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new ValidationError('providerId and date (YYYY-MM-DD) are required');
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

    const targetDate = new Date(`${dateStr}T00:00:00Z`);
    const dayOfWeek = targetDate.getUTCDay();

    const schedules = await db
      .select()
      .from(schema.providerSchedules)
      .where(
        and(
          eq(schema.providerSchedules.providerId, providerId),
          eq(schema.providerSchedules.dayOfWeek, dayOfWeek),
          eq(schema.providerSchedules.isActive, true)
        )
      );

    if (schedules.length === 0) {
      res.json({ success: true, data: { providerId, date: dateStr, timezone: provider.timezone, slots: [] }, requestId: req.requestId });
      return;
    }

    const dayStart = new Date(`${dateStr}T00:00:00Z`);
    const dayEnd = new Date(dayStart.getTime() + 48 * 60 * 60 * 1000);

    const existing = await db
      .select({
        startsAt: schema.appointments.startsAt,
        endsAt: schema.appointments.endsAt,
      })
      .from(schema.appointments)
      .where(
        and(
          eq(schema.appointments.providerId, providerId),
          ne(schema.appointments.status, 'cancelled'),
          ne(schema.appointments.status, 'no_show'),
          gte(schema.appointments.startsAt, new Date(dayStart.getTime() - 24 * 60 * 60 * 1000)),
          lt(schema.appointments.startsAt, dayEnd)
        )
      );

    const slots: Array<{ startsAt: string; endsAt: string; available: boolean }> = [];
    const durationMs = provider.slotDurationMinutes * 60 * 1000;

    for (const sched of schedules) {
      const startMins = parseTimeToMinutes(sched.startTime);
      const endMins = parseTimeToMinutes(sched.endTime);

      for (let mins = startMins; mins + provider.slotDurationMinutes <= endMins; mins += provider.slotDurationMinutes) {
        const slotStart = new Date(dayStart.getTime() + mins * 60 * 1000);
        const slotEnd = new Date(slotStart.getTime() + durationMs);
        const overlaps = existing.some(
          (a) => a.startsAt.getTime() < slotEnd.getTime() && a.endsAt.getTime() > slotStart.getTime()
        );
        slots.push({
          startsAt: slotStart.toISOString(),
          endsAt: slotEnd.toISOString(),
          available: !overlaps,
        });
      }
    }

    res.json({
      success: true,
      data: {
        providerId,
        date: dateStr,
        timezone: provider.timezone,
        slotDurationMinutes: provider.slotDurationMinutes,
        slots,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

appointmentsRouter.get('/', authenticate, async (req, res, next) => {
  try {
    const { db } = await getDbContext();
    const actor = req.user as AuthActor;
    const limit = Math.min(Number(req.query.limit ?? 50), 100);
    const offset = Math.max(Number(req.query.offset ?? 0), 0);

    let filterCondition;
    if (actor.role === 'patient') {
      const patient = await getPatientByUserId(actor.sub);
      if (!patient) {
        res.json({ success: true, data: [], requestId: req.requestId });
        return;
      }
      filterCondition = eq(schema.appointments.patientId, patient.id);
    } else if (actor.role === 'doctor') {
      const provider = await getProviderByUserId(actor.sub);
      if (provider && req.query.scope !== 'all') {
        filterCondition = eq(schema.appointments.providerId, provider.id);
      }
    } else if (req.query.patientId) {
      filterCondition = eq(schema.appointments.patientId, String(req.query.patientId));
    }

    const rows = await db
      .select({
        id: schema.appointments.id,
        patientId: schema.appointments.patientId,
        patientFirstName: schema.patients.firstName,
        patientLastName: schema.patients.lastName,
        patientMrn: schema.patients.mrn,
        providerId: schema.appointments.providerId,
        providerName: schema.users.fullName,
        specialty: schema.providers.specialty,
        departmentId: schema.appointments.departmentId,
        departmentName: schema.departments.name,
        startsAt: schema.appointments.startsAt,
        endsAt: schema.appointments.endsAt,
        timezone: schema.appointments.timezone,
        status: schema.appointments.status,
        reason: schema.appointments.reason,
        notes: schema.appointments.notes,
        cancelledReason: schema.appointments.cancelledReason,
        createdAt: schema.appointments.createdAt,
      })
      .from(schema.appointments)
      .innerJoin(schema.patients, eq(schema.appointments.patientId, schema.patients.id))
      .innerJoin(schema.providers, eq(schema.appointments.providerId, schema.providers.id))
      .innerJoin(schema.users, eq(schema.providers.userId, schema.users.id))
      .innerJoin(schema.departments, eq(schema.appointments.departmentId, schema.departments.id))
      .where(filterCondition)
      .orderBy(desc(schema.appointments.startsAt))
      .limit(limit)
      .offset(offset);

    res.json({ success: true, data: rows, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

appointmentsRouter.post(
  '/',
  authenticate,
  requireRoles('patient', 'receptionist', 'doctor', 'nurse', 'admin'),
  async (req, res, next) => {
    try {
      const input = createAppointmentSchema.parse(req.body);
      const actor = req.user as AuthActor;

      // Patients may only book for themselves
      await assertPatientAccess({
        actor,
        patientId: input.patientId,
        allowedRoles: ['patient', 'receptionist', 'doctor', 'nurse', 'admin'],
        action: 'appointment.create',
        resourceType: 'appointment',
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const { db } = await getDbContext();
      const idempotencyKey =
        input.idempotencyKey ?? req.header('idempotency-key') ?? null;

      if (idempotencyKey) {
        const [existingByKey] = await db
          .select()
          .from(schema.appointments)
          .where(eq(schema.appointments.idempotencyKey, idempotencyKey))
          .limit(1);
        if (existingByKey) {
          res.status(200).json({ success: true, data: existingByKey, idempotentReplay: true, requestId: req.requestId });
          return;
        }
      }

      const startsAt = new Date(input.startsAt);
      if (Number.isNaN(startsAt.getTime())) {
        throw new ValidationError('Invalid startsAt timestamp');
      }

      const result = await db.transaction(async (tx) => {
        // Row-level lock on provider serializes concurrent bookings for the same doctor
        await tx.execute(sql`SELECT id FROM providers WHERE id = ${input.providerId} FOR UPDATE`);

        const [provider] = await tx
          .select()
          .from(schema.providers)
          .where(eq(schema.providers.id, input.providerId))
          .limit(1);

        if (!provider) {
          throw new NotFoundError('Provider');
        }
        if (!provider.isAcceptingPatients) {
          throw new ConflictError('Provider is currently not accepting new appointments', 'PROVIDER_UNAVAILABLE');
        }

        const endsAt = input.endsAt
          ? new Date(input.endsAt)
          : new Date(startsAt.getTime() + provider.slotDurationMinutes * 60 * 1000);

        if (endsAt <= startsAt) {
          throw new ValidationError('Appointment endsAt must be after startsAt');
        }

        // Validate against provider's schedule in provider timezone
        const localStart = getLocalDayAndMinutes(startsAt, provider.timezone);
        const localEnd = getLocalDayAndMinutes(endsAt, provider.timezone);

        const daySchedules = await tx
          .select()
          .from(schema.providerSchedules)
          .where(
            and(
              eq(schema.providerSchedules.providerId, provider.id),
              eq(schema.providerSchedules.dayOfWeek, localStart.dayOfWeek),
              eq(schema.providerSchedules.isActive, true)
            )
          );

        const fitsSchedule = daySchedules.some((s) => {
          const sMin = parseTimeToMinutes(s.startTime);
          const eMin = parseTimeToMinutes(s.endTime);
          return localStart.minutes >= sMin && localEnd.minutes <= eMin && localStart.dateStr === localEnd.dateStr;
        });

        if (!fitsSchedule && daySchedules.length > 0) {
          throw new ConflictError(
            `Requested slot is outside provider's configured schedule (${provider.timezone})`,
            'OUTSIDE_SCHEDULE'
          );
        }

        // Explicit overlap query inside locked transaction (complemented by DB trigger)
        const overlapping = await tx
          .select({ id: schema.appointments.id })
          .from(schema.appointments)
          .where(
            and(
              eq(schema.appointments.providerId, provider.id),
              ne(schema.appointments.status, 'cancelled'),
              ne(schema.appointments.status, 'no_show'),
              lt(schema.appointments.startsAt, endsAt),
              sql`${schema.appointments.endsAt} > ${startsAt}`
            )
          )
          .limit(1);

        if (overlapping.length > 0) {
          throw new ConflictError(
            'Provider already has an overlapping appointment during this time window',
            'APPOINTMENT_CONFLICT'
          );
        }

        const [patient] = await tx
          .select()
          .from(schema.patients)
          .where(eq(schema.patients.id, input.patientId))
          .limit(1);

        if (!patient) {
          throw new NotFoundError('Patient');
        }

        const [created] = await tx
          .insert(schema.appointments)
          .values({
            patientId: input.patientId,
            providerId: provider.id,
            departmentId: provider.departmentId,
            startsAt,
            endsAt,
            timezone: input.timezone || provider.timezone,
            status: 'scheduled',
            reason: input.reason,
            notes: input.notes ?? null,
            idempotencyKey,
            bookedByUserId: actor.sub,
          })
          .returning();

        return { created, patient };
      });

      await queueNotification({
        recipientUserId: result.patient.userId,
        recipientContact: result.patient.email,
        channel: 'email',
        templateName: 'appointment_confirmed',
        subject: 'MediCore Appointment Confirmed',
        body: `Your appointment on ${result.created.startsAt.toISOString()} (${result.created.timezone}) is confirmed.`,
        idempotencyKey: `appt-confirm-${result.created.id}`,
      });

      await recordAudit({
        requestId: req.requestId,
        actorUserId: actor.sub,
        actorRole: actor.role,
        action: 'appointment.create',
        resourceType: 'appointment',
        resourceId: result.created.id,
        patientId: result.created.patientId,
        outcome: 'allow',
        ipAddress: req.ip,
      });

      res.status(201).json({ success: true, data: result.created, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

appointmentsRouter.patch('/:id/status', authenticate, async (req, res, next) => {
  try {
    const appointmentId = String(req.params.id);
    const input = updateStatusSchema.parse(req.body);
    const actor = req.user as AuthActor;
    const { db } = await getDbContext();

    const [appt] = await db
      .select()
      .from(schema.appointments)
      .where(eq(schema.appointments.id, appointmentId))
      .limit(1);

    if (!appt) {
      throw new NotFoundError('Appointment');
    }

    if (actor.role === 'patient') {
      const ownPatient = await getPatientByUserId(actor.sub);
      if (!ownPatient || ownPatient.id !== appt.patientId) {
        throw new ForbiddenError('Cannot modify another patient appointment');
      }
      if (input.status !== 'cancelled') {
        throw new ForbiddenError('Patients may only cancel their own appointments');
      }
    } else if (!['receptionist', 'doctor', 'nurse', 'admin'].includes(actor.role)) {
      throw new ForbiddenError('Role cannot update appointment status');
    }

    const allowedNext = ALLOWED_STATUS_TRANSITIONS[appt.status] ?? [];
    if (!allowedNext.includes(input.status)) {
      throw new ConflictError(
        `Invalid appointment transition from '${appt.status}' to '${input.status}'`,
        'INVALID_TRANSITION'
      );
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.appointments)
        .set({
          status: input.status,
          cancelledReason: input.status === 'cancelled' ? input.cancelledReason ?? 'Cancelled by user' : appt.cancelledReason,
          updatedAt: new Date(),
        })
        .where(eq(schema.appointments.id, appointmentId))
        .returning();

      // If cancelled, check waiting list for matching provider and mark top waiting entry as 'offered'
      let offeredWaitlist: typeof schema.waitingList.$inferSelect | null = null;
      if (input.status === 'cancelled') {
        const [nextWait] = await tx
          .select()
          .from(schema.waitingList)
          .where(
            and(
              eq(schema.waitingList.providerId, appt.providerId),
              eq(schema.waitingList.status, 'waiting')
            )
          )
          .orderBy(desc(schema.waitingList.priority), asc(schema.waitingList.createdAt))
          .limit(1);

        if (nextWait) {
          const [updatedWait] = await tx
            .update(schema.waitingList)
            .set({ status: 'offered', updatedAt: new Date() })
            .where(eq(schema.waitingList.id, nextWait.id))
            .returning();
          offeredWaitlist = updatedWait;
        }
      }

      return { row, offeredWaitlist };
    });

    if (updated.offeredWaitlist) {
      const [waitPatient] = await db
        .select()
        .from(schema.patients)
        .where(eq(schema.patients.id, updated.offeredWaitlist.patientId))
        .limit(1);

      if (waitPatient) {
        await queueNotification({
          recipientUserId: waitPatient.userId,
          recipientContact: waitPatient.email,
          channel: 'email',
          templateName: 'waitlist_slot_opened',
          subject: 'MediCore Waitlist Opening Available',
          body: `A slot opened on ${appt.startsAt.toISOString()} with your requested provider. Contact reception or your portal to confirm.`,
          idempotencyKey: `waitlist-offer-${updated.offeredWaitlist.id}-${appt.id}`,
        });
      }
    }

    await recordAudit({
      requestId: req.requestId,
      actorUserId: actor.sub,
      actorRole: actor.role,
      action: `appointment.status.${input.status}`,
      resourceType: 'appointment',
      resourceId: appointmentId,
      patientId: appt.patientId,
      outcome: 'allow',
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      data: updated.row,
      waitlistOffered: updated.offeredWaitlist,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

appointmentsRouter.get('/waiting-list', authenticate, async (req, res, next) => {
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
      whereClause = eq(schema.waitingList.patientId, own.id);
    }

    const rows = await db
      .select({
        id: schema.waitingList.id,
        patientId: schema.waitingList.patientId,
        patientName: sql<string>`${schema.patients.firstName} || ' ' || ${schema.patients.lastName}`,
        providerId: schema.waitingList.providerId,
        providerName: schema.users.fullName,
        departmentId: schema.waitingList.departmentId,
        preferredDate: schema.waitingList.preferredDate,
        priority: schema.waitingList.priority,
        status: schema.waitingList.status,
        notes: schema.waitingList.notes,
        createdAt: schema.waitingList.createdAt,
      })
      .from(schema.waitingList)
      .innerJoin(schema.patients, eq(schema.waitingList.patientId, schema.patients.id))
      .innerJoin(schema.providers, eq(schema.waitingList.providerId, schema.providers.id))
      .innerJoin(schema.users, eq(schema.providers.userId, schema.users.id))
      .where(whereClause)
      .orderBy(desc(schema.waitingList.priority), asc(schema.waitingList.createdAt));

    res.json({ success: true, data: rows, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

appointmentsRouter.post(
  '/waiting-list',
  authenticate,
  requireRoles('patient', 'receptionist', 'doctor', 'admin'),
  async (req, res, next) => {
    try {
      const input = waitlistCreateSchema.parse(req.body);
      const actor = req.user as AuthActor;

      await assertPatientAccess({
        actor,
        patientId: input.patientId,
        allowedRoles: ['patient', 'receptionist', 'doctor', 'admin'],
        action: 'waitlist.create',
        resourceType: 'waiting_list',
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      const { db } = await getDbContext();
      const [provider] = await db
        .select()
        .from(schema.providers)
        .where(eq(schema.providers.id, input.providerId))
        .limit(1);
      if (!provider) {
        throw new NotFoundError('Provider');
      }

      const [created] = await db
        .insert(schema.waitingList)
        .values({
          patientId: input.patientId,
          providerId: input.providerId,
          departmentId: provider.departmentId,
          preferredDate: input.preferredDate,
          priority: actor.role === 'patient' ? 'routine' : input.priority,
          notes: input.notes ?? null,
        })
        .returning();

      res.status(201).json({ success: true, data: created, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, ilike, or } from 'drizzle-orm';
import { z } from 'zod';
import { getDbContext, schema } from '../../db/index.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import {
  assertPatientAccess,
  getPatientByUserId,
  type AuthActor,
} from '../../services/authorization.service.js';
import { recordAudit } from '../../services/audit.service.js';
import { ForbiddenError } from '../../utils/errors.js';

export const patientsRouter = Router();

const createPatientSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  gender: z.enum(['female', 'male', 'non_binary', 'prefer_not_to_say']),
  bloodGroup: z.string().max(12).optional(),
  phone: z.string().trim().min(7).max(40),
  email: z.string().email().max(255),
  address: z.string().trim().min(5).max(300),
  emergencyContactName: z.string().trim().min(2).max(120),
  emergencyContactPhone: z.string().trim().min(7).max(40),
  allergies: z.string().max(300).optional(),
  insuranceProvider: z.string().max(120).optional(),
  insurancePolicyNo: z.string().max(80).optional(),
});

const updatePatientSchema = createPatientSchema.partial();

const consentUpdateSchema = z.object({
  scope: z.enum([
    'clinical_records',
    'lab_results',
    'prescriptions',
    'fhir_exchange',
    'billing_details',
  ]),
  status: z.enum(['granted', 'revoked']),
  purpose: z.string().trim().min(4).max(300),
  grantedToRole: z
    .enum(['doctor', 'nurse', 'lab_technician', 'billing_officer', 'admin'])
    .optional(),
});

patientsRouter.get('/', authenticate, async (req, res, next) => {
  try {
    const { db } = await getDbContext();
    const actor = req.user as AuthActor;
    const search = String(req.query.q ?? '').trim();
    const limit = Math.min(Number(req.query.limit ?? 25), 100);
    const offset = Math.max(Number(req.query.offset ?? 0), 0);

    if (actor.role === 'patient') {
      const own = await getPatientByUserId(actor.sub);
      res.json({
        success: true,
        data: own ? [own] : [],
        pagination: { limit, offset, total: own ? 1 : 0 },
        requestId: req.requestId,
      });
      return;
    }

    const whereClause = search
      ? or(
          ilike(schema.patients.firstName, `%${search}%`),
          ilike(schema.patients.lastName, `%${search}%`),
          ilike(schema.patients.mrn, `%${search}%`)
        )
      : undefined;

    const rows = await db
      .select()
      .from(schema.patients)
      .where(whereClause)
      .orderBy(desc(schema.patients.createdAt))
      .limit(limit)
      .offset(offset);

    // Least-privilege projection: receptionists & billing officers do NOT see clinical allergies
    const projected = rows.map((p) => {
      if (actor.role === 'receptionist' || actor.role === 'billing_officer') {
        const { allergies: _hidden, ...demographics } = p;
        return demographics;
      }
      return p;
    });

    res.json({
      success: true,
      data: projected,
      pagination: { limit, offset, count: projected.length },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

patientsRouter.post(
  '/',
  authenticate,
  requireRoles('receptionist', 'admin'),
  async (req, res, next) => {
    try {
      const input = createPatientSchema.parse(req.body);
      const { db } = await getDbContext();
      const mrn = `MRN-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;

      const [created] = await db
        .insert(schema.patients)
        .values({
          ...input,
          mrn,
          email: input.email.toLowerCase(),
          allergies: input.allergies || 'None reported',
        })
        .returning();

      await db.insert(schema.consents).values({
        patientId: created.id,
        scope: 'clinical_records',
        grantedToRole: 'doctor',
        status: 'granted',
        purpose: 'Hospital admission and outpatient clinical care consent',
        updatedByUserId: req.user!.sub,
      });

      await recordAudit({
        requestId: req.requestId,
        actorUserId: req.user!.sub,
        actorRole: req.user!.role,
        action: 'patient.create',
        resourceType: 'patient',
        resourceId: created.id,
        patientId: created.id,
        outcome: 'allow',
        ipAddress: req.ip,
      });

      res.status(201).json({ success: true, data: created, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

patientsRouter.get('/:id', authenticate, async (req, res, next) => {
  try {
    const patientId = String(req.params.id);
    const actor = req.user as AuthActor;

    // Receptionist and billing only need demographics; clinical roles require clinical_records consent
    const requiresClinicalConsent =
      actor.role === 'doctor' || actor.role === 'nurse' || actor.role === 'lab_technician';

    const patient = await assertPatientAccess({
      actor,
      patientId,
      scope: requiresClinicalConsent ? 'clinical_records' : undefined,
      allowedRoles: [
        'patient',
        'receptionist',
        'doctor',
        'nurse',
        'lab_technician',
        'billing_officer',
        'admin',
      ],
      action: 'patient.read',
      resourceType: 'patient',
      resourceId: patientId,
      requestId: req.requestId,
      ipAddress: req.ip,
    });

    if (actor.role === 'receptionist' || actor.role === 'billing_officer') {
      const { allergies: _hidden, ...demographics } = patient;
      res.json({ success: true, data: demographics, requestId: req.requestId });
      return;
    }

    res.json({ success: true, data: patient, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

patientsRouter.patch('/:id', authenticate, async (req, res, next) => {
  try {
    const patientId = String(req.params.id);
    const actor = req.user as AuthActor;
    const input = updatePatientSchema.parse(req.body);

    await assertPatientAccess({
      actor,
      patientId,
      allowedRoles: ['patient', 'receptionist', 'admin'],
      action: 'patient.update',
      resourceType: 'patient',
      resourceId: patientId,
      requestId: req.requestId,
      ipAddress: req.ip,
    });

    const { db } = await getDbContext();
    const [updated] = await db
      .update(schema.patients)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(schema.patients.id, patientId))
      .returning();

    res.json({ success: true, data: updated, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

patientsRouter.get('/:id/consents', authenticate, async (req, res, next) => {
  try {
    const patientId = String(req.params.id);
    const actor = req.user as AuthActor;

    await assertPatientAccess({
      actor,
      patientId,
      allowedRoles: ['patient', 'doctor', 'nurse', 'receptionist', 'admin'],
      action: 'consent.list',
      resourceType: 'consent',
      patientIdParam: undefined,
      requestId: req.requestId,
      ipAddress: req.ip,
    } as any);

    const { db } = await getDbContext();
    const rows = await db
      .select()
      .from(schema.consents)
      .where(eq(schema.consents.patientId, patientId))
      .orderBy(desc(schema.consents.grantedAt));

    res.json({ success: true, data: rows, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

patientsRouter.post('/:id/consents', authenticate, async (req, res, next) => {
  try {
    const patientId = String(req.params.id);
    const actor = req.user as AuthActor;
    const input = consentUpdateSchema.parse(req.body);

    if (actor.role !== 'patient' && actor.role !== 'admin') {
      throw new ForbiddenError('Only the patient or an administrator may modify consent');
    }

    await assertPatientAccess({
      actor,
      patientId,
      allowedRoles: ['patient', 'admin'],
      action: `consent.${input.status}`,
      resourceType: 'consent',
      requestId: req.requestId,
      ipAddress: req.ip,
    });

    const { db } = await getDbContext();
    const [created] = await db
      .insert(schema.consents)
      .values({
        patientId,
        scope: input.scope,
        status: input.status,
        purpose: input.purpose,
        grantedToRole: input.grantedToRole ?? null,
        revokedAt: input.status === 'revoked' ? new Date() : null,
        updatedByUserId: actor.sub,
      })
      .returning();

    res.status(201).json({ success: true, data: created, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

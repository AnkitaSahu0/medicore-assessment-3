import { and, desc, eq } from 'drizzle-orm';
import { getDbContext, schema } from '../db/index.js';
import { ForbiddenError, NotFoundError } from '../utils/errors.js';
import type { UserRole } from '../utils/crypto.js';
import { recordAudit } from './audit.service.js';

export type ConsentScope =
  | 'clinical_records'
  | 'lab_results'
  | 'prescriptions'
  | 'fhir_exchange'
  | 'billing_details';

export interface AuthActor {
  sub: string;
  email: string;
  role: UserRole;
  fullName: string;
}

export async function getPatientByIdOrThrow(patientId: string) {
  const { db } = await getDbContext();
  const [patient] = await db
    .select()
    .from(schema.patients)
    .where(eq(schema.patients.id, patientId))
    .limit(1);
  if (!patient) {
    throw new NotFoundError('Patient');
  }
  return patient;
}

export async function getPatientByUserId(userId: string) {
  const { db } = await getDbContext();
  const [patient] = await db
    .select()
    .from(schema.patients)
    .where(eq(schema.patients.userId, userId))
    .limit(1);
  return patient ?? null;
}

export async function getProviderByUserId(userId: string) {
  const { db } = await getDbContext();
  const [provider] = await db
    .select()
    .from(schema.providers)
    .where(eq(schema.providers.userId, userId))
    .limit(1);
  return provider ?? null;
}

export async function hasActiveConsent(patientId: string, scope: ConsentScope): Promise<boolean> {
  const { db } = await getDbContext();
  const [latest] = await db
    .select()
    .from(schema.consents)
    .where(and(eq(schema.consents.patientId, patientId), eq(schema.consents.scope, scope)))
    .orderBy(desc(schema.consents.grantedAt))
    .limit(1);

  if (!latest) return false;
  if (latest.status !== 'granted') return false;
  if (latest.expiresAt && latest.expiresAt.getTime() < Date.now()) return false;
  return true;
}

/**
 * Enforces record-level authorization (anti-IDOR) and patient consent rules,
 * recording every allow/deny decision to audit_logs.
 */
export async function assertPatientAccess(options: {
  actor: AuthActor;
  patientId: string;
  scope?: ConsentScope;
  allowedRoles: UserRole[];
  action: string;
  resourceType: string;
  resourceId?: string;
  requestId: string;
  ipAddress?: string;
  requireProviderRelationship?: boolean;
}) {
  const {
    actor,
    patientId,
    scope,
    allowedRoles,
    action,
    resourceType,
    resourceId,
    requestId,
    ipAddress,
    requireProviderRelationship = false,
  } = options;

  const patient = await getPatientByIdOrThrow(patientId);

  if (!allowedRoles.includes(actor.role)) {
    await recordAudit({
      requestId,
      actorUserId: actor.sub,
      actorRole: actor.role,
      action,
      resourceType,
      resourceId,
      patientId,
      outcome: 'deny',
      reason: `Role ${actor.role} is not permitted for ${action}`,
      ipAddress,
    });
    throw new ForbiddenError('Role is not authorized to access this resource');
  }

  // Patient self-access only (anti-IDOR)
  if (actor.role === 'patient') {
    if (patient.userId !== actor.sub) {
      await recordAudit({
        requestId,
        actorUserId: actor.sub,
        actorRole: actor.role,
        action,
        resourceType,
        resourceId,
        patientId,
        outcome: 'deny',
        reason: 'Cross-patient access attempt blocked (IDOR protection)',
        ipAddress,
      });
      throw new ForbiddenError('You may only access your own patient records');
    }
    await recordAudit({
      requestId,
      actorUserId: actor.sub,
      actorRole: actor.role,
      action,
      resourceType,
      resourceId,
      patientId,
      outcome: 'allow',
      ipAddress,
    });
    return patient;
  }

  // Doctor relationship check when reading sensitive clinical charts
  if (actor.role === 'doctor' && requireProviderRelationship) {
    const provider = await getProviderByUserId(actor.sub);
    if (provider) {
      const { db } = await getDbContext();
      const [appt] = await db
        .select({ id: schema.appointments.id })
        .from(schema.appointments)
        .where(
          and(
            eq(schema.appointments.patientId, patientId),
            eq(schema.appointments.providerId, provider.id)
          )
        )
        .limit(1);
      const [enc] = await db
        .select({ id: schema.encounters.id })
        .from(schema.encounters)
        .where(
          and(
            eq(schema.encounters.patientId, patientId),
            eq(schema.encounters.providerId, provider.id)
          )
        )
        .limit(1);

      if (!appt && !enc) {
        await recordAudit({
          requestId,
          actorUserId: actor.sub,
          actorRole: actor.role,
          action,
          resourceType,
          resourceId,
          patientId,
          outcome: 'deny',
          reason: 'Clinician has no care relationship (appointment or encounter) with patient',
          ipAddress,
        });
        throw new ForbiddenError('No active care relationship with this patient');
      }
    }
  }

  // Consent enforcement for clinical, lab, prescription, FHIR, or billing scopes
  if (scope) {
    const consented = await hasActiveConsent(patientId, scope);
    if (!consented) {
      await recordAudit({
        requestId,
        actorUserId: actor.sub,
        actorRole: actor.role,
        action,
        resourceType,
        resourceId,
        patientId,
        outcome: 'deny',
        reason: `Patient consent for scope '${scope}' is missing or revoked`,
        ipAddress,
      });
      throw new ForbiddenError(`Access blocked: patient has not granted '${scope}' consent`);
    }
  }

  await recordAudit({
    requestId,
    actorUserId: actor.sub,
    actorRole: actor.role,
    action,
    resourceType,
    resourceId,
    patientId,
    outcome: 'allow',
    ipAddress,
  });

  return patient;
}

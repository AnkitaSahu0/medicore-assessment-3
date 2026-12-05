import { getDbContext, schema } from '../db/index.js';

export interface AuditEntryInput {
  requestId: string;
  actorUserId?: string | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  patientId?: string | null;
  outcome: 'allow' | 'deny' | 'error';
  reason?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

const REDACTED_KEYS = new Set([
  'password',
  'passwordHash',
  'refreshToken',
  'accessToken',
  'clinicalNotes',
  'allergies',
  'insurancePolicyNo',
]);

function sanitizeMetadata(input?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!input) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input)) {
    if (REDACTED_KEYS.has(key)) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = val;
    }
  }
  return out;
}

export async function recordAudit(entry: AuditEntryInput): Promise<void> {
  const { db } = await getDbContext();
  await db.insert(schema.auditLogs).values({
    requestId: entry.requestId,
    actorUserId: entry.actorUserId ?? null,
    actorRole: entry.actorRole,
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId ?? null,
    patientId: entry.patientId ?? null,
    outcome: entry.outcome,
    reason: entry.reason ?? null,
    metadataJson: sanitizeMetadata(entry.metadata) ?? null,
    ipAddress: entry.ipAddress ?? null,
  });
}

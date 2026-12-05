import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDbContext, schema } from '../db/index.js';
import { enqueueIdempotentJob } from './queue.service.js';

export async function queueNotification(input: {
  recipientUserId?: string | null;
  recipientContact: string;
  channel: 'email' | 'sms';
  templateName: string;
  subject: string;
  body: string;
  idempotencyKey?: string;
}): Promise<string> {
  const { db } = await getDbContext();
  const key = input.idempotencyKey ?? `${input.templateName}:${input.recipientContact}:${crypto.randomUUID()}`;

  const [existing] = await db
    .select()
    .from(schema.notificationOutbox)
    .where(eq(schema.notificationOutbox.idempotencyKey, key))
    .limit(1);

  if (existing) {
    return existing.id;
  }

  const [created] = await db
    .insert(schema.notificationOutbox)
    .values({
      recipientUserId: input.recipientUserId ?? null,
      recipientContact: input.recipientContact,
      channel: input.channel,
      templateName: input.templateName,
      subject: input.subject,
      body: input.body,
      status: 'queued',
      idempotencyKey: key,
    })
    .returning();

  await enqueueIdempotentJob('notification.dispatch', key, { outboxId: created.id });
  return created.id;
}

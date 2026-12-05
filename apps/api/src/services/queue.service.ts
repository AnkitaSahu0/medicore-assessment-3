import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { eq } from 'drizzle-orm';
import { env } from '../config/env.js';
import { getDbContext, schema } from '../db/index.js';
import { logger } from '../utils/logger.js';

export interface NotificationJobPayload {
  outboxId: string;
  idempotencyKey: string;
}

type JobHandler = (payload: Record<string, unknown>) => Promise<void>;

const handlers = new Map<string, JobHandler>();
let redisConnection: Redis | null = null;
let bullQueue: Queue | null = null;
let bullWorker: Worker | null = null;

export function registerJobHandler(jobName: string, handler: JobHandler): void {
  handlers.set(jobName, handler);
}

export async function initQueues(): Promise<void> {
  if (!env.redisEnabled) {
    logger.info('Queue initialized in retry-safe in-process mode (REDIS_ENABLED=false)');
    return;
  }

  redisConnection = new Redis(env.redisUrl, { maxRetriesPerRequest: null });
  bullQueue = new Queue('medicore-jobs', { connection: redisConnection });
  bullWorker = new Worker(
    'medicore-jobs',
    async (job: Job) => {
      const handler = handlers.get(job.name);
      if (!handler) {
        throw new Error(`No handler registered for job ${job.name}`);
      }
      await handler(job.data as Record<string, unknown>);
    },
    { connection: redisConnection }
  );

  bullWorker.on('failed', async (job, err) => {
    if (!job) return;
    await recordJobFailure('medicore-jobs', String(job.id), job.name, job.data, err.message, job.attemptsMade);
  });

  logger.info('Queue initialized with BullMQ + Redis');
}

export async function closeQueues(): Promise<void> {
  await bullWorker?.close();
  await bullQueue?.close();
  await redisConnection?.quit();
}

async function recordJobFailure(
  queueName: string,
  jobId: string,
  jobName: string,
  payload: Record<string, unknown>,
  errorMessage: string,
  attempts: number
): Promise<void> {
  const { db } = await getDbContext();
  await db.insert(schema.jobFailures).values({
    queueName,
    jobId,
    jobName,
    payloadJson: payload,
    errorMessage,
    attempts,
  });
}

/**
 * Enqueues a retry-safe, idempotent job. In Redis mode uses BullMQ with exponential backoff;
 * in local mode executes asynchronously with bounded retries and dead-letter logging.
 */
export async function enqueueIdempotentJob(
  jobName: string,
  idempotencyKey: string,
  payload: Record<string, unknown>
): Promise<void> {
  if (bullQueue) {
    await bullQueue.add(jobName, payload, {
      jobId: idempotencyKey,
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: true,
    });
    return;
  }

  const handler = handlers.get(jobName);
  if (!handler) return;

  queueMicrotask(async () => {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await handler(payload);
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt === maxAttempts) {
          await recordJobFailure('medicore-inprocess', idempotencyKey, jobName, payload, msg, attempt);
          logger.error({ jobName, idempotencyKey, err: msg }, 'Background job exhausted retries');
        }
      }
    }
  });
}

export async function processNotificationOutbox(outboxId: string): Promise<void> {
  const { db } = await getDbContext();
  const [item] = await db
    .select()
    .from(schema.notificationOutbox)
    .where(eq(schema.notificationOutbox.id, outboxId))
    .limit(1);

  if (!item || item.status === 'sent') {
    return; // Idempotent skip
  }

  try {
    // Sandbox transport: logs safe delivery metadata without leaking credentials or PHI
    logger.info({
      event: 'sandbox_notification_dispatched',
      outboxId: item.id,
      channel: item.channel,
      template: item.templateName,
      sandbox: env.notificationSandboxMode,
    });

    await db
      .update(schema.notificationOutbox)
      .set({
        status: 'sent',
        attempts: item.attempts + 1,
        sentAt: new Date(),
        lastError: null,
      })
      .where(eq(schema.notificationOutbox.id, item.id));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Notification dispatch failed';
    await db
      .update(schema.notificationOutbox)
      .set({
        status: 'failed',
        attempts: item.attempts + 1,
        lastError: msg,
      })
      .where(eq(schema.notificationOutbox.id, item.id));
    throw err;
  }
}

registerJobHandler('notification.dispatch', async (payload) => {
  await processNotificationOutbox(String(payload.outboxId));
});

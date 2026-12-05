import { createApp } from './createApp.js';
import { env } from './config/env.js';
import { createDbContext, runMigrations, setDbContext } from './db/index.js';
import { seedDatabase } from './db/seed.js';
import { closeQueues, initQueues } from './services/queue.service.js';
import { logger } from './utils/logger.js';

async function bootstrap() {
  const dbCtx = await createDbContext();
  setDbContext(dbCtx);
  await runMigrations(dbCtx);
  await seedDatabase();
  await initQueues();

  const app = createApp();
  const server = app.listen(env.port, () => {
    logger.info({ port: env.port, driver: dbCtx.driver }, 'MediCore API server listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Graceful shutdown initiated');
    server.close(async () => {
      await closeQueues();
      await dbCtx.close();
      logger.info('MediCore API shut down cleanly');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Fatal error during API startup');
  process.exit(1);
});

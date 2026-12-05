import express from 'express';
import { createApp } from './createApp.js';
import { createDbContext, runMigrations, setDbContext } from './db/index.js';
import { seedDatabase } from './db/seed.js';
import { initQueues } from './services/queue.service.js';

let initPromise: Promise<void> | null = null;

async function ensureReady() {
  if (!initPromise) {
    initPromise = (async () => {
      const ctx = await createDbContext();
      setDbContext(ctx);
      await runMigrations(ctx);
      await seedDatabase();
      await initQueues();
    })();
  }
  return initPromise;
}

const entry = express();
const coreApp = createApp();

entry.use(async (_req, _res, next) => {
  try {
    await ensureReady();
    next();
  } catch (err) {
    next(err);
  }
});

entry.use(coreApp);

export default entry;

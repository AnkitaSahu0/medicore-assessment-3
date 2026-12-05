import { createDbContext, runMigrations, setDbContext } from './index.js';
import { seedDatabase } from './seed.js';

async function main() {
  const ctx = await createDbContext();
  setDbContext(ctx);
  await runMigrations(ctx);
  console.log(`Migrations applied successfully on driver=${ctx.driver}`);
  if (process.argv.includes('--seed')) {
    await seedDatabase();
    console.log('Seed data applied successfully');
  }
  await ctx.close();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});

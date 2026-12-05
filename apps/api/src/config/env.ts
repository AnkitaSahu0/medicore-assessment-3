import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  appEnv: process.env.APP_ENV ?? 'local',
  port: Number(process.env.API_PORT ?? 4000),
  databaseDriver: (process.env.DATABASE_DRIVER ?? 'pgmem') as 'postgres' | 'pgmem',
  pgliteDataDir: process.env.PGLITE_DATA_DIR ?? path.resolve(__dirname, '../../data/pglite'),
  databaseUrl: process.env.DATABASE_URL ?? 'postgresql://medicore:medicore@localhost:5432/medicore',
  redisEnabled: process.env.REDIS_ENABLED === 'true',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET ?? 'dev_medicore_access_secret_do_not_use_in_production_32chars',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET ?? 'dev_medicore_refresh_secret_do_not_use_in_production_32chars',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  analyticsServiceUrl: process.env.ANALYTICS_SERVICE_URL ?? 'http://localhost:8000',
  analyticsApiKey: process.env.ANALYTICS_API_KEY ?? 'dev_analytics_key',
  fhirBaseUrl: process.env.FHIR_BASE_URL ?? 'http://localhost:4000/api/v1/fhir',
  fhirExternalUrl: process.env.FHIR_EXTERNAL_URL ?? '',
  notificationSandboxMode: process.env.NOTIFICATION_SANDBOX_MODE !== 'false',
  seedDefaultPassword: process.env.SEED_DEFAULT_PASSWORD ?? 'MediCore#2026!Care',
};

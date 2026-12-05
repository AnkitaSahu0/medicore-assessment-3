import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import { env } from './config/env.js';
import { getDbContext } from './db/index.js';
import { requestContextMiddleware, metricsState } from './middleware/requestContext.js';
import { errorHandlerMiddleware } from './middleware/errorHandler.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { departmentsRouter } from './modules/departments/departments.routes.js';
import { patientsRouter } from './modules/patients/patients.routes.js';
import { appointmentsRouter } from './modules/appointments/appointments.routes.js';
import { encountersRouter } from './modules/encounters/encounters.routes.js';
import { prescriptionsRouter } from './modules/prescriptions/prescriptions.routes.js';
import { labsRouter } from './modules/labs/labs.routes.js';
import { billingRouter } from './modules/billing/billing.routes.js';
import { fhirRouter } from './modules/fhir/fhir.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );
  app.use(
    cors({
      origin: env.corsOrigin.split(',').map((o) => o.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(requestContextMiddleware);

  // Health & readiness endpoints
  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'medicore-api',
      uptimeSeconds: Math.round((Date.now() - metricsState.startedAt) / 1000),
    });
  });

  app.get('/ready', async (_req, res) => {
    try {
      const ctx = await getDbContext();
      await ctx.ping();
      res.json({ status: 'ready', dbDriver: ctx.driver });
    } catch {
      res.status(503).json({ status: 'not_ready' });
    }
  });

  app.get('/metrics', (_req, res) => {
    const latencies = metricsState.routeLatenciesMs;
    const avgLatencyMs =
      latencies.length > 0
        ? Math.round((latencies.reduce((a, b) => a + b, 0) / latencies.length) * 100) / 100
        : 0;
    res.json({
      uptimeSeconds: Math.round((Date.now() - metricsState.startedAt) / 1000),
      totalRequests: metricsState.totalRequests,
      totalErrors: metricsState.totalErrors,
      avgLatencyMs,
      statusCounts: metricsState.statusCounts,
    });
  });

  // OpenAPI / Swagger docs if present
  const candidateDocs = [
    path.resolve(__dirname, '../../../docs/api/openapi.yaml'),
    path.resolve(__dirname, './docs/openapi.yaml'),
    path.resolve(process.cwd(), 'docs/api/openapi.yaml'),
  ];
  const openApiPath = candidateDocs.find((p) => fs.existsSync(p));
  if (openApiPath) {
    const doc = YAML.parse(fs.readFileSync(openApiPath, 'utf-8'));
    app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(doc));
    app.get('/api/v1/openapi.json', (_req, res) => res.json(doc));
  }

  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: env.nodeEnv === 'test' ? 1000 : 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts, please try again shortly' },
    },
  });

  const apiV1 = express.Router();
  apiV1.use('/auth', authLimiter, authRouter);
  apiV1.use('/', departmentsRouter);
  apiV1.use('/patients', patientsRouter);
  apiV1.use('/appointments', appointmentsRouter);
  apiV1.use('/encounters', encountersRouter);
  apiV1.use('/prescriptions', prescriptionsRouter);
  apiV1.use('/labs', labsRouter);
  apiV1.use('/billing', billingRouter);
  apiV1.use('/fhir', fhirRouter);
  apiV1.use('/admin', adminRouter);

  app.use('/api/v1', apiV1);

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.originalUrl} not found` },
      requestId: req.requestId,
    });
  });

  app.use(errorHandlerMiddleware);
  return app;
}

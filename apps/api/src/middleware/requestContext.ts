import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger.js';

export const metricsState = {
  startedAt: Date.now(),
  totalRequests: 0,
  totalErrors: 0,
  statusCounts: {} as Record<string, number>,
  routeLatenciesMs: [] as number[],
};

export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incomingId = req.header('x-request-id');
  const requestId = incomingId && incomingId.length <= 64 ? incomingId : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);

  const started = performance.now();
  metricsState.totalRequests += 1;

  res.on('finish', () => {
    const durationMs = Math.round((performance.now() - started) * 100) / 100;
    const statusKey = String(res.statusCode);
    metricsState.statusCounts[statusKey] = (metricsState.statusCounts[statusKey] ?? 0) + 1;
    if (res.statusCode >= 500) {
      metricsState.totalErrors += 1;
    }
    if (metricsState.routeLatenciesMs.length > 500) {
      metricsState.routeLatenciesMs.shift();
    }
    metricsState.routeLatenciesMs.push(durationMs);

    logger.info({
      requestId,
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs,
      actorId: req.user?.sub,
      actorRole: req.user?.role,
    });
  });

  next();
}

import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function errorHandlerMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = req.requestId ?? 'unknown';

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
      requestId,
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.errors.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      requestId,
    });
    return;
  }

  const pgErr = err as { code?: string; message?: string };
  if (pgErr?.code === '23P01' || pgErr?.message?.includes('APPOINTMENT_CONFLICT')) {
    res.status(409).json({
      success: false,
      error: {
        code: 'APPOINTMENT_CONFLICT',
        message: 'Provider already has an overlapping appointment during this time window',
      },
      requestId,
    });
    return;
  }

  if (pgErr?.code === '23505') {
    res.status(409).json({
      success: false,
      error: {
        code: 'DUPLICATE_RESOURCE',
        message: 'A record with this unique identifier already exists',
      },
      requestId,
    });
    return;
  }

  if (pgErr?.code === '23514' || pgErr?.message?.includes('PATIENT_MISMATCH')) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INTEGRITY_VIOLATION',
        message: 'Clinical record relationship validation failed',
      },
      requestId,
    });
    return;
  }

  logger.error({
    requestId,
    err: err instanceof Error ? { name: err.name, message: err.message } : 'Unknown error',
    path: req.originalUrl,
  });

  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred while processing your request',
    },
    requestId,
  });
}

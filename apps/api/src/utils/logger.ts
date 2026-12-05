import pino from 'pino';
import { env } from '../config/env.js';

export const logger = pino({
  level: env.nodeEnv === 'test' ? 'silent' : 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      '*.password',
      '*.passwordHash',
      '*.refreshToken',
      '*.accessToken',
      '*.token',
      '*.clinicalNotes',
      '*.allergies',
      '*.insurancePolicyNo',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'medicore-api',
    env: env.appEnv,
  },
});

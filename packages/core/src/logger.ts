import pino from 'pino';
import type { DestinationStream, Logger } from 'pino';
import type { LogLevel } from '@uwqa/schemas';

export interface CreateLoggerOptions {
  level: LogLevel;
  destination?: DestinationStream;
}

export function createLogger(options: CreateLoggerOptions): Logger {
  return pino(
    {
      name: 'uwqa',
      level: options.level,
      base: undefined,
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: {
        paths: [
          'env',
          '*.env',
          '*.password',
          '*.secret',
          '*.token',
          '*.apiKey',
          '*.authorization',
          'headers.authorization',
          'headers.cookie',
        ],
        censor: '[REDACTED]',
      },
    },
    options.destination ?? pino.destination({ dest: 2, sync: true }),
  );
}

import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { sanitizeEventMetadata } from './authEventLogger.ts';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export function resolveLogLevel(
  envMap: Record<string, string | undefined> = process.env
): LogLevel {
  const raw = (envMap.SPOTZA_LOG_LEVEL || '').trim().toLowerCase();
  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error') {
    return raw;
  }
  return (envMap.NODE_ENV || '').trim().toLowerCase() === 'production' ? 'info' : 'debug';
}

export function resolveRequestId(req: Request): string {
  const incoming = req.get('x-spotza-request-id')?.trim();
  if (incoming && /^[a-zA-Z0-9._-]{8,64}$/.test(incoming)) {
    return incoming;
  }
  return randomUUID();
}

export function formatStructuredLog(
  level: LogLevel,
  message: string,
  fields: Record<string, unknown> = {}
): string {
  const sanitizedFields = sanitizeEventMetadata(fields) as Record<string, unknown>;
  return JSON.stringify({
    ts: new Date().toISOString(),
    level,
    service: 'spotza-api',
    msg: message,
    ...sanitizedFields,
  });
}

function shouldEmit(level: LogLevel): boolean {
  return LEVEL_PRIORITY[level] >= LEVEL_PRIORITY[resolveLogLevel()];
}

export const logger = {
  debug(message: string, fields?: Record<string, unknown>) {
    if (shouldEmit('debug')) console.debug(formatStructuredLog('debug', message, fields));
  },
  info(message: string, fields?: Record<string, unknown>) {
    if (shouldEmit('info')) console.info(formatStructuredLog('info', message, fields));
  },
  warn(message: string, fields?: Record<string, unknown>) {
    if (shouldEmit('warn')) console.warn(formatStructuredLog('warn', message, fields));
  },
  error(message: string, fields?: Record<string, unknown>) {
    if (shouldEmit('error')) console.error(formatStructuredLog('error', message, fields));
  },
};

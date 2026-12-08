export type UwqaErrorCode =
  | 'USAGE'
  | 'CONFIG'
  | 'NOT_FOUND'
  | 'SECURITY'
  | 'CAPABILITY'
  | 'EXECUTION'
  | 'TIMEOUT'
  | 'CANCELLED';

export interface UwqaErrorOptions {
  cause?: unknown;
  details?: Record<string, unknown>;
}

export class UwqaError extends Error {
  readonly code: UwqaErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: UwqaErrorCode, message: string, options: UwqaErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'UwqaError';
    this.code = code;
    this.details = options.details;
  }
}

export class UsageError extends UwqaError {
  constructor(message: string, options: UwqaErrorOptions = {}) {
    super('USAGE', message, options);
    this.name = 'UsageError';
  }
}

export class ConfigError extends UwqaError {
  constructor(message: string, options: UwqaErrorOptions = {}) {
    super('CONFIG', message, options);
    this.name = 'ConfigError';
  }
}

export class NotFoundError extends UwqaError {
  constructor(message: string, options: UwqaErrorOptions = {}) {
    super('NOT_FOUND', message, options);
    this.name = 'NotFoundError';
  }
}

export class SecurityError extends UwqaError {
  constructor(message: string, options: UwqaErrorOptions = {}) {
    super('SECURITY', message, options);
    this.name = 'SecurityError';
  }
}

export class CapabilityError extends UwqaError {
  constructor(message: string, options: UwqaErrorOptions = {}) {
    super('CAPABILITY', message, options);
    this.name = 'CapabilityError';
  }
}

export class ExecutionError extends UwqaError {
  constructor(message: string, options: UwqaErrorOptions = {}) {
    super('EXECUTION', message, options);
    this.name = 'ExecutionError';
  }
}

export class TimeoutError extends UwqaError {
  readonly timeoutMs: number;

  constructor(message: string, timeoutMs: number) {
    super('TIMEOUT', message);
    this.name = 'TimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export class CancelledError extends UwqaError {
  constructor(message = 'Operation cancelled') {
    super('CANCELLED', message);
    this.name = 'CancelledError';
  }
}

export function isUwqaError(error: unknown): error is UwqaError {
  return error instanceof UwqaError;
}

export function toErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

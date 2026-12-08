export const REDACTION_CENSOR = '[REDACTED]';

const SENSITIVE_EXACT = new Set([
  'authorization',
  'proxyauthorization',
  'cookie',
  'setcookie',
  'password',
  'passphrase',
  'passwd',
  'secret',
  'clientsecret',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'bearertoken',
  'apikey',
  'privatekey',
  'credential',
  'credentials',
  'session',
  'sessionid',
  'dsn',
  'connectionstring',
  'databaseurl',
  'dburl',
  'mongodburl',
  'redisurl',
  'amqpurl',
]);

const SENSITIVE_SUFFIXES = ['password', 'passphrase', 'secret', 'token', 'apikey', 'credential', 'credentials', 'privatekey'];

export function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normalized.length === 0) return false;
  if (SENSITIVE_EXACT.has(normalized)) return true;
  return SENSITIVE_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

export interface RedactOptions {
  maxDepth?: number;
}

export function redactRecord<T>(input: T, options: RedactOptions = {}): T {
  const maxDepth = options.maxDepth ?? 6;
  return redactValue(input, 0, maxDepth) as T;
}

function redactValue(value: unknown, depth: number, maxDepth: number): unknown {
  if (depth > maxDepth) return REDACTION_CENSOR;
  if (Array.isArray(value)) {
    return value.map((entry) => redactValue(entry, depth + 1, maxDepth));
  }
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      result[key] = isSensitiveKey(key) ? REDACTION_CENSOR : redactValue(entry, depth + 1, maxDepth);
    }
    return result;
  }
  return value;
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    result[key] = isSensitiveKey(key) ? REDACTION_CENSOR : value;
  }
  return result;
}

const URL_SECRET_PARAMS = ['token', 'access_token', 'refresh_token', 'key', 'api_key', 'apikey', 'secret', 'password', 'signature', 'sig'];

export function redactUrlCredentials(input: string): string {
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return input;
  }

  let changed = false;
  if (parsed.username !== '' || parsed.password !== '') {
    parsed.username = '';
    parsed.password = '';
    changed = true;
  }

  for (const name of URL_SECRET_PARAMS) {
    if (parsed.searchParams.has(name)) {
      parsed.searchParams.set(name, REDACTION_CENSOR);
      changed = true;
    }
  }

  return changed ? parsed.toString() : input;
}

const ENV_ASSIGNMENT = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*)(.*)$/;

export function redactEnvAssignments(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const match = ENV_ASSIGNMENT.exec(line);
      if (match === null) return line;
      const [, indent = '', key = '', equals = ''] = match;
      if (!isSensitiveKey(key)) return line;
      return `${indent}${key}${equals}${REDACTION_CENSOR}`;
    })
    .join('\n');
}

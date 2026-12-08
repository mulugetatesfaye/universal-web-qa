import { describe, expect, it } from 'vitest';
import {
  CancelledError,
  TimeoutError,
  createFindingId,
  createRunId,
  isPathInside,
  isSensitiveKey,
  redactEnvAssignments,
  redactHeaders,
  redactRecord,
  redactUrlCredentials,
  resolveWithin,
  runWithTimeout,
  sleep,
  throwIfAborted,
  truncateText,
} from '@uwqa/shared';
import { SecurityError } from '@uwqa/shared';

describe('redaction', () => {
  it('redacts sensitive keys recursively but keeps benign ones', () => {
    const input = {
      password: 'plain',
      nested: { apiKey: 'abc', name: 'ok' },
      githubToken: 'ghp_secret',
      author: 'Ada',
    };
    expect(redactRecord(input)).toEqual({
      password: '[REDACTED]',
      nested: { apiKey: '[REDACTED]', name: 'ok' },
      githubToken: '[REDACTED]',
      author: 'Ada',
    });
  });

  it('detects sensitive key names without false positives on "author"', () => {
    expect(isSensitiveKey('author')).toBe(false);
    expect(isSensitiveKey('authorization')).toBe(true);
    expect(isSensitiveKey('DATABASE_URL')).toBe(true);
    expect(isSensitiveKey('accessToken')).toBe(true);
    expect(isSensitiveKey('maxTokens')).toBe(false);
    expect(isSensitiveKey('color')).toBe(false);
  });

  it('redacts credentials and secret query parameters in URLs', () => {
    const result = redactUrlCredentials('https://user:pass@example.test/path?token=abc&ok=1');
    expect(result).not.toContain('pass');
    expect(result).not.toContain('abc');
    expect(result).toContain('ok=1');
    expect(result).toContain('example.test');
  });

  it('redacts sensitive headers', () => {
    expect(
      redactHeaders({ authorization: 'Bearer x', cookie: 'a=b', accept: 'text/html' }),
    ).toEqual({ authorization: '[REDACTED]', cookie: '[REDACTED]', accept: 'text/html' });
  });

  it('redacts sensitive env assignments in text', () => {
    const text = 'DB_PASSWORD=hunter2\nNAME=ok\nAPI_TOKEN=abc';
    const result = redactEnvAssignments(text);
    expect(result).not.toContain('hunter2');
    expect(result).not.toContain('abc');
    expect(result).toContain('NAME=ok');
  });
});

describe('path safety', () => {
  const root = resolveWithin(process.cwd(), '.');

  it('allows paths inside the root', () => {
    const nested = resolveWithin(root, 'src/index.ts');
    expect(isPathInside(root, nested)).toBe(true);
  });

  it('rejects traversal outside the root', () => {
    expect(() => resolveWithin(root, '../outside.txt')).toThrow(SecurityError);
    expect(() => resolveWithin(root, 'a/../../outside.txt')).toThrow(SecurityError);
  });

  it('treats the root itself as inside', () => {
    expect(isPathInside(root, root)).toBe(true);
  });
});

describe('async helpers', () => {
  it('resolves values', async () => {
    await expect(runWithTimeout(async () => 42)).resolves.toBe(42);
  });

  it('rejects with TimeoutError when a stage exceeds its budget', async () => {
    await expect(runWithTimeout(() => sleep(100), { timeoutMs: 10, label: 'slow' })).rejects.toBeInstanceOf(
      TimeoutError,
    );
  });

  it('rejects with CancelledError when the parent signal aborts', async () => {
    const controller = new AbortController();
    const pending = runWithTimeout((signal) => sleep(100, signal), { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(CancelledError);
  });

  it('throws immediately when the signal is already aborted', () => {
    const controller = new AbortController();
    controller.abort();
    expect(() => throwIfAborted(controller.signal)).toThrow(CancelledError);
  });
});

describe('ids and text', () => {
  it('creates readable unique run ids', () => {
    const first = createRunId(1_700_000_000_000);
    const second = createRunId(1_700_000_000_000);
    expect(first).toMatch(/^run_[a-z0-9]+_[a-f0-9]{8}$/);
    expect(first).not.toBe(second);
    expect(createFindingId()).toMatch(/^fnd_[a-f0-9]{12}$/);
  });

  it('truncates long text with a suffix', () => {
    expect(truncateText('abcdefghij', 5)).toContain('…[truncated]');
    expect(truncateText('abc', 10)).toBe('abc');
  });
});

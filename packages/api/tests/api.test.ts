import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ApiSpecError,
  mapApiFailuresToFindings,
  parseApiSpec,
  runApiContractChecks,
  selectApiOperations,
  type ApiFailure,
} from '@uwqa/api';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-api-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function openApiSpec(paths: Record<string, unknown>, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Example', version: '1.0.0' },
    paths,
    ...extra,
  });
}

const JSON_OK = { '200': { content: { 'application/json': {} } } };

describe('API spec parsing', () => {
  it('accepts OpenAPI 3 and Swagger 2 JSON documents only', () => {
    expect(parseApiSpec(openApiSpec({})).version).toBe('openapi-3');
    expect(parseApiSpec(JSON.stringify({ swagger: '2.0', paths: {}, produces: ['application/json'] }))).toMatchObject({
      version: 'swagger-2',
      produces: ['application/json'],
    });

    expect(() => parseApiSpec('{oops')).toThrow(ApiSpecError);
    expect(() => parseApiSpec(JSON.stringify({ openapi: '2.0', paths: {} }))).toThrow(
      /Only OpenAPI 3.x and Swagger 2.0/,
    );
    expect(() => parseApiSpec(JSON.stringify({ openapi: '3.0.0' }))).toThrow(/paths object/);
  });
});

describe('API operation selection', () => {
  it('plans only safe GET/HEAD operations and records why others are skipped', () => {
    const spec = parseApiSpec(
      openApiSpec({
        '/health': {
          get: { responses: JSON_OK },
          head: { responses: { '204': {} } },
        },
        '/users/{id}': { get: { responses: JSON_OK } },
        '/search': {
          get: {
            parameters: [{ in: 'query', name: 'q', required: true }],
            responses: JSON_OK,
          },
        },
        '/admin': { get: { security: [{ apiKey: [] }], responses: JSON_OK } },
        '/ref': {
          get: {
            parameters: [{ $ref: '#/components/parameters/Limit' }],
            responses: JSON_OK,
          },
        },
        '/none': { get: { responses: {} } },
        '/upload': { post: { responses: JSON_OK } },
        '/empty': { get: { responses: { '200': {} } } },
      }),
    );

    const selection = selectApiOperations(spec, { baseUrl: 'http://site.test/', maxOperations: 10 });

    expect(selection.operationsInSpec).toBe(9);
    expect(selection.getHeadOperations).toBe(8);
    expect(selection.otherMethods).toBe(1);
    expect(selection.plans.map((plan) => `${plan.method} ${plan.path}`)).toEqual([
      'GET /empty',
      'GET /health',
      'HEAD /health',
    ]);
    expect(selection.plans[0]).toMatchObject({ url: 'http://site.test/empty', expectedStatuses: ['200'] });
    expect(selection.plans[2]?.expectedStatuses).toEqual(['204']);
    expect(selection.skipped).toEqual([
      { reason: 'authentication', count: 1 },
      { reason: 'no-responses', count: 1 },
      { reason: 'path-parameters', count: 1 },
      { reason: 'required-parameters', count: 1 },
      { reason: 'unresolved-reference', count: 1 },
    ]);
  });

  it('enforces maxOperations and rejects cross-origin path targets', () => {
    const spec = parseApiSpec(
      openApiSpec({
        '/a': { get: { responses: JSON_OK } },
        '/b': { get: { responses: JSON_OK } },
        '//elsewhere.test/c': { get: { responses: JSON_OK } },
      }),
    );

    const limited = selectApiOperations(spec, { baseUrl: 'http://site.test/', maxOperations: 1 });
    expect(limited.plans).toHaveLength(1);
    expect(limited.skipped).toContainEqual({ reason: 'operation-limit', count: 1 });
    expect(limited.skipped).toContainEqual({ reason: 'external-target', count: 1 });
  });

  it('uses operation and root produces values for Swagger 2 response contracts', () => {
    const spec = parseApiSpec(
      JSON.stringify({
        swagger: '2.0',
        produces: ['application/json'],
        paths: {
          '/status': {
            get: {
              produces: ['text/plain'],
              responses: { '200': { description: 'ok' } },
            },
          },
        },
      }),
    );

    const selection = selectApiOperations(spec, { baseUrl: 'http://site.test/', maxOperations: 5 });
    expect(selection.plans[0]?.responses).toEqual([{ status: '200', mediaTypes: ['text/plain'] }]);
  });
});

describe('API contract checks', () => {
  it('sends non-destructive requests and reports status and content-type failures', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'openapi.json'),
      openApiSpec({
        '/ok': { get: { responses: JSON_OK } },
        '/head': { head: { responses: { '204': {} } } },
        '/status': { get: { responses: JSON_OK } },
        '/type': { get: { responses: JSON_OK } },
        '/boom': { get: { responses: JSON_OK } },
      }),
      'utf8',
    );

    const seen: { method?: string; redirect?: RequestInit['redirect'] }[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = input instanceof URL ? input.href : typeof input === 'string' ? input : input.url;
      const pathname = new URL(url).pathname;
      seen.push({ method: init?.method, redirect: init?.redirect });

      if (pathname === '/ok') {
        return new Response(null, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });
      }
      if (pathname === '/head') return new Response(null, { status: 204 });
      if (pathname === '/status') {
        return new Response(null, { status: 500, headers: { 'content-type': 'application/json' } });
      }
      if (pathname === '/type') {
        return new Response(null, { status: 200, headers: { 'content-type': 'text/html' } });
      }
      throw new Error(`connect ECONNREFUSED ${url}`);
    }) as typeof fetch;

    const result = await runApiContractChecks({
      projectRoot: dir,
      specPath: 'openapi.json',
      baseUrl: 'http://site.test/',
      maxOperations: 10,
      timeoutMs: 5_000,
      fetchImpl,
    });

    expect(result.report).toMatchObject({
      status: 'partial',
      specPath: 'openapi.json',
      specVersion: 'openapi-3',
      baseUrl: 'http://site.test/',
      operationsInSpec: 5,
      getHeadOperations: 5,
      checked: 5,
      passed: 2,
      failed: 3,
      skipped: 0,
    });
    expect(result.report.operations.map((operation) => [operation.path, operation.outcome])).toEqual([
      ['/boom', 'failed'],
      ['/head', 'passed'],
      ['/ok', 'passed'],
      ['/status', 'failed'],
      ['/type', 'failed'],
    ]);
    expect(result.failures.map((failure) => failure.kind).sort()).toEqual(['content-type', 'request', 'status']);
    expect(seen).toHaveLength(5);
    expect(seen.every((entry) => entry.redirect === 'manual')).toBe(true);
    expect(seen.map((entry) => entry.method).sort()).toEqual(['GET', 'GET', 'GET', 'GET', 'HEAD']);

    const findings = mapApiFailuresToFindings(result.failures, {
      evidenceIds: ['evd_1'],
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });
    const byKind = new Map(result.failures.map((failure, index) => [failure.kind, findings[index]!]));
    expect(byKind.get('status')?.severity).toBe('high');
    expect(byKind.get('content-type')?.severity).toBe('low');
    expect(byKind.get('request')?.severity).toBe('medium');
    expect(findings.every((finding) => finding.category === 'api' && finding.tool?.id === 'uwqa-api')).toBe(true);
    expect(findings.every((finding) => finding.evidenceIds.includes('evd_1'))).toBe(true);
    expect(findings.some((finding) => finding.reproSteps.join(' ').includes('Do not use destructive requests'))).toBe(
      true,
    );
  });

  it('returns an unavailable report for unsafe paths, missing files, and unparseable specs', async () => {
    const dir = await tempDir();

    const escape = await runApiContractChecks({
      projectRoot: dir,
      specPath: '../outside.json',
      baseUrl: 'http://site.test/',
      maxOperations: 5,
      timeoutMs: 5_000,
      fetchImpl: (async () => new Response(null, { status: 200 })) as typeof fetch,
    });
    expect(escape.report).toMatchObject({ status: 'unavailable', checked: 0 });
    expect(escape.report.unavailableReason).toContain('inside the project root');

    const missing = await runApiContractChecks({
      projectRoot: dir,
      specPath: 'missing.json',
      baseUrl: 'http://site.test/',
      maxOperations: 5,
      timeoutMs: 5_000,
      fetchImpl: (async () => new Response(null, { status: 200 })) as typeof fetch,
    });
    expect(missing.report.status).toBe('unavailable');
    expect(missing.report.unavailableReason).toContain('not found');

    await writeFile(path.join(dir, 'bad.json'), '{oops', 'utf8');
    const invalid = await runApiContractChecks({
      projectRoot: dir,
      specPath: 'bad.json',
      baseUrl: 'http://site.test/',
      maxOperations: 5,
      timeoutMs: 5_000,
      fetchImpl: (async () => new Response(null, { status: 200 })) as typeof fetch,
    });
    expect(invalid.report.unavailableReason).toContain('not valid JSON');
  });

  it('reports zero coverage instead of claiming passes when no operation is checkable', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'openapi.json'),
      openApiSpec({
        '/submit': { post: { responses: JSON_OK } },
        '/admin': { get: { security: [{ bearer: [] }], responses: JSON_OK } },
      }),
      'utf8',
    );

    const result = await runApiContractChecks({
      projectRoot: dir,
      specPath: 'openapi.json',
      baseUrl: 'http://site.test/',
      maxOperations: 5,
      timeoutMs: 5_000,
      fetchImpl: (async () => new Response(null, { status: 200 })) as typeof fetch,
    });

    expect(result.report).toMatchObject({ status: 'partial', checked: 0, passed: 0, failed: 0, skipped: 1 });
    expect(result.warnings.some((warning) => warning.includes('coverage is zero'))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes('other than GET or HEAD'))).toBe(true);
  });
});

describe('API failure findings', () => {
  it('maps documented severity and keeps repro steps non-destructive', () => {
    const base: Pick<ApiFailure, 'method' | 'path' | 'url' | 'expectedStatuses' | 'expectedMediaTypes'> = {
      method: 'GET',
      path: '/resource',
      url: 'http://site.test/resource',
      expectedStatuses: ['200'],
      expectedMediaTypes: ['application/json'],
    };
    const failures: ApiFailure[] = [
      { ...base, kind: 'status', httpStatus: 503 },
      { ...base, kind: 'status', httpStatus: 404 },
      { ...base, kind: 'status', httpStatus: 302 },
      { ...base, kind: 'content-type', httpStatus: 200, contentType: 'text/html' },
      { ...base, kind: 'request', error: 'connection refused' },
    ];

    const findings = mapApiFailuresToFindings(failures, {
      evidenceIds: [],
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });

    expect(findings.map((finding) => finding.severity)).toEqual([
      'high',
      'medium',
      'low',
      'low',
      'medium',
    ]);
    expect(new Set(findings.map((finding) => finding.id)).size).toBe(5);
    expect(findings[0]?.createdAt).toBe('2026-01-01T00:00:00.000Z');
  });
});

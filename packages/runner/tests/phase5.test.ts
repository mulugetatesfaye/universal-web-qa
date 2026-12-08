import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runReportSchema } from '@uwqa/schemas';
import { runAccessibilityAudit } from '@uwqa/runner';
import { FakeBrowserProvider } from '../../../tests/helpers/fake-browser.js';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-runner-phase5-'));
  tempDirs.push(dir);
  return dir;
}

const VIEWPORT = { label: 'desktop', width: 1280, height: 800 };
const FIXED_NOW = () => new Date('2026-01-01T00:00:00.000Z');

function crawlOptions() {
  return {
    maxPages: 5,
    maxDepth: 0,
    pageTimeoutMs: 5_000,
    excludePatterns: [],
    allowExternalDomains: [],
  };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('Phase 5 runner integration', () => {
  it('runs passive security checks without accessibility and records detection-only integrations', async () => {
    const dir = await tempDir();
    const provider = new FakeBrowserProvider({
      pages: {
        'https://site.test/': {
          title: 'Home',
          links: [],
          headers: { 'content-type': 'text/html' },
          security: {
            metaCsp: false,
            mixedContent: [{ tag: 'script', kind: 'active', url: 'http://cdn.test/app.js' }],
            forms: [{ action: 'http://site.test/login', method: 'post', hasPassword: true }],
          },
        },
      },
    });

    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: 'https://site.test/',
      viewport: VIEWPORT,
      crawl: crawlOptions(),
      provider,
      accessibility: false,
      security: {
        passiveOnly: false,
        maxPages: 5,
        integrations: [
          { id: 'semgrep', name: 'Semgrep', status: 'available', version: '1.2.3' },
          { id: 'zap', name: 'ZAP', status: 'missing' },
        ],
      },
      now: FIXED_NOW,
    });

    expect(runReportSchema.safeParse(result.report).success).toBe(true);
    expect(result.report.summary.audited).toBe(0);
    expect(result.report.security).toMatchObject({
      status: 'completed',
      scanMode: 'passive',
      activeScanning: 'not-run',
      checked: 1,
      pagesWithIssues: 1,
      truncated: false,
    });
    expect(result.report.security?.pages[0]).toMatchObject({
      url: 'https://site.test/',
      headers: {
        contentSecurityPolicy: 'missing',
        strictTransportSecurity: 'missing',
      },
      mixedContent: [{ tag: 'script', kind: 'active', url: 'http://cdn.test/app.js' }],
      insecureForms: [{ action: 'http://site.test/login', method: 'POST', hasPassword: true }],
    });
    expect(result.report.security?.integrations).toEqual([
      {
        id: 'semgrep',
        name: 'Semgrep',
        mode: 'detection-only',
        status: 'available',
        available: true,
        version: '1.2.3',
      },
      { id: 'zap', name: 'ZAP', mode: 'detection-only', status: 'missing', available: false },
    ]);
    expect(result.report.findings.some((finding) => finding.category === 'security')).toBe(true);
    expect(result.report.findings.some((finding) => finding.severity === 'high')).toBe(true);
    expect(
      result.report.warnings.some((warning) => warning.includes('Active security scanning is not implemented')),
    ).toBe(true);
    expect(result.report.evidence.some((entry) => entry.kind === 'json')).toBe(true);
  });

  it('runs bounded API contract checks and records failures as findings and evidence', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'openapi.json'),
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Example', version: '1.0.0' },
        paths: {
          '/health': { get: { responses: { '200': { content: { 'application/json': {} } } } } },
          '/missing': { get: { responses: { '200': { content: { 'application/json': {} } } } } },
        },
      }),
      'utf8',
    );
    const provider = new FakeBrowserProvider({
      pages: { 'http://site.test/': { title: 'Home', links: [] } },
    });
    const fetchImpl = (async (input: string | URL | Request): Promise<Response> => {
      const url = input instanceof URL ? input.href : typeof input === 'string' ? input : input.url;
      const pathname = new URL(url).pathname;
      return new Response(null, {
        status: pathname === '/health' ? 200 : 500,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: 'http://site.test/',
      viewport: VIEWPORT,
      crawl: crawlOptions(),
      provider,
      accessibility: false,
      api: {
        specPath: 'openapi.json',
        maxOperations: 10,
        timeoutMs: 5_000,
        fetchImpl,
      },
      now: FIXED_NOW,
    });

    expect(runReportSchema.safeParse(result.report).success).toBe(true);
    expect(result.report.api).toMatchObject({
      status: 'partial',
      specPath: 'openapi.json',
      specVersion: 'openapi-3',
      baseUrl: 'http://site.test/',
      operationsInSpec: 2,
      getHeadOperations: 2,
      checked: 2,
      passed: 1,
      failed: 1,
      skipped: 0,
    });
    expect(result.report.api?.operations.map((operation) => [operation.path, operation.outcome])).toEqual([
      ['/health', 'passed'],
      ['/missing', 'failed'],
    ]);
    expect(result.report.findings).toHaveLength(1);
    expect(result.report.findings[0]).toMatchObject({
      category: 'api',
      severity: 'high',
      tool: { id: 'uwqa-api' },
      status: 'open',
    });
    expect(result.report.evidence.filter((entry) => entry.kind === 'audit-json')).toHaveLength(1);
  });
});

import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runReportSchema } from '@uwqa/schemas';
import { runAccessibilityAudit } from '@uwqa/runner';
import { FAKE_AXE_BUNDLE, FakeBrowserProvider, axeViolationResult } from '../../../tests/helpers/fake-browser.js';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-runner-'));
  tempDirs.push(dir);
  return dir;
}

const VIEWPORT = { label: 'desktop', width: 1280, height: 800 };
const FIXED_NOW = () => new Date('2026-01-01T00:00:00.000Z');

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function crawlOptions(overrides: Partial<{ excludePatterns: string[]; maxPages: number; maxDepth: number }> = {}) {
  return {
    maxPages: 5,
    maxDepth: 1,
    pageTimeoutMs: 5_000,
    excludePatterns: overrides.excludePatterns ?? [],
    allowExternalDomains: [],
    ...(overrides.maxPages === undefined ? {} : { maxPages: overrides.maxPages }),
    ...(overrides.maxDepth === undefined ? {} : { maxDepth: overrides.maxDepth }),
  };
}

describe('runAccessibilityAudit', () => {
  it('crawls, audits, writes evidence, and validates the report', async () => {
    const dir = await tempDir();
    const provider = new FakeBrowserProvider({
      pages: {
        'http://site.test/': {
          title: 'Home',
          links: ['/about', '/skip', 'http://elsewhere.test/x'],
          axeResults: axeViolationResult('http://site.test/'),
        },
        'http://site.test/about': { title: 'About', links: [], axeResults: { violations: [], incomplete: [] } },
      },
    });

    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: 'http://site.test/',
      viewport: VIEWPORT,
      crawl: crawlOptions({ excludePatterns: ['*/skip'] }),
      provider,
      axe: FAKE_AXE_BUNDLE,
      now: FIXED_NOW,
    });

    expect(result.report.status).toBe('completed');
    expect(result.report.summary).toMatchObject({
      pages: 2,
      pagesFailed: 0,
      audited: 2,
      findings: 1,
      bySeverity: { critical: 1, high: 0, medium: 0, low: 0, informational: 0 },
    });
    expect(result.report.pages.map((page) => page.url)).toEqual(['http://site.test/', 'http://site.test/about']);
    expect(result.report.pages[0]?.accessibility).toMatchObject({ audited: true, violations: 1 });
    expect(result.report.findings[0]?.tool).toEqual({ id: 'axe-core', version: '4.14.1' });
    expect(result.report.findings[0]?.priority).toBe('P0');
    expect(result.report.summary.byPriority).toEqual({ P0: 1, P1: 0, P2: 0, P3: 0, P4: 0 });
    expect(result.report.evidence).toHaveLength(3);
    expect(result.report.evidence.map((item) => item.kind).sort()).toEqual(['audit-json', 'audit-json', 'screenshot']);

    expect(existsSync(result.reportPath)).toBe(true);
    const stored = JSON.parse(await readFile(result.reportPath, 'utf8')) as unknown;
    expect(runReportSchema.safeParse(stored).success).toBe(true);
    expect(existsSync(path.join(path.dirname(result.reportPath), 'evidence', 'index.json'))).toBe(true);

    for (const evidence of result.report.evidence) {
      expect(evidence.path).not.toContain('\\');
      expect(existsSync(path.resolve(dir, evidence.path))).toBe(true);
      expect(evidence.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(evidence.sizeBytes).toBeGreaterThan(0);
    }

    expect(provider.closed).toBe(true);
    expect(provider.opened.every((page) => page.closed)).toBe(true);
  });

  it('redacts secret query values from report URLs and evidence descriptions', async () => {
    const dir = await tempDir();
    const secretUrl = 'http://site.test/?token=supersecret';
    const provider = new FakeBrowserProvider({
      pages: {
        [secretUrl]: { title: 'Secret', links: [], axeResults: axeViolationResult(secretUrl) },
      },
    });

    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: secretUrl,
      viewport: VIEWPORT,
      crawl: crawlOptions({ maxDepth: 0 }),
      provider,
      axe: FAKE_AXE_BUNDLE,
      now: FIXED_NOW,
    });

    const serialized = JSON.stringify(result.report);
    expect(serialized).not.toContain('supersecret');
    expect(result.report.baseUrl).not.toContain('supersecret');
    expect(result.report.pages[0]?.url).not.toContain('supersecret');
    expect(result.report.findings[0]?.url).not.toContain('supersecret');

    for (const evidence of result.report.evidence) {
      const contents = await readFile(path.resolve(dir, evidence.path), 'utf8');
      expect(contents).not.toContain('supersecret');
    }
  });

  it('records accessibility failures as page errors and warnings without losing other pages', async () => {
    const dir = await tempDir();
    const provider = new FakeBrowserProvider({
      pages: {
        'http://site.test/': { links: ['/page'], axeError: 'script injection blocked' },
        'http://site.test/page': { links: [], axeResults: { violations: [], incomplete: [] } },
      },
    });

    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: 'http://site.test/',
      viewport: VIEWPORT,
      crawl: crawlOptions(),
      provider,
      axe: FAKE_AXE_BUNDLE,
      now: FIXED_NOW,
    });

    expect(result.report.status).toBe('completed');
    expect(result.report.summary.audited).toBe(1);
    expect(result.report.summary.findings).toBe(0);
    expect(result.report.pages[0]?.accessibility).toMatchObject({ audited: false });
    expect(result.report.pages[0]?.accessibility.error).toContain('script injection blocked');
    expect(result.report.warnings.some((warning) => warning.includes('Accessibility check failed'))).toBe(true);
  });

  it('marks the run failed when no page can be loaded', async () => {
    const dir = await tempDir();
    const provider = new FakeBrowserProvider({
      pages: { 'http://site.test/': { navigationError: 'ERR_CONNECTION_REFUSED' } },
    });

    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: 'http://site.test/',
      viewport: VIEWPORT,
      crawl: crawlOptions({ maxDepth: 0 }),
      provider,
      axe: FAKE_AXE_BUNDLE,
      now: FIXED_NOW,
    });

    expect(result.report.status).toBe('failed');
    expect(result.report.summary).toMatchObject({ pages: 1, pagesFailed: 1, audited: 0 });
    expect(result.report.pages[0]?.error).toContain('ERR_CONNECTION_REFUSED');
    expect(existsSync(result.reportPath)).toBe(true);
  });

  it('confines the output directory and rejects credentialed base URLs', async () => {
    const dir = await tempDir();
    const provider = new FakeBrowserProvider();

    await expect(
      runAccessibilityAudit({
        projectRoot: dir,
        outputDir: '../escape',
        baseUrl: 'http://site.test/',
        viewport: VIEWPORT,
        crawl: crawlOptions(),
        provider,
        axe: FAKE_AXE_BUNDLE,
      }),
    ).rejects.toMatchObject({ code: 'SECURITY' });
    expect(provider.launchOptions).toBeUndefined();

    await expect(
      runAccessibilityAudit({
        projectRoot: dir,
        outputDir: 'reports',
        baseUrl: 'http://user:pass@site.test/',
        viewport: VIEWPORT,
        crawl: crawlOptions(),
        provider,
        axe: FAKE_AXE_BUNDLE,
      }),
    ).rejects.toMatchObject({ code: 'USAGE' });
  });
});

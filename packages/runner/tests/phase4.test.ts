import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runReportSchema } from '@uwqa/schemas';
import { runAccessibilityAudit } from '@uwqa/runner';
import type { LighthouseResult } from '@uwqa/performance';
import { CapabilityError } from '@uwqa/shared';
import { writeVisualBaselines } from '@uwqa/visual';
import { FakeBrowserProvider } from '../../../tests/helpers/fake-browser.js';
import { solidPng } from '../../../tests/helpers/png.js';

const tempDirs: string[] = [];
const VIEWPORT = { label: 'desktop-1280', width: 1280, height: 800 };
const MOBILE = { label: 'mobile-360', width: 360, height: 800 };
const FIXED_NOW = () => new Date('2026-01-01T00:00:00.000Z');
const SITE = 'http://site.test/';

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-phase4-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function crawlOptions() {
  return {
    maxPages: 2,
    maxDepth: 0,
    pageTimeoutMs: 5_000,
    excludePatterns: [],
    allowExternalDomains: [],
  };
}

describe('Phase 4 audit modules', () => {
  it('runs responsive checks across viewports and records overflow/meta findings', async () => {
    const dir = await tempDir();
    const provider = new FakeBrowserProvider({
      pages: {
        [SITE]: {
          links: [],
          responsive: { viewportWidth: 360, scrollWidth: 360, viewportMeta: null, offenders: [] },
        },
      },
    });

    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: SITE,
      viewport: VIEWPORT,
      crawl: crawlOptions(),
      provider,
      accessibility: false,
      responsive: { viewports: [MOBILE, VIEWPORT], failOnOverflow: true },
      now: FIXED_NOW,
    });

    expect(result.report.responsive).toBeDefined();
    expect(result.report.responsive?.status).toBe('completed');
    expect(result.report.responsive?.viewports).toEqual([MOBILE, VIEWPORT]);
    expect(result.report.responsive?.pages).toHaveLength(2);
    expect(result.report.responsive?.overflowPages).toBe(0);
    expect(result.report.responsive?.pages[0]?.hasViewportMeta).toBe(false);
    expect(result.report.findings).toHaveLength(1);
    expect(result.report.findings[0]).toMatchObject({ category: 'responsive', severity: 'medium' });
    expect(result.report.findings[0]?.title).toContain('mobile-360');
    expect(result.report.evidence.filter((item) => item.kind === 'json')).toHaveLength(1);
    expect(runReportSchema.safeParse(result.report).success).toBe(true);
  });

  it('evaluates performance budgets through an injected Lighthouse runner', async () => {
    const dir = await tempDir();
    const provider = new FakeBrowserProvider({ pages: { [SITE]: { links: [] } } });
    const calls: string[] = [];
    const runner = async (url: string): Promise<LighthouseResult> => {
      calls.push(url);
      return {
        lighthouseVersion: '12.0.0',
        scores: { performance: 55 },
        metrics: { lcpMs: 4_000 },
        raw: {},
      };
    };

    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: SITE,
      viewport: VIEWPORT,
      crawl: crawlOptions(),
      provider,
      accessibility: false,
      performance: {
        maxPages: 1,
        formFactor: 'mobile',
        budgets: { performanceScore: 90, lcpMs: 2_500 },
        runner,
      },
      now: FIXED_NOW,
    });

    expect(calls).toEqual([SITE]);
    expect(result.report.performance).toMatchObject({
      status: 'completed',
      runner: { id: 'lighthouse', version: '12.0.0' },
      formFactor: 'mobile',
    });
    expect(result.report.performance?.pages).toHaveLength(1);
    expect(result.report.performance?.pages[0]?.budgets.map((budget) => budget.passed)).toEqual([false, false]);
    expect(result.report.findings.map((finding) => finding.category)).toEqual(['performance', 'performance']);
    expect(result.report.findings.every((finding) => finding.evidenceIds.length === 1)).toBe(true);
  });

  it('reports performance as unavailable when Lighthouse is missing', async () => {
    const dir = await tempDir();
    const provider = new FakeBrowserProvider({ pages: { [SITE]: { links: [] } } });

    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: SITE,
      viewport: VIEWPORT,
      crawl: crawlOptions(),
      provider,
      accessibility: false,
      performance: {
        maxPages: 1,
        formFactor: 'mobile',
        budgets: { performanceScore: 90 },
        runner: async () => {
          throw new CapabilityError('Lighthouse is not installed.');
        },
      },
      now: FIXED_NOW,
    });

    expect(result.report.performance?.status).toBe('unavailable');
    expect(result.report.performance?.pages).toEqual([]);
    expect(result.report.performance?.unavailableReason).toContain('Lighthouse is not installed');
    expect(result.report.warnings.some((warning) => warning.includes('Performance checks unavailable'))).toBe(true);
    expect(result.report.findings).toEqual([]);
  });

  it('records visual captures as new baselines without writing them during the run', async () => {
    const dir = await tempDir();
    const screenshot = solidPng(2, 2, [10, 20, 30, 255]);
    const provider = new FakeBrowserProvider({ pages: { [SITE]: { links: [], screenshotBytes: screenshot } } });

    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: SITE,
      viewport: VIEWPORT,
      crawl: crawlOptions(),
      provider,
      accessibility: false,
      visual: { baselineDir: '.uwqa/visual-baselines', viewports: [VIEWPORT], threshold: 0 },
      now: FIXED_NOW,
    });

    expect(result.report.visual).toMatchObject({ status: 'completed', checked: 1, missing: 1, matched: 0 });
    expect(result.report.visual?.captures[0]).toMatchObject({ status: 'new', browser: 'chromium' });
    expect(result.report.warnings.some((warning) => warning.includes('uwqa visual approve'))).toBe(true);
    expect(result.report.findings).toEqual([]);
  });

  it('compares against an approved baseline and reports mismatches as findings', async () => {
    const dir = await tempDir();
    const baseline = solidPng(2, 2, [0, 0, 0, 255]);
    await writeVisualBaselines({
      projectRoot: dir,
      baselineDir: '.uwqa/visual-baselines',
      inputs: [{ url: SITE, viewport: VIEWPORT, browser: 'chromium', contents: baseline }],
      now: FIXED_NOW,
    });

    const provider = new FakeBrowserProvider({
      pages: { [SITE]: { links: [], screenshotBytes: solidPng(2, 2, [255, 255, 255, 255]) } },
    });
    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: SITE,
      viewport: VIEWPORT,
      crawl: crawlOptions(),
      provider,
      accessibility: false,
      visual: { baselineDir: '.uwqa/visual-baselines', viewports: [VIEWPORT], threshold: 0 },
      now: FIXED_NOW,
    });

    expect(result.report.visual).toMatchObject({ status: 'completed', checked: 1, matched: 0, mismatched: 1 });
    expect(result.report.visual?.captures[0]).toMatchObject({ status: 'mismatch', diffRatio: 1 });
    expect(result.report.findings).toHaveLength(1);
    expect(result.report.findings[0]).toMatchObject({ category: 'visual', severity: 'high' });
    expect(result.report.findings[0]?.recommendation).toContain('uwqa visual approve');
  });

  it('marks an unavailable browser engine without counting it as a pass', async () => {
    const dir = await tempDir();
    const provider = new FakeBrowserProvider({
      pages: { [SITE]: { links: [] } },
      failBrowsers: ['firefox'],
    });

    const result = await runAccessibilityAudit({
      projectRoot: dir,
      outputDir: 'reports',
      baseUrl: SITE,
      viewport: VIEWPORT,
      crawl: crawlOptions(),
      provider,
      accessibility: false,
      compatibility: { browsers: ['chromium', 'firefox'] },
      now: FIXED_NOW,
    });

    expect(result.report.compatibility?.status).toBe('partial');
    expect(result.report.compatibility?.browsers).toEqual([
      { name: 'chromium', version: '1.0.0', status: 'completed', pagesVisited: 1, pagesFailed: 0 },
      expect.objectContaining({ name: 'firefox', status: 'unavailable', pagesVisited: 0, pagesFailed: 0 }),
    ]);
    expect(result.report.warnings.some((warning) => warning.includes('Compatibility checks unavailable'))).toBe(true);
    expect(result.report.status).toBe('completed');
    expect(runReportSchema.safeParse(result.report).success).toBe(true);
  });

  it('rejects dangerous baseline directories even when visual checks are configured', async () => {
    const dir = await tempDir();
    const provider = new FakeBrowserProvider({ pages: { [SITE]: { links: [] } } });

    await expect(
      runAccessibilityAudit({
        projectRoot: dir,
        outputDir: 'reports',
        baseUrl: SITE,
        viewport: VIEWPORT,
        crawl: crawlOptions(),
        provider,
        accessibility: false,
        visual: { baselineDir: '../escape', viewports: [VIEWPORT], threshold: 0 },
      }),
    ).rejects.toMatchObject({ code: 'SECURITY' });
  });
});

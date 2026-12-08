import { describe, expect, it } from 'vitest';
import {
  evaluatePerformanceBudgets,
  mapPerformanceResultToFindings,
  missingBudgetMetrics,
  normalizeLighthouseResult,
  type LighthouseResult,
} from '@uwqa/performance';

const FIXED_NOW = () => new Date('2026-01-01T00:00:00.000Z');

describe('performance budget evaluation', () => {
  it('evaluates lower-is-better metrics and the higher-is-better score', () => {
    const budgets = evaluatePerformanceBudgets(
      { performance: 95 },
      { lcpMs: 2_000, cls: 0.05, tbtMs: 150 },
      { performanceScore: 90, lcpMs: 2_500, cls: 0.1, tbtMs: 200 },
    );

    expect(budgets).toEqual([
      { metric: 'performanceScore', budget: 90, actual: 95, passed: true },
      { metric: 'lcpMs', budget: 2_500, actual: 2_000, passed: true },
      { metric: 'cls', budget: 0.1, actual: 0.05, passed: true },
      { metric: 'tbtMs', budget: 200, actual: 150, passed: true },
    ]);
  });

  it('flags failures and skips metrics the run did not report', () => {
    const budgets = evaluatePerformanceBudgets(
      { performance: 80 },
      { lcpMs: 6_000 },
      { performanceScore: 90, lcpMs: 2_500, cls: 0.1 },
    );

    expect(budgets).toHaveLength(2);
    expect(budgets.find((budget) => budget.metric === 'performanceScore')?.passed).toBe(false);
    expect(budgets.find((budget) => budget.metric === 'lcpMs')?.passed).toBe(false);
  });

  it('lists configured budgets without a reported value', () => {
    expect(
      missingBudgetMetrics({}, {}, { performanceScore: 90, lcpMs: 2_500, cls: 0.1, tbtMs: 200 }),
    ).toEqual(['performanceScore', 'lcpMs', 'cls', 'tbtMs']);
    expect(missingBudgetMetrics({ performance: 90 }, { lcpMs: 2_000 }, { performanceScore: 90, lcpMs: 2_000 })).toEqual(
      [],
    );
  });
});

describe('Lighthouse result normalization', () => {
  it('extracts scores and metrics from a raw report', () => {
    const result = normalizeLighthouseResult({
      finalDisplayedUrl: 'http://site.test/',
      fetchTime: '2026-01-01T00:00:00.000Z',
      lighthouseVersion: '12.0.0',
      categories: {
        performance: { score: 0.87 },
        accessibility: { score: 1 },
        'best-practices': { score: 0.5 },
        seo: { score: 0.9 },
      },
      audits: {
        'largest-contentful-paint': { numericValue: 2_345.6 },
        'cumulative-layout-shift': { numericValue: 0.042 },
        'total-blocking-time': { numericValue: 180.4 },
        'first-contentful-paint': { numericValue: 1_200 },
        'speed-index': { numericValue: 3_000 },
        'total-byte-weight': { numericValue: 750_000 },
      },
    });

    expect(result.scores).toEqual({ performance: 87, accessibility: 100, bestPractices: 50, seo: 90 });
    expect(result.metrics).toEqual({
      lcpMs: 2_346,
      cls: 0.042,
      tbtMs: 180,
      fcpMs: 1_200,
      speedIndexMs: 3_000,
      totalBytes: 750_000,
    });
    expect(result.lighthouseVersion).toBe('12.0.0');
  });

  it('rejects results without categories or audits', () => {
    expect(() => normalizeLighthouseResult({ audits: {} })).toThrow(/categories/);
    expect(() => normalizeLighthouseResult({ categories: {} })).toThrow(/audits/);
  });
});

describe('performance finding mapping', () => {
  const result: LighthouseResult = {
    lighthouseVersion: '12.0.0',
    scores: { performance: 60 },
    metrics: { lcpMs: 5_000 },
    budgets: [
      { metric: 'performanceScore', budget: 90, actual: 60, passed: false },
      { metric: 'lcpMs', budget: 2_500, actual: 5_000, passed: false },
      { metric: 'cls', budget: 0.1, actual: 0.05, passed: true },
    ],
    raw: {},
  };

  it('creates one finding per failed budget with evidence and tool version', () => {
    const findings = mapPerformanceResultToFindings(result, {
      pageUrl: 'http://site.test/',
      evidenceIds: ['evd_1'],
      formFactor: 'mobile',
      now: FIXED_NOW,
    });

    expect(findings).toHaveLength(2);
    expect(findings.map((finding) => finding.id)).toEqual([
      expect.stringMatching(/^fnd_perf_[a-f0-9]{16}$/),
      expect.stringMatching(/^fnd_perf_[a-f0-9]{16}$/),
    ]);
    const scoreFinding = findings.find((finding) => finding.title.includes('performance score'));
    expect(scoreFinding).toMatchObject({
      category: 'performance',
      severity: 'high',
      confidence: 'high',
      status: 'open',
      url: 'http://site.test/',
      evidenceIds: ['evd_1'],
      tool: { id: 'lighthouse', version: '12.0.0' },
    });
    expect(scoreFinding?.description).toContain('Form factor: mobile');
    expect(findings.some((finding) => finding.title.includes('LCP'))).toBe(true);
    expect(findings.some((finding) => finding.title.includes('CLS'))).toBe(false);
  });

  it('produces stable ids across repeated runs', () => {
    const first = mapPerformanceResultToFindings(result, {
      pageUrl: 'http://site.test/',
      evidenceIds: [],
      formFactor: 'mobile',
      now: FIXED_NOW,
    });
    const second = mapPerformanceResultToFindings(result, {
      pageUrl: 'http://site.test/',
      evidenceIds: [],
      formFactor: 'mobile',
      now: FIXED_NOW,
    });
    expect(first.map((finding) => finding.id)).toEqual(second.map((finding) => finding.id));
  });
});

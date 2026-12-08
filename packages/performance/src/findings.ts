import { createHash } from 'node:crypto';
import {
  derivePriority,
  findingSchema,
  type Finding,
  type PerformanceBudgetResult,
  type PerformanceFormFactor,
  type Severity,
} from '@uwqa/schemas';
import { ExecutionError, truncateText } from '@uwqa/shared';
import { budgetLabel } from './budgets.js';
import type { LighthouseResult } from './types.js';

const MAX_DESCRIPTION_CHARS = 8_000;
const MAX_RECOMMENDATION_CHARS = 8_000;
const MAX_REPRO_STEP_CHARS = 1_024;

export interface PerformanceFindingOptions {
  pageUrl: string;
  evidenceIds: readonly string[];
  formFactor: PerformanceFormFactor;
  now?: () => Date;
}

function stableFindingId(pageUrl: string, metric: string): string {
  const digest = createHash('sha256').update(`${pageUrl}\n${metric}`).digest('hex').slice(0, 16);
  return `fnd_perf_${digest}`;
}

function formatValue(metric: PerformanceBudgetResult['metric'], value: number): string {
  switch (metric) {
    case 'performanceScore':
      return value.toFixed(0);
    case 'cls':
      return value.toFixed(3);
    case 'totalBytes':
      return `${Math.round(value).toLocaleString('en-US')} B`;
    default:
      return `${Math.round(value).toLocaleString('en-US')} ms`;
  }
}

function severityForFailure(result: PerformanceBudgetResult): Severity {
  if (result.metric === 'performanceScore') {
    return result.actual < result.budget - 20 ? 'high' : 'medium';
  }
  if (result.metric === 'lcpMs' || result.metric === 'cls' || result.metric === 'tbtMs') {
    return result.actual > result.budget * 2 ? 'high' : 'medium';
  }
  return 'low';
}

function recommendationFor(metric: PerformanceBudgetResult['metric']): string {
  switch (metric) {
    case 'performanceScore':
      return 'Review Lighthouse opportunities and diagnostics, prioritize render-blocking resources, image delivery, and unused JavaScript, then rerun the audit.';
    case 'lcpMs':
      return 'Optimize the largest contentful paint: preload the LCP resource, reduce server response time, and remove render-blocking CSS or JavaScript.';
    case 'cls':
      return 'Reserve dimensions for images, ads, and embeds; avoid inserting content above existing content after first paint.';
    case 'tbtMs':
      return 'Reduce long main-thread tasks by splitting JavaScript, deferring non-critical work, and avoiding large synchronous handlers.';
    case 'fcpMs':
      return 'Improve first contentful paint by reducing server latency and eliminating render-blocking resources.';
    case 'speedIndexMs':
      return 'Improve when visible content is painted by prioritizing above-the-fold resources and reducing unnecessary work before paint.';
    case 'totalBytes':
      return 'Reduce transfer size with compression, responsive images, modern formats, and removal of unused assets.';
  }
}

export function mapPerformanceResultToFindings(
  result: LighthouseResult,
  options: PerformanceFindingOptions,
): Finding[] {
  const createdAt = (options.now ?? (() => new Date()))().toISOString();
  const findings: Finding[] = [];

  for (const budget of result.budgets ?? []) {
    if (budget.passed) continue;
    const label = budgetLabel(budget.metric);
    const severity = severityForFailure(budget);
    const description = [
      `${label} ${formatValue(budget.metric, budget.actual)} exceeded the configured budget of ${formatValue(budget.metric, budget.budget)}.`,
      `Form factor: ${options.formFactor}.`,
      result.scores.performance === undefined
        ? ''
        : `Lighthouse performance score: ${result.scores.performance.toFixed(0)}/100.`,
      `Lighthouse version: ${result.lighthouseVersion ?? 'not recorded'}.`,
    ]
      .filter((part) => part.length > 0)
      .join(' ');

    const candidate = {
      id: stableFindingId(options.pageUrl, budget.metric),
      category: 'performance',
      title: truncateText(`Performance budget exceeded: ${label}`, 256),
      description: truncateText(description, MAX_DESCRIPTION_CHARS),
      severity,
      priority: derivePriority(severity, 'high'),
      confidence: 'high' as const,
      status: 'open' as const,
      url: options.pageUrl,
      files: [],
      recommendation: truncateText(recommendationFor(budget.metric), MAX_RECOMMENDATION_CHARS),
      evidenceIds: [...options.evidenceIds],
      ...(result.lighthouseVersion === undefined
        ? { tool: { id: 'lighthouse' } }
        : { tool: { id: 'lighthouse', version: result.lighthouseVersion } }),
      reproSteps: [
        truncateText(`Open ${options.pageUrl}.`, MAX_REPRO_STEP_CHARS),
        `Run Lighthouse with the ${options.formFactor} form factor.`,
        `Compare ${label} with the configured budget of ${formatValue(budget.metric, budget.budget)}.`,
      ],
      remediation: { available: false },
      verification: 'unverified' as const,
      createdAt,
    };

    const parsed = findingSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new ExecutionError(`Internal error: invalid performance finding for metric "${budget.metric}"`, {
        cause: parsed.error,
      });
    }
    findings.push(parsed.data);
  }

  return findings;
}

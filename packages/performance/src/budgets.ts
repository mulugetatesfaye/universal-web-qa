import type {
  PerformanceBudgets,
  PerformanceBudgetResult,
} from '@uwqa/schemas';
import type { LighthouseMetrics, LighthouseScores } from './types.js';

export function evaluatePerformanceBudgets(
  scores: LighthouseScores,
  metrics: LighthouseMetrics,
  budgets: PerformanceBudgets,
): PerformanceBudgetResult[] {
  const results: PerformanceBudgetResult[] = [];

  const add = (
    metric: PerformanceBudgetResult['metric'],
    budget: number | undefined,
    actual: number | undefined,
    lowerIsBetter: boolean,
  ): void => {
    if (budget === undefined || actual === undefined) return;
    results.push({
      metric,
      budget,
      actual,
      passed: lowerIsBetter ? actual <= budget : actual >= budget,
    });
  };

  add('performanceScore', budgets.performanceScore, scores.performance, false);
  add('lcpMs', budgets.lcpMs, metrics.lcpMs, true);
  add('cls', budgets.cls, metrics.cls, true);
  add('tbtMs', budgets.tbtMs, metrics.tbtMs, true);
  add('fcpMs', budgets.fcpMs, metrics.fcpMs, true);
  add('speedIndexMs', budgets.speedIndexMs, metrics.speedIndexMs, true);
  add('totalBytes', budgets.totalBytes, metrics.totalBytes, true);

  return results;
}

export function missingBudgetMetrics(
  scores: LighthouseScores,
  metrics: LighthouseMetrics,
  budgets: PerformanceBudgets,
): string[] {
  const missing: string[] = [];
  if (budgets.performanceScore !== undefined && scores.performance === undefined) missing.push('performanceScore');
  if (budgets.lcpMs !== undefined && metrics.lcpMs === undefined) missing.push('lcpMs');
  if (budgets.cls !== undefined && metrics.cls === undefined) missing.push('cls');
  if (budgets.tbtMs !== undefined && metrics.tbtMs === undefined) missing.push('tbtMs');
  if (budgets.fcpMs !== undefined && metrics.fcpMs === undefined) missing.push('fcpMs');
  if (budgets.speedIndexMs !== undefined && metrics.speedIndexMs === undefined) missing.push('speedIndexMs');
  if (budgets.totalBytes !== undefined && metrics.totalBytes === undefined) missing.push('totalBytes');
  return missing;
}

export function budgetLabel(metric: PerformanceBudgetResult['metric']): string {
  switch (metric) {
    case 'performanceScore':
      return 'performance score';
    case 'lcpMs':
      return 'LCP';
    case 'cls':
      return 'CLS';
    case 'tbtMs':
      return 'TBT';
    case 'fcpMs':
      return 'FCP';
    case 'speedIndexMs':
      return 'Speed Index';
    case 'totalBytes':
      return 'total transfer size';
  }
}

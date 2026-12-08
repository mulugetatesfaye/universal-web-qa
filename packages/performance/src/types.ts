import type { PerformanceBudgetResult, PerformanceFormFactor } from '@uwqa/schemas';

export interface LighthouseScores {
  performance?: number;
  accessibility?: number;
  bestPractices?: number;
  seo?: number;
}

export interface LighthouseMetrics {
  lcpMs?: number;
  cls?: number;
  tbtMs?: number;
  fcpMs?: number;
  speedIndexMs?: number;
  totalBytes?: number;
}

export interface LighthouseResult {
  finalUrl?: string;
  fetchedAt?: string;
  lighthouseVersion?: string;
  scores: LighthouseScores;
  metrics: LighthouseMetrics;
  budgets?: PerformanceBudgetResult[];
  raw: unknown;
}

export interface LighthouseRunOptions {
  formFactor: PerformanceFormFactor;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type LighthouseRunner = (url: string, options: LighthouseRunOptions) => Promise<LighthouseResult>;

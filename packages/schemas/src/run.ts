import { z } from 'zod';
import {
  browserEngineSchema,
  performanceBudgetsSchema,
  performanceFormFactorSchema,
  viewportSchema,
} from './config.js';
import { evidenceRefSchema } from './evidence.js';
import { findingSchema } from './findings.js';

const httpUrlSchema = z.url().refine((value) => {
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}, { message: 'must be an http(s) URL' });

const countSchema = z.number().int().nonnegative();

export const pageAccessibilityReportSchema = z.strictObject({
  audited: z.boolean(),
  violations: countSchema,
  incomplete: countSchema,
  error: z.string().min(1).max(1_000).optional(),
});

export const pageRunReportSchema = z.strictObject({
  url: httpUrlSchema,
  finalUrl: httpUrlSchema.optional(),
  depth: countSchema,
  httpStatus: z.number().int().min(100).max(599).optional(),
  title: z.string().max(512).optional(),
  error: z.string().min(1).max(1_000).optional(),
  loadTimeMs: countSchema,
  linksDiscovered: countSchema,
  accessibility: pageAccessibilityReportSchema,
});

export const performanceBudgetResultSchema = z.strictObject({
  metric: z.enum(['performanceScore', 'lcpMs', 'cls', 'tbtMs', 'fcpMs', 'speedIndexMs', 'totalBytes']),
  budget: z.number().nonnegative(),
  actual: z.number().nonnegative(),
  passed: z.boolean(),
});

export const performancePageResultSchema = z.strictObject({
  url: httpUrlSchema,
  status: z.enum(['completed', 'error']),
  scores: z.strictObject({
    performance: z.number().min(0).max(100).optional(),
    accessibility: z.number().min(0).max(100).optional(),
    bestPractices: z.number().min(0).max(100).optional(),
    seo: z.number().min(0).max(100).optional(),
  }),
  metrics: z.strictObject({
    lcpMs: z.number().nonnegative().optional(),
    cls: z.number().nonnegative().max(1_000).optional(),
    tbtMs: z.number().nonnegative().optional(),
    fcpMs: z.number().nonnegative().optional(),
    speedIndexMs: z.number().nonnegative().optional(),
    totalBytes: z.number().int().nonnegative().optional(),
  }),
  budgets: z.array(performanceBudgetResultSchema).max(16),
  evidenceId: z.string().min(1).max(64).optional(),
  error: z.string().min(1).max(1_000).optional(),
});

export const performanceReportSchema = z.strictObject({
  status: z.enum(['completed', 'partial', 'unavailable']),
  runner: z.strictObject({
    id: z.literal('lighthouse'),
    version: z.string().min(1).max(64).optional(),
  }),
  formFactor: performanceFormFactorSchema,
  maxPages: z.number().int().min(1).max(1_000),
  budgets: performanceBudgetsSchema,
  pages: z.array(performancePageResultSchema).max(1_000),
  unavailableReason: z.string().min(1).max(1_000).optional(),
});

export const responsiveOffenderSchema = z.strictObject({
  selector: z.string().min(1).max(512),
  overflowPx: z.number().nonnegative(),
});

export const responsivePageResultSchema = z.strictObject({
  url: httpUrlSchema,
  viewport: viewportSchema,
  overflow: z.boolean(),
  horizontalOverflowPx: z.number().nonnegative(),
  hasViewportMeta: z.boolean(),
  viewportMeta: z.string().max(1_024).optional(),
  offenders: z.array(responsiveOffenderSchema).max(10),
  evidenceId: z.string().min(1).max(64).optional(),
  error: z.string().min(1).max(1_000).optional(),
});

export const responsiveReportSchema = z.strictObject({
  status: z.enum(['completed', 'partial']),
  failOnOverflow: z.boolean(),
  viewports: z.array(viewportSchema).min(1).max(32),
  pages: z.array(responsivePageResultSchema).max(10_000),
  overflowPages: countSchema,
});

export const visualCaptureSchema = z.strictObject({
  key: z.string().regex(/^[a-f0-9]{64}$/),
  url: httpUrlSchema,
  viewport: viewportSchema,
  browser: z.string().min(1).max(64),
  status: z.enum(['new', 'match', 'mismatch', 'size-mismatch', 'unsupported', 'error']),
  evidenceId: z.string().min(1).max(64),
  baselineSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  diffPixels: countSchema.optional(),
  diffRatio: z.number().min(0).max(1).optional(),
  error: z.string().min(1).max(1_000).optional(),
});

export const visualReportSchema = z.strictObject({
  status: z.enum(['completed', 'partial']),
  baselineDir: z.string().min(1).max(1_024),
  threshold: z.number().min(0).max(1),
  checked: countSchema,
  matched: countSchema,
  mismatched: countSchema,
  missing: countSchema,
  errors: countSchema,
  captures: z.array(visualCaptureSchema).max(10_000),
});

export const compatibilityBrowserResultSchema = z.strictObject({
  name: browserEngineSchema,
  version: z.string().min(1).max(64).optional(),
  status: z.enum(['completed', 'unavailable', 'failed']),
  pagesVisited: countSchema,
  pagesFailed: countSchema,
  error: z.string().min(1).max(1_000).optional(),
});

export const compatibilityReportSchema = z.strictObject({
  status: z.enum(['completed', 'partial', 'unavailable']),
  browsers: z.array(compatibilityBrowserResultSchema).min(1).max(3),
});

export const runReportSchema = z.strictObject({
  schemaVersion: z.literal(1),
  runId: z.string().min(1).max(64),
  status: z.enum(['completed', 'failed']),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime(),
  baseUrl: httpUrlSchema,
  viewport: viewportSchema,
  browser: z.strictObject({
    name: z.string().min(1).max(64),
    version: z.string().min(1).max(64),
  }),
  axeCoreVersion: z.string().min(1).max(64).optional(),
  crawl: z.strictObject({
    maxPages: z.number().int().min(1).max(10_000),
    maxDepth: z.number().int().min(0).max(20),
    pagesVisited: countSchema,
    pagesFailed: countSchema,
    limitReached: z.boolean(),
  }),
  summary: z.strictObject({
    pages: countSchema,
    pagesFailed: countSchema,
    audited: countSchema,
    findings: countSchema,
    bySeverity: z.strictObject({
      critical: countSchema,
      high: countSchema,
      medium: countSchema,
      low: countSchema,
      informational: countSchema,
    }),
    byPriority: z
      .strictObject({
        P0: countSchema,
        P1: countSchema,
        P2: countSchema,
        P3: countSchema,
        P4: countSchema,
      })
      .optional(),
  }),
  performance: performanceReportSchema.optional(),
  responsive: responsiveReportSchema.optional(),
  visual: visualReportSchema.optional(),
  compatibility: compatibilityReportSchema.optional(),
  pages: z.array(pageRunReportSchema).max(10_000),
  findings: z.array(findingSchema).max(5_000),
  evidence: z.array(evidenceRefSchema).max(20_000),
  warnings: z.array(z.string().min(1).max(1_024)).max(200),
});

export type PageAccessibilityReport = z.infer<typeof pageAccessibilityReportSchema>;
export type PerformanceBudgetResult = z.infer<typeof performanceBudgetResultSchema>;
export type PerformancePageResult = z.infer<typeof performancePageResultSchema>;
export type PerformanceReport = z.infer<typeof performanceReportSchema>;
export type ResponsivePageResult = z.infer<typeof responsivePageResultSchema>;
export type ResponsiveReport = z.infer<typeof responsiveReportSchema>;
export type VisualCapture = z.infer<typeof visualCaptureSchema>;
export type VisualReport = z.infer<typeof visualReportSchema>;
export type CompatibilityBrowserResult = z.infer<typeof compatibilityBrowserResultSchema>;
export type CompatibilityReport = z.infer<typeof compatibilityReportSchema>;
export type PageRunReport = z.infer<typeof pageRunReportSchema>;
export type RunReport = z.infer<typeof runReportSchema>;

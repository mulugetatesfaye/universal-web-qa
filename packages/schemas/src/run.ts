import { z } from 'zod';
import { viewportSchema } from './config.js';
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
  pages: z.array(pageRunReportSchema).max(10_000),
  findings: z.array(findingSchema).max(5_000),
  evidence: z.array(evidenceRefSchema).max(20_000),
  warnings: z.array(z.string().min(1).max(1_024)).max(200),
});

export type PageAccessibilityReport = z.infer<typeof pageAccessibilityReportSchema>;
export type PageRunReport = z.infer<typeof pageRunReportSchema>;
export type RunReport = z.infer<typeof runReportSchema>;

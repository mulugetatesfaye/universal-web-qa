import { z } from 'zod';

export const CONFIG_VERSION = 1;

export const MODULE_IDS = [
  'functional',
  'ui',
  'responsive',
  'accessibility',
  'performance',
  'seo',
  'security',
  'api',
  'compatibility',
] as const;

export const moduleIdSchema = z.enum(MODULE_IDS);

export const logLevelSchema = z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']);

export const reportFormatSchema = z.enum(['json', 'markdown', 'html']);

export const viewportSchema = z.strictObject({
  label: z.string().min(1).max(64),
  width: z.number().int().min(240).max(7680),
  height: z.number().int().min(240).max(4320),
});

export const browserEngineSchema = z.enum(['chromium', 'firefox', 'webkit']);

export const performanceFormFactorSchema = z.enum(['mobile', 'desktop']);

export const performanceBudgetsSchema = z.strictObject({
  performanceScore: z.number().min(0).max(100).optional(),
  lcpMs: z.number().int().min(1).max(120_000).optional(),
  cls: z.number().min(0).max(1).optional(),
  tbtMs: z.number().int().min(0).max(120_000).optional(),
  fcpMs: z.number().int().min(1).max(120_000).optional(),
  speedIndexMs: z.number().int().min(1).max(120_000).optional(),
  totalBytes: z.number().int().min(1).max(1_000_000_000).optional(),
});

const httpUrlSchema = z.url().refine((value) => {
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}, { message: 'must be an http(s) URL' });

export const configSchema = z.strictObject({
  version: z.literal(CONFIG_VERSION),
  project: z.strictObject({
    root: z.string().min(1),
    name: z.string().min(1).max(128).optional(),
    baseUrl: httpUrlSchema.optional(),
  }),
  modules: z.array(moduleIdSchema).min(1),
  crawl: z.strictObject({
    enabled: z.boolean(),
    maxPages: z.number().int().min(1).max(10_000),
    maxDepth: z.number().int().min(0).max(20),
    pageTimeoutMs: z.number().int().min(1_000).max(120_000),
    excludePatterns: z.array(z.string().min(1).max(512)),
    allowExternalDomains: z.array(z.string().min(1).max(253)),
  }),
  viewports: z.array(viewportSchema).min(1).max(32),
  performance: z.strictObject({
    enabled: z.boolean(),
    maxPages: z.number().int().min(1).max(1_000),
    formFactor: performanceFormFactorSchema,
    budgets: performanceBudgetsSchema,
  }),
  responsive: z.strictObject({
    enabled: z.boolean(),
    viewports: z.array(z.string().min(1).max(64)).min(1).max(32),
    failOnOverflow: z.boolean(),
  }),
  visual: z.strictObject({
    enabled: z.boolean(),
    baselineDir: z.string().min(1).max(1024),
    viewports: z.array(z.string().min(1).max(64)).min(1).max(32),
    threshold: z.number().min(0).max(1),
  }),
  compatibility: z.strictObject({
    enabled: z.boolean(),
    browsers: z.array(browserEngineSchema).min(1).max(3),
  }),
  security: z
    .strictObject({
      enabled: z.boolean(),
      passiveOnly: z.boolean(),
      allowActiveScanning: z.boolean(),
      allowDestructiveTests: z.boolean(),
      allowLoadTests: z.boolean(),
      allowedScanTargets: z.array(httpUrlSchema).max(64),
      maxPages: z.number().int().min(1).max(10_000),
      detectTools: z.boolean(),
    })
    .refine((value) => !value.allowActiveScanning || value.allowedScanTargets.length > 0, {
      message: 'allowedScanTargets must list at least one authorized target when allowActiveScanning is true',
      path: ['allowedScanTargets'],
    }),
  api: z
    .strictObject({
      enabled: z.boolean(),
      specPath: z.string().min(1).max(1_024).optional(),
      maxOperations: z.number().int().min(1).max(500),
      timeoutMs: z.number().int().min(1_000).max(60_000),
    })
    .refine((value) => !value.enabled || value.specPath !== undefined, {
      message: 'api.specPath is required when api.enabled is true',
      path: ['specPath'],
    }),
  logging: z.strictObject({
    level: logLevelSchema,
  }),
  reporting: z.strictObject({
    outputDir: z.string().min(1).max(1024),
    formats: z.array(reportFormatSchema).min(1),
  }),
  remediation: z.strictObject({
    requireApproval: z.literal(true),
    allowPatchesOutsideProject: z.literal(false),
  }),
});

export type ModuleId = z.infer<typeof moduleIdSchema>;
export type LogLevel = z.infer<typeof logLevelSchema>;
export type ReportFormat = z.infer<typeof reportFormatSchema>;
export type Viewport = z.infer<typeof viewportSchema>;
export type BrowserEngine = z.infer<typeof browserEngineSchema>;
export type PerformanceFormFactor = z.infer<typeof performanceFormFactorSchema>;
export type PerformanceBudgets = z.infer<typeof performanceBudgetsSchema>;
export type UwqaConfig = z.infer<typeof configSchema>;

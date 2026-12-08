import { z } from 'zod';

export const confidenceSchema = z.enum(['confirmed', 'high', 'medium', 'low']);
export const routeKindSchema = z.enum(['page', 'api', 'unknown']);
export const routeSourceSchema = z.enum(['static-source', 'browser-crawl', 'sitemap', 'openapi', 'manual']);

export const FRAMEWORK_IDS = [
  'nextjs',
  'react',
  'vue',
  'angular',
  'svelte',
  'sveltekit',
  'nuxt',
  'astro',
  'vite',
  'static-html',
  'wordpress',
  'laravel',
  'django',
  'unknown',
] as const;

export const frameworkIdSchema = z.enum(FRAMEWORK_IDS);

export const frameworkDetectionSchema = z.strictObject({
  id: frameworkIdSchema,
  confidence: confidenceSchema,
  evidence: z.array(z.string().min(1).max(256)).max(32),
});

export const routeHintSchema = z.strictObject({
  path: z.string().regex(/^\//, 'route path must start with "/"').max(2048),
  kind: routeKindSchema,
  source: routeSourceSchema,
  confidence: confidenceSchema,
  file: z.string().min(1).max(1024).optional(),
});

const envVarNameSchema = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'invalid environment variable name');

export const projectProfileSchema = z.strictObject({
  schemaVersion: z.literal(1),
  root: z.string().min(1),
  name: z.string().min(1).max(128).optional(),
  framework: frameworkDetectionSchema,
  languages: z.array(z.string().min(1).max(32)).max(32),
  runtime: z.string().min(1).max(64).optional(),
  packageManager: z.string().min(1).max(32).optional(),
  scripts: z.record(z.string(), z.string()),
  sourceDirs: z.array(z.string().min(1).max(1024)).max(64),
  routeHints: z.array(routeHintSchema).max(2000),
  routeInventoryComplete: z.boolean(),
  apiSpecs: z.array(z.string().min(1).max(1024)).max(64),
  envVarNames: z.array(envVarNameSchema).max(500),
  authReferences: z.array(z.string().min(1).max(1024)).max(128),
  dataReferences: z.array(z.string().min(1).max(1024)).max(128),
  ciWorkflows: z.array(z.string().min(1).max(1024)).max(64),
  testFrameworks: z.array(z.string().min(1).max(64)).max(32),
  testPaths: z.array(z.string().min(1).max(1024)).max(256),
  generatedAt: z.iso.datetime(),
  warnings: z.array(z.string().min(1).max(1024)).max(64),
});

export type Confidence = z.infer<typeof confidenceSchema>;
export type FrameworkId = z.infer<typeof frameworkIdSchema>;
export type FrameworkDetection = z.infer<typeof frameworkDetectionSchema>;
export type RouteHint = z.infer<typeof routeHintSchema>;
export type RouteKind = z.infer<typeof routeKindSchema>;
export type RouteSource = z.infer<typeof routeSourceSchema>;
export type ProjectProfile = z.infer<typeof projectProfileSchema>;

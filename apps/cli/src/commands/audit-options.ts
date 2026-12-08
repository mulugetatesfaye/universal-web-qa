import { browserEngineSchema, type BrowserEngine, type Viewport, type UwqaConfig } from '@uwqa/schemas';
import type { AuditCrawlOptions } from '@uwqa/runner';
import { UsageError, resolveWithin } from '@uwqa/shared';
import { loadCommandContext } from '../context.js';
import type { CliDependencies } from '../types.js';

export interface AuditOptions {
  project?: string | undefined;
  config?: string | undefined;
  baseUrl?: string | undefined;
  viewport?: string | undefined;
  viewports?: string | undefined;
  browsers?: string | undefined;
  maxPages?: string | undefined;
  maxDepth?: string | undefined;
  output?: string | undefined;
  verbose?: boolean | undefined;
}

export interface PreparedAudit {
  projectRoot: string;
  outputDir: string;
  outputRoot: string;
  baseUrl: string;
  viewport: Viewport;
  config: UwqaConfig;
  crawl: AuditCrawlOptions;
}

function parseInteger(raw: string | undefined, flag: string, min: number, max: number, fallback: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new UsageError(`${flag} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function parseBaseUrl(raw: string | undefined): string {
  if (raw === undefined) {
    throw new UsageError('No base URL configured; pass --base-url or set project.baseUrl in uwqa.config.json');
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new UsageError('--base-url must be an absolute http(s) URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UsageError('--base-url must be an absolute http(s) URL');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new UsageError('--base-url must not contain credentials; authentication is not supported');
  }
  return parsed.toString();
}

function selectViewport(viewports: readonly Viewport[], label: string): Viewport {
  const viewport = viewports.find((candidate) => candidate.label === label);
  if (viewport === undefined) {
    throw new UsageError(`Unknown viewport "${label}". Available: ${viewports.map((candidate) => candidate.label).join(', ')}`);
  }
  return viewport;
}

export function selectViewports(
  available: readonly Viewport[],
  raw: string | undefined,
  flag: string,
): Viewport[] {
  if (raw === undefined) {
    throw new UsageError(`${flag} requires at least one viewport label`);
  }
  const labels = raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  if (labels.length === 0) {
    throw new UsageError(`${flag} requires at least one viewport label`);
  }
  const selected: Viewport[] = [];
  for (const label of labels) {
    const viewport = selectViewport(available, label);
    if (!selected.some((candidate) => candidate.label === viewport.label)) selected.push(viewport);
  }
  return selected;
}

export function selectBrowsers(raw: string | undefined, flag: string): BrowserEngine[] {
  if (raw === undefined) {
    throw new UsageError(`${flag} requires at least one browser engine`);
  }
  const values = raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  if (values.length === 0) {
    throw new UsageError(`${flag} requires at least one browser engine`);
  }
  const browsers: BrowserEngine[] = [];
  for (const value of values) {
    const parsed = browserEngineSchema.safeParse(value);
    if (!parsed.success) {
      throw new UsageError(`${flag} accepts only chromium, firefox, and webkit`);
    }
    if (!browsers.includes(parsed.data)) browsers.push(parsed.data);
  }
  return browsers;
}

export interface AuditPreparationRequirements {
  requireAccessibility?: boolean;
}

export async function prepareAuditCommand(
  deps: CliDependencies,
  options: AuditOptions,
  requirements: AuditPreparationRequirements = {},
): Promise<PreparedAudit> {
  const context = await loadCommandContext(deps, options);
  for (const warning of context.loaded.warnings) {
    deps.io.err(`uwqa: warning: ${warning}\n`);
  }

  const config = context.loaded.config;
  if (!config.crawl.enabled) {
    throw new UsageError('Crawling is disabled in configuration (crawl.enabled)');
  }
  if (requirements.requireAccessibility !== false && !config.modules.includes('accessibility')) {
    throw new UsageError('The accessibility module is disabled in configuration (modules)');
  }

  const baseUrl = parseBaseUrl(options.baseUrl ?? config.project.baseUrl);
  const viewport = selectViewport(config.viewports, options.viewport ?? 'desktop-1280');
  const maxPages = parseInteger(options.maxPages, '--max-pages', 1, 10_000, config.crawl.maxPages);
  const maxDepth = parseInteger(options.maxDepth, '--max-depth', 0, 20, config.crawl.maxDepth);
  const outputDir = options.output ?? config.reporting.outputDir;

  return {
    projectRoot: context.projectRoot,
    outputDir,
    outputRoot: resolveWithin(context.projectRoot, outputDir),
    baseUrl,
    viewport,
    config,
    crawl: {
      maxPages,
      maxDepth,
      pageTimeoutMs: config.crawl.pageTimeoutMs,
      excludePatterns: config.crawl.excludePatterns,
      allowExternalDomains: config.crawl.allowExternalDomains,
    },
  };
}

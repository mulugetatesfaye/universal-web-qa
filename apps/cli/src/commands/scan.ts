import type { Viewport } from '@uwqa/schemas';
import { runAccessibilityAudit } from '@uwqa/runner';
import { ExecutionError, UsageError, toPosixRelative } from '@uwqa/shared';
import { loadCommandContext } from '../context.js';
import { renderRunSummary } from '../render.js';
import type { CliDependencies } from '../types.js';

export interface ScanOptions {
  project?: string | undefined;
  config?: string | undefined;
  baseUrl?: string | undefined;
  viewport?: string | undefined;
  maxPages?: string | undefined;
  maxDepth?: string | undefined;
  output?: string | undefined;
  format?: string | undefined;
  verbose?: boolean | undefined;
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

export async function runScanCommand(deps: CliDependencies, options: ScanOptions): Promise<void> {
  const format = options.format ?? 'text';
  if (format !== 'text' && format !== 'json') {
    throw new UsageError('--format must be "text" or "json"');
  }

  const context = await loadCommandContext(deps, options);
  for (const warning of context.loaded.warnings) {
    deps.io.err(`uwqa: warning: ${warning}\n`);
  }

  const config = context.loaded.config;
  if (!config.crawl.enabled) {
    throw new UsageError('Crawling is disabled in configuration (crawl.enabled)');
  }
  if (!config.modules.includes('accessibility')) {
    throw new UsageError('The accessibility module is disabled in configuration (modules)');
  }

  const baseUrl = parseBaseUrl(options.baseUrl ?? config.project.baseUrl);
  const viewport = selectViewport(config.viewports, options.viewport ?? 'desktop-1280');
  const maxPages = parseInteger(options.maxPages, '--max-pages', 1, 10_000, config.crawl.maxPages);
  const maxDepth = parseInteger(options.maxDepth, '--max-depth', 0, 20, config.crawl.maxDepth);

  const result = await runAccessibilityAudit({
    projectRoot: context.projectRoot,
    outputDir: options.output ?? config.reporting.outputDir,
    baseUrl,
    viewport,
    crawl: {
      maxPages,
      maxDepth,
      pageTimeoutMs: config.crawl.pageTimeoutMs,
      excludePatterns: config.crawl.excludePatterns,
      allowExternalDomains: config.crawl.allowExternalDomains,
    },
    ...(deps.browserProvider === undefined ? {} : { provider: deps.browserProvider }),
    ...(deps.axeBundle === undefined ? {} : { axe: deps.axeBundle }),
  });

  const reportPath = toPosixRelative(context.projectRoot, result.reportPath);
  if (format === 'json') {
    deps.io.out(`${JSON.stringify(result.report, null, 2)}\n`);
  } else {
    deps.io.out(renderRunSummary(result.report, reportPath));
  }

  if (result.report.status === 'failed') {
    throw new ExecutionError(`Scan failed: no reachable page was audited. Report: ${reportPath}`);
  }
}

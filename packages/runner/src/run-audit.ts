import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  BrowserEngine,
  PerformanceBudgets,
  PerformanceFormFactor,
  Viewport,
} from '@uwqa/schemas';
import {
  derivePriority,
  runReportSchema,
  type EvidenceRef,
  type Finding,
  type PageRunReport,
  type RunReport,
} from '@uwqa/schemas';
import type { LighthouseRunner } from '@uwqa/performance';
import {
  runCompatibilityPass,
  runPerformancePass,
  runResponsivePass,
  runVisualPass,
  type AuditCollector,
  type PhaseContext,
} from './phases.js';
import { createPlaywrightBrowserProvider, type BrowserProvider } from '@uwqa/browser';
import { EvidenceStore } from '@uwqa/evidence';
import { crawlSite, type CrawlPageRecord } from '@uwqa/crawler';
import {
  loadAxeCoreBundle,
  mapAxeViolationsToFindings,
  runAxeOnPage,
  type AxeCoreBundle,
} from '@uwqa/accessibility';
import {
  ExecutionError,
  createRunId,
  isUwqaError,
  redactUrlCredentials,
  resolveWithin,
  toErrorMessage,
  toPosixRelative,
  truncateText,
  UsageError,
} from '@uwqa/shared';

const MAX_FINDINGS = 5_000;
const MAX_WARNINGS = 200;
const MAX_ACCESSIBILITY_ERROR_CHARS = 1_000;
const MAX_WARNING_DETAIL_CHARS = 200;
const MAX_WARNING_CHARS = 1_024;

const SUPPRESSED_WARNINGS_MESSAGE = 'Additional warnings were suppressed (limit 200).';

export interface AuditCrawlOptions {
  maxPages: number;
  maxDepth: number;
  pageTimeoutMs: number;
  excludePatterns: readonly string[];
  allowExternalDomains: readonly string[];
}

export interface ResponsiveModuleOptions {
  viewports: readonly Viewport[];
  failOnOverflow: boolean;
}

export interface PerformanceModuleOptions {
  maxPages: number;
  formFactor: PerformanceFormFactor;
  budgets: PerformanceBudgets;
  runner?: LighthouseRunner;
  timeoutMs?: number;
}

export interface VisualModuleOptions {
  baselineDir: string;
  viewports: readonly Viewport[];
  threshold: number;
}

export interface CompatibilityModuleOptions {
  browsers: readonly BrowserEngine[];
}

export interface AccessibilityAuditOptions {
  projectRoot: string;
  outputDir: string;
  baseUrl: string;
  viewport: Viewport;
  crawl: AuditCrawlOptions;
  provider?: BrowserProvider;
  axe?: AxeCoreBundle;
  accessibility?: boolean;
  browser?: BrowserEngine;
  responsive?: ResponsiveModuleOptions;
  performance?: PerformanceModuleOptions;
  visual?: VisualModuleOptions;
  compatibility?: CompatibilityModuleOptions;
  signal?: AbortSignal;
  now?: () => Date;
}

export interface AuditRunResult {
  report: RunReport;
  reportPath: string;
}

interface PageAccessibilityState {
  audited: boolean;
  violations: number;
  incomplete: number;
  error?: string;
}

function validateBaseUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new UsageError('baseUrl must be an absolute http(s) URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UsageError('baseUrl must be an absolute http(s) URL');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new UsageError('baseUrl must not contain credentials; authentication is not supported');
  }
  return parsed.toString();
}

function pageFailed(page: CrawlPageRecord): boolean {
  return page.error !== undefined || (page.httpStatus !== undefined && page.httpStatus >= 400);
}

function sanitizePageError(error: unknown, rawUrl: string, redactedUrl: string): string {
  const message = toErrorMessage(error);
  return redactedUrl === rawUrl ? message : message.split(rawUrl).join(redactedUrl);
}

export async function runAccessibilityAudit(options: AccessibilityAuditOptions): Promise<AuditRunResult> {
  const now = options.now ?? (() => new Date());
  const startedAt = now();
  const baseUrl = validateBaseUrl(options.baseUrl);
  const outputRoot = resolveWithin(options.projectRoot, options.outputDir);
  const runId = createRunId(startedAt.getTime());
  const runDir = path.join(outputRoot, 'runs', runId);
  const evidenceDir = path.join(runDir, 'evidence');
  await mkdir(evidenceDir, { recursive: true });
  const evidenceStore = new EvidenceStore({ projectRoot: options.projectRoot, evidenceDir });

  const accessibility = options.accessibility !== false;
  const bundle = accessibility ? (options.axe ?? (await loadAxeCoreBundle())) : undefined;
  const provider = options.provider ?? createPlaywrightBrowserProvider();
  const primaryBrowser = options.browser ?? 'chromium';
  const session = await provider.launch({
    viewport: options.viewport,
    browser: primaryBrowser,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  const browser = { name: session.browserName, version: session.browserVersion };
  const browserVersion = session.browserVersion;
  const findings: Finding[] = [];
  const evidence: EvidenceRef[] = [];
  const warnings: string[] = [];
  const addWarning = (message: string): void => {
    if (warnings.length < MAX_WARNINGS - 1) {
      warnings.push(truncateText(message, MAX_WARNING_CHARS));
    } else if (warnings.length === MAX_WARNINGS - 1) {
      warnings.push(SUPPRESSED_WARNINGS_MESSAGE);
    }
  };
  const collector: AuditCollector = {
    addWarning,
    addEvidence: (ref) => {
      if (!evidence.some((item) => item.id === ref.id)) evidence.push(ref);
    },
    addFinding: (finding) => {
      if (findings.length < MAX_FINDINGS) findings.push(finding);
      else addWarning(`Finding limit ${MAX_FINDINGS} reached; additional findings were not recorded`);
    },
  };
  const audits = new Map<string, PageAccessibilityState>();
  if (!accessibility) {
    addWarning('The accessibility module was disabled; no accessibility audit was performed.');
  }

  let crawlPages: CrawlPageRecord[] = [];
  let limitReached = false;

  try {
    const crawlResult = await crawlSite(session, {
      baseUrl,
      maxPages: options.crawl.maxPages,
      maxDepth: options.crawl.maxDepth,
      pageTimeoutMs: options.crawl.pageTimeoutMs,
      excludePatterns: options.crawl.excludePatterns,
      allowExternalDomains: options.crawl.allowExternalDomains,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      onPage: async (pageRecord, browserPage) => {
        const pageUrl = redactUrlCredentials(pageRecord.url);
        const state: PageAccessibilityState = { audited: false, violations: 0, incomplete: 0 };
        audits.set(pageRecord.url, state);
        if (bundle === undefined) return;

        try {
          const audit = await runAxeOnPage(browserPage, bundle);
          state.audited = true;
          state.violations = audit.violations.length;
          state.incomplete = audit.incompleteCount;

          const auditEvidence = await evidenceStore.write({
            contents: JSON.stringify({ ...audit.results, url: pageUrl }),
            kind: 'audit-json',
            extension: 'json',
            description: `axe-core results for ${pageUrl}`,
            now,
          });
          if (!evidence.some((item) => item.id === auditEvidence.id)) evidence.push(auditEvidence);
          const evidenceIds = [auditEvidence.id];

          if (audit.violations.length > 0) {
            try {
              const screenshot = await browserPage.screenshot({ fullPage: false });
              const screenshotEvidence = await evidenceStore.write({
                contents: screenshot,
                kind: 'screenshot',
                extension: 'png',
                description: `Viewport screenshot for ${pageUrl} (${audit.violations.length} accessibility violations)`,
                now,
              });
              if (!evidence.some((item) => item.id === screenshotEvidence.id)) evidence.push(screenshotEvidence);
              if (!evidenceIds.includes(screenshotEvidence.id)) evidenceIds.push(screenshotEvidence.id);
            } catch (error) {
              addWarning(
                `Could not capture screenshot evidence for ${pageUrl}: ${truncateText(sanitizePageError(error, pageRecord.url, pageUrl), MAX_WARNING_DETAIL_CHARS)}`,
              );
            }

            const mapped = mapAxeViolationsToFindings(audit.violations, {
              pageUrl,
              evidenceIds,
              ...(bundle.version === undefined ? {} : { toolVersion: bundle.version }),
              now,
            });
            for (const finding of mapped) {
              if (findings.length >= MAX_FINDINGS) {
                addWarning(`Finding limit ${MAX_FINDINGS} reached; additional findings were not recorded`);
                break;
              }
              findings.push(finding);
            }
          }
        } catch (error) {
          state.error = truncateText(toErrorMessage(error), MAX_ACCESSIBILITY_ERROR_CHARS);
          addWarning(`Accessibility check failed for ${pageUrl}: ${state.error}`);
        }

        audits.set(pageRecord.url, state);
      },
    });
    crawlPages = crawlResult.pages;
    limitReached = crawlResult.limitReached;
  } finally {
    await session.close();
  }

  if (limitReached) {
    addWarning('Crawl limit reached; not all discovered pages were visited (maxPages or maxDepth).');
  }

  const pagesFailed = crawlPages.filter(pageFailed).length;
  if (pagesFailed > 0) {
    addWarning(`${pagesFailed} page(s) failed to load and were not audited.`);
  }

  const phaseContext: PhaseContext = {
    runId,
    projectRoot: options.projectRoot,
    baseUrl,
    viewport: options.viewport,
    browser: primaryBrowser,
    browserVersion,
    crawl: options.crawl,
    pages: crawlPages,
    provider,
    evidenceStore,
    collector,
    now,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  };

  const runPhase = async <T>(label: string, work: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await work();
    } catch (error) {
      if (
        isUwqaError(error) &&
        (error.code === 'SECURITY' || error.code === 'CANCELLED' || error.code === 'TIMEOUT')
      ) {
        throw error;
      }
      addWarning(`${label} module failed: ${truncateText(toErrorMessage(error), MAX_WARNING_DETAIL_CHARS)}`);
      return undefined;
    }
  };

  const responsive =
    options.responsive === undefined
      ? undefined
      : await runPhase('Responsive', () => runResponsivePass(phaseContext, options.responsive as ResponsiveModuleOptions));
  const visual =
    options.visual === undefined
      ? undefined
      : await runPhase('Visual', () => runVisualPass(phaseContext, options.visual as VisualModuleOptions));
  const compatibility =
    options.compatibility === undefined
      ? undefined
      : await runPhase('Compatibility', () =>
          runCompatibilityPass(phaseContext, options.compatibility as CompatibilityModuleOptions),
        );
  const performance =
    options.performance === undefined
      ? undefined
      : await runPhase('Performance', () =>
          runPerformancePass(phaseContext, options.performance as PerformanceModuleOptions),
        );

  const pages: PageRunReport[] = crawlPages.map((page) => {
    const state = audits.get(page.url) ?? { audited: false, violations: 0, incomplete: 0 };
    return {
      url: redactUrlCredentials(page.url),
      ...(page.finalUrl === undefined ? {} : { finalUrl: redactUrlCredentials(page.finalUrl) }),
      depth: page.depth,
      ...(page.httpStatus === undefined ? {} : { httpStatus: page.httpStatus }),
      ...(page.title === undefined ? {} : { title: page.title }),
      ...(page.error === undefined ? {} : { error: page.error }),
      loadTimeMs: page.loadTimeMs,
      linksDiscovered: page.links.length,
      accessibility: {
        audited: state.audited,
        violations: state.violations,
        incomplete: state.incomplete,
        ...(state.error === undefined ? {} : { error: state.error }),
      },
    };
  });

  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0, informational: 0 };
  const byPriority = { P0: 0, P1: 0, P2: 0, P3: 0, P4: 0 };
  for (const finding of findings) {
    bySeverity[finding.severity] += 1;
    byPriority[finding.priority ?? derivePriority(finding.severity, finding.confidence)] += 1;
  }

  const audited = pages.filter((page) => page.accessibility.audited).length;
  const status = crawlPages.some((page) => !pageFailed(page)) ? 'completed' : 'failed';

  const candidate = {
    schemaVersion: 1 as const,
    runId,
    status,
    startedAt: startedAt.toISOString(),
    finishedAt: now().toISOString(),
    baseUrl: redactUrlCredentials(baseUrl),
    viewport: options.viewport,
    browser,
    ...(bundle === undefined || bundle.version === undefined ? {} : { axeCoreVersion: bundle.version }),
    ...(responsive === undefined ? {} : { responsive }),
    ...(visual === undefined ? {} : { visual }),
    ...(compatibility === undefined ? {} : { compatibility }),
    ...(performance === undefined ? {} : { performance }),
    crawl: {
      maxPages: options.crawl.maxPages,
      maxDepth: options.crawl.maxDepth,
      pagesVisited: crawlPages.length,
      pagesFailed,
      limitReached,
    },
    summary: {
      pages: pages.length,
      pagesFailed,
      audited,
      findings: findings.length,
      bySeverity,
      byPriority,
    },
    pages,
    findings,
    evidence,
    warnings,
  };

  const parsed = runReportSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ExecutionError('Internal error: the generated run report is invalid', { cause: parsed.error });
  }

  const reportPath = path.join(runDir, 'report.json');
  const report = await saveRunReport(reportPath, parsed.data);
  await evidenceStore.writeIndex({ runId, entries: report.evidence, now });

  return { report, reportPath };
}

export async function saveRunReport(reportPath: string, report: RunReport): Promise<RunReport> {
  const parsed = runReportSchema.safeParse(report);
  if (!parsed.success) {
    throw new ExecutionError('Internal error: refusing to write an invalid run report', { cause: parsed.error });
  }
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(parsed.data, null, 2)}\n`, 'utf8');
  return parsed.data;
}

export function reportPathForDisplay(projectRoot: string, reportPath: string): string {
  return toPosixRelative(projectRoot, reportPath);
}

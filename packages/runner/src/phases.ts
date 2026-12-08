import { crawlSite, type CrawlPageRecord } from '@uwqa/crawler';
import type { BrowserPage, BrowserProvider, BrowserSession } from '@uwqa/browser';
import type { EvidenceStore } from '@uwqa/evidence';
import type {
  BrowserEngine,
  CompatibilityBrowserResult,
  CompatibilityReport,
  EvidenceRef,
  Finding,
  PerformanceBudgets,
  PerformanceFormFactor,
  PerformanceReport,
  ResponsivePageResult,
  ResponsiveReport,
  Viewport,
  VisualCapture,
  VisualReport,
} from '@uwqa/schemas';
import {
  evaluatePerformanceBudgets,
  mapPerformanceResultToFindings,
  missingBudgetMetrics,
  runLighthouse,
  type LighthouseRunner,
} from '@uwqa/performance';
import {
  mapResponsiveCheckToFindings,
  probeResponsivePage,
  responsiveEvidenceNeeded,
  type ResponsivePageCheck,
} from '@uwqa/responsive';
import {
  comparePngs,
  loadVisualBaseline,
  mapVisualMismatchToFinding,
  sha256Bytes,
  visualBaselineDirectory,
  visualBaselineKey,
} from '@uwqa/visual';
import { mapCompatibilityFailureToFinding } from '@uwqa/compatibility';
import {
  isUwqaError,
  redactUrlCredentials,
  toErrorMessage,
  truncateText,
} from '@uwqa/shared';

const MAX_RESPONSIVE_CHECKS = 10_000;
const MAX_VISUAL_CAPTURES = 2_000;
const MAX_WARNING_DETAIL_CHARS = 200;
const MAX_ERROR_CHARS = 1_000;

export interface PhaseCrawlOptions {
  maxPages: number;
  maxDepth: number;
  pageTimeoutMs: number;
  excludePatterns: readonly string[];
  allowExternalDomains: readonly string[];
}

export interface AuditCollector {
  addWarning(message: string): void;
  addEvidence(ref: EvidenceRef): void;
  addFinding(finding: Finding): void;
}

export interface PhaseContext {
  runId: string;
  projectRoot: string;
  baseUrl: string;
  viewport: Viewport;
  browser: BrowserEngine;
  browserVersion: string;
  crawl: PhaseCrawlOptions;
  pages: readonly CrawlPageRecord[];
  provider: BrowserProvider;
  evidenceStore: EvidenceStore;
  collector: AuditCollector;
  now: () => Date;
  signal?: AbortSignal;
}

export interface ResponsivePassOptions {
  viewports: readonly Viewport[];
  failOnOverflow: boolean;
}

export interface PerformancePassOptions {
  maxPages: number;
  formFactor: PerformanceFormFactor;
  budgets: PerformanceBudgets;
  runner?: LighthouseRunner;
  timeoutMs?: number;
}

export interface VisualPassOptions {
  baselineDir: string;
  viewports: readonly Viewport[];
  threshold: number;
}

export interface CompatibilityPassOptions {
  browsers: readonly BrowserEngine[];
}

function pageFailed(page: CrawlPageRecord): boolean {
  return page.error !== undefined || (page.httpStatus !== undefined && page.httpStatus >= 400);
}

function pageError(page: CrawlPageRecord): string {
  return page.error ?? (page.httpStatus === undefined ? 'Unknown page failure' : `HTTP ${page.httpStatus}`);
}

function loadedPages(context: PhaseContext): { rawUrl: string; url: string }[] {
  const seen = new Set<string>();
  const pages: { rawUrl: string; url: string }[] = [];
  for (const page of context.pages) {
    if (pageFailed(page)) continue;
    const rawUrl = page.finalUrl ?? page.url;
    if (seen.has(rawUrl)) continue;
    seen.add(rawUrl);
    pages.push({ rawUrl, url: redactUrlCredentials(rawUrl) });
  }
  return pages;
}

function sanitizeError(error: unknown, rawUrl: string, redactedUrl: string): string {
  const message = toErrorMessage(error);
  const sanitized = redactedUrl === rawUrl ? message : message.split(rawUrl).join(redactedUrl);
  return truncateText(sanitized, MAX_ERROR_CHARS);
}

function isCapabilityFailure(error: unknown): boolean {
  return isUwqaError(error) && error.code === 'CAPABILITY';
}

function isFatalPhaseError(error: unknown): boolean {
  return (
    isUwqaError(error) &&
    (error.code === 'CANCELLED' || error.code === 'TIMEOUT' || error.code === 'SECURITY')
  );
}

async function closeSession(session: BrowserSession | undefined): Promise<void> {
  if (session !== undefined) await session.close().catch(() => undefined);
}

export async function runResponsivePass(
  context: PhaseContext,
  options: ResponsivePassOptions,
): Promise<ResponsiveReport> {
  const results: ResponsivePageResult[] = [];
  let errors = 0;
  const pages = loadedPages(context);

  for (const viewport of options.viewports) {
    let session: BrowserSession | undefined;
    try {
      session = await context.provider.launch({
        viewport,
        browser: context.browser,
        ...(context.signal === undefined ? {} : { signal: context.signal }),
      });
    } catch (error) {
      if (isFatalPhaseError(error)) throw error;
      errors += 1;
      context.collector.addWarning(
        `Responsive checks could not start at ${viewport.label}: ${truncateText(toErrorMessage(error), MAX_WARNING_DETAIL_CHARS)}`,
      );
      continue;
    }

    try {
      for (const page of pages) {
        if (results.length >= MAX_RESPONSIVE_CHECKS) {
          context.collector.addWarning(
            `Responsive check limit ${MAX_RESPONSIVE_CHECKS} reached; additional checks were not recorded`,
          );
          break;
        }

        let probe: ResponsivePageCheck['probe'];
        let errorMessage: string | undefined;
        let evidenceId: string | undefined;
        let browserPage: BrowserPage | undefined;

        try {
          browserPage = await session.newPage();
          const navigation = await browserPage.goto(page.rawUrl, { timeoutMs: context.crawl.pageTimeoutMs });
          if (navigation.status !== null && navigation.status >= 400) {
            throw new Error(`HTTP ${navigation.status}`);
          }
          probe = await probeResponsivePage(browserPage);
        } catch (error) {
          if (isFatalPhaseError(error)) throw error;
          errors += 1;
          errorMessage = sanitizeError(error, page.rawUrl, page.url);
          context.collector.addWarning(`Responsive check failed for ${page.url}: ${truncateText(errorMessage, MAX_WARNING_DETAIL_CHARS)}`);
        } finally {
          if (browserPage !== undefined) await browserPage.close().catch(() => undefined);
        }

        const check: ResponsivePageCheck = {
          url: page.url,
          viewport,
          ...(probe === undefined ? {} : { probe }),
          ...(errorMessage === undefined ? {} : { error: errorMessage }),
        };

        if (probe !== undefined && responsiveEvidenceNeeded(check, options.failOnOverflow)) {
          try {
            const evidence = await context.evidenceStore.write({
              contents: JSON.stringify(
                {
                  url: page.url,
                  viewport,
                  overflow: probe.horizontalOverflowPx > 1,
                  horizontalOverflowPx: probe.horizontalOverflowPx,
                  viewportMeta: probe.viewportMeta ?? null,
                  offenders: probe.offenders,
                },
                null,
                2,
              ),
              kind: 'json',
              extension: 'json',
              description: `Responsive check for ${page.url} at ${viewport.label}`,
              now: context.now,
            });
            context.collector.addEvidence(evidence);
            evidenceId = evidence.id;
          } catch (error) {
            context.collector.addWarning(
              `Could not write responsive evidence for ${page.url}: ${truncateText(toErrorMessage(error), MAX_WARNING_DETAIL_CHARS)}`,
            );
          }
        }

        results.push({
          url: page.url,
          viewport,
          overflow: probe === undefined ? false : probe.horizontalOverflowPx > 1,
          horizontalOverflowPx: probe?.horizontalOverflowPx ?? 0,
          hasViewportMeta: probe?.hasViewportMeta ?? false,
          ...(probe?.viewportMeta === undefined ? {} : { viewportMeta: probe.viewportMeta }),
          offenders: probe?.offenders ?? [],
          ...(evidenceId === undefined ? {} : { evidenceId }),
          ...(errorMessage === undefined ? {} : { error: errorMessage }),
        });

        const findings = mapResponsiveCheckToFindings(check, {
          evidenceIds: evidenceId === undefined ? [] : [evidenceId],
          failOnOverflow: options.failOnOverflow,
          now: context.now,
        });
        for (const finding of findings) context.collector.addFinding(finding);
      }
    } finally {
      await closeSession(session);
    }
  }

  return {
    status: errors > 0 ? 'partial' : 'completed',
    failOnOverflow: options.failOnOverflow,
    viewports: [...options.viewports],
    pages: results,
    overflowPages: results.filter((result) => result.overflow).length,
  };
}

export async function runPerformancePass(
  context: PhaseContext,
  options: PerformancePassOptions,
): Promise<PerformanceReport> {
  const pages = loadedPages(context).slice(0, options.maxPages);
  const runner = options.runner ?? runLighthouse;
  const results: PerformanceReport['pages'] = [];
  let errors = 0;
  let unavailableReason: string | undefined;
  let lighthouseVersion: string | undefined;

  if (pages.length === 0) {
    context.collector.addWarning('Performance checks had no successfully loaded page to audit');
    return {
      status: 'partial',
      runner: { id: 'lighthouse' },
      formFactor: options.formFactor,
      maxPages: options.maxPages,
      budgets: options.budgets,
      pages: [],
    };
  }

  for (const page of pages) {
    try {
      const rawResult = await runner(page.rawUrl, {
        formFactor: options.formFactor,
        ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
        ...(context.signal === undefined ? {} : { signal: context.signal }),
      });
      const budgets = evaluatePerformanceBudgets(rawResult.scores, rawResult.metrics, options.budgets);
      const result = { ...rawResult, budgets };
      if (result.lighthouseVersion !== undefined) lighthouseVersion = result.lighthouseVersion;

      const missing = missingBudgetMetrics(rawResult.scores, rawResult.metrics, options.budgets);
      if (missing.length > 0) {
        context.collector.addWarning(
          `Lighthouse did not report budgeted metric(s) for ${page.url}: ${missing.join(', ')}`,
        );
      }

      let evidenceId: string | undefined;
      try {
        const evidence = await context.evidenceStore.write({
          contents: JSON.stringify(
            {
              url: page.url,
              finalUrl: result.finalUrl === undefined ? undefined : redactUrlCredentials(result.finalUrl),
              fetchedAt: result.fetchedAt,
              lighthouseVersion: result.lighthouseVersion,
              formFactor: options.formFactor,
              scores: result.scores,
              metrics: result.metrics,
              budgets: result.budgets,
            },
            null,
            2,
          ),
          kind: 'audit-json',
          extension: 'json',
          description: `Lighthouse performance result for ${page.url} (${options.formFactor})`,
          now: context.now,
        });
        context.collector.addEvidence(evidence);
        evidenceId = evidence.id;
      } catch (error) {
        context.collector.addWarning(
          `Could not write Lighthouse evidence for ${page.url}: ${truncateText(toErrorMessage(error), MAX_WARNING_DETAIL_CHARS)}`,
        );
      }

      results.push({
        url: page.url,
        status: 'completed',
        scores: result.scores,
        metrics: result.metrics,
        budgets: result.budgets,
        ...(evidenceId === undefined ? {} : { evidenceId }),
      });

      const findings = mapPerformanceResultToFindings(result, {
        pageUrl: page.url,
        evidenceIds: evidenceId === undefined ? [] : [evidenceId],
        formFactor: options.formFactor,
        now: context.now,
      });
      for (const finding of findings) context.collector.addFinding(finding);
    } catch (error) {
      if (isFatalPhaseError(error)) throw error;
      if (isCapabilityFailure(error)) {
        unavailableReason = truncateText(toErrorMessage(error), MAX_ERROR_CHARS);
        context.collector.addWarning(`Performance checks unavailable: ${truncateText(unavailableReason, MAX_WARNING_DETAIL_CHARS)}`);
        break;
      }
      errors += 1;
      const errorMessage = sanitizeError(error, page.rawUrl, page.url);
      context.collector.addWarning(`Lighthouse failed for ${page.url}: ${truncateText(errorMessage, MAX_WARNING_DETAIL_CHARS)}`);
      results.push({
        url: page.url,
        status: 'error',
        scores: {},
        metrics: {},
        budgets: [],
        error: errorMessage,
      });
    }
  }

  const status: PerformanceReport['status'] =
    unavailableReason !== undefined
      ? results.length === 0
        ? 'unavailable'
        : 'partial'
      : errors > 0
        ? 'partial'
        : 'completed';

  return {
    status,
    runner: { id: 'lighthouse', ...(lighthouseVersion === undefined ? {} : { version: lighthouseVersion }) },
    formFactor: options.formFactor,
    maxPages: options.maxPages,
    budgets: options.budgets,
    pages: results,
    ...(unavailableReason === undefined ? {} : { unavailableReason }),
  };
}

export async function runVisualPass(
  context: PhaseContext,
  options: VisualPassOptions,
): Promise<VisualReport> {
  visualBaselineDirectory(context.projectRoot, options.baselineDir);
  const captures: VisualCapture[] = [];
  let missing = 0;
  let matched = 0;
  let mismatched = 0;
  let errors = 0;
  const pages = loadedPages(context);

  for (const viewport of options.viewports) {
    let session: BrowserSession | undefined;
    try {
      session = await context.provider.launch({
        viewport,
        browser: context.browser,
        ...(context.signal === undefined ? {} : { signal: context.signal }),
      });
    } catch (error) {
      if (isFatalPhaseError(error)) throw error;
      errors += 1;
      context.collector.addWarning(
        `Visual checks could not start at ${viewport.label}: ${truncateText(toErrorMessage(error), MAX_WARNING_DETAIL_CHARS)}`,
      );
      continue;
    }

    try {
      for (const page of pages) {
        if (captures.length >= MAX_VISUAL_CAPTURES) {
          context.collector.addWarning(
            `Visual capture limit ${MAX_VISUAL_CAPTURES} reached; additional captures were not recorded`,
          );
          break;
        }

        const key = visualBaselineKey({ url: page.url, viewport, browser: context.browser });
        let screenshot: Uint8Array | undefined;
        let screenshotError: string | undefined;
        let browserPage: BrowserPage | undefined;

        try {
          browserPage = await session.newPage();
          const navigation = await browserPage.goto(page.rawUrl, { timeoutMs: context.crawl.pageTimeoutMs });
          if (navigation.status !== null && navigation.status >= 400) {
            throw new Error(`HTTP ${navigation.status}`);
          }
          screenshot = await browserPage.screenshot({ fullPage: true });
        } catch (error) {
          if (isFatalPhaseError(error)) throw error;
          screenshotError = sanitizeError(error, page.rawUrl, page.url);
        } finally {
          if (browserPage !== undefined) await browserPage.close().catch(() => undefined);
        }

        let evidenceId: string;
        try {
          if (screenshot === undefined) {
            const evidence = await context.evidenceStore.write({
              contents: JSON.stringify(
                { url: page.url, viewport, browser: context.browser, error: screenshotError ?? 'Screenshot failed' },
                null,
                2,
              ),
              kind: 'json',
              extension: 'json',
              description: `Visual capture failure for ${page.url} at ${viewport.label}`,
              now: context.now,
            });
            context.collector.addEvidence(evidence);
            evidenceId = evidence.id;
          } else {
            const evidence = await context.evidenceStore.write({
              contents: screenshot,
              kind: 'screenshot',
              extension: 'png',
              description: `Visual capture for ${page.url} at ${viewport.label} (${context.browser})`,
              now: context.now,
            });
            context.collector.addEvidence(evidence);
            evidenceId = evidence.id;
          }
        } catch (error) {
          if (isFatalPhaseError(error)) throw error;
          errors += 1;
          context.collector.addWarning(
            `Could not write visual evidence for ${page.url}: ${truncateText(toErrorMessage(error), MAX_WARNING_DETAIL_CHARS)}`,
          );
          continue;
        }

        if (screenshot === undefined) {
          errors += 1;
          captures.push({
            key,
            url: page.url,
            viewport,
            browser: context.browser,
            status: 'error',
            evidenceId,
            ...(screenshotError === undefined ? {} : { error: screenshotError }),
          });
          context.collector.addWarning(`Visual capture failed for ${page.url}: ${truncateText(screenshotError ?? 'unknown error', MAX_WARNING_DETAIL_CHARS)}`);
          continue;
        }

        let baseline;
        try {
          baseline = await loadVisualBaseline(context.projectRoot, options.baselineDir, {
            url: page.url,
            viewport,
            browser: context.browser,
          });
        } catch (error) {
          if (isFatalPhaseError(error)) throw error;
          errors += 1;
          const message = truncateText(toErrorMessage(error), MAX_ERROR_CHARS);
          captures.push({
            key,
            url: page.url,
            viewport,
            browser: context.browser,
            status: 'error',
            evidenceId,
            error: message,
          });
          context.collector.addWarning(`Visual baseline could not be read for ${page.url}: ${truncateText(message, MAX_WARNING_DETAIL_CHARS)}`);
          continue;
        }

        if (baseline === undefined) {
          missing += 1;
          captures.push({
            key,
            url: page.url,
            viewport,
            browser: context.browser,
            status: 'new',
            evidenceId,
          });
          continue;
        }

        if (sha256Bytes(screenshot) === baseline.entry.sha256) {
          matched += 1;
          captures.push({
            key,
            url: page.url,
            viewport,
            browser: context.browser,
            status: 'match',
            evidenceId,
            baselineSha256: baseline.entry.sha256,
            diffPixels: 0,
            diffRatio: 0,
          });
          continue;
        }

        try {
          const comparison = comparePngs(screenshot, baseline.contents, { threshold: options.threshold });
          if (comparison.status === 'match') matched += 1;
          else mismatched += 1;
          const capture: VisualCapture = {
            key,
            url: page.url,
            viewport,
            browser: context.browser,
            status: comparison.status,
            evidenceId,
            baselineSha256: baseline.entry.sha256,
            diffPixels: comparison.diffPixels,
            diffRatio: comparison.diffRatio,
          };
          captures.push(capture);
          const finding = mapVisualMismatchToFinding(capture, { runId: context.runId, now: context.now });
          if (finding !== undefined) context.collector.addFinding(finding);
        } catch (error) {
          if (isFatalPhaseError(error)) throw error;
          errors += 1;
          const message = truncateText(toErrorMessage(error), MAX_ERROR_CHARS);
          captures.push({
            key,
            url: page.url,
            viewport,
            browser: context.browser,
            status: 'unsupported',
            evidenceId,
            baselineSha256: baseline.entry.sha256,
            error: message,
          });
          context.collector.addWarning(`Visual comparison could not run for ${page.url}: ${truncateText(message, MAX_WARNING_DETAIL_CHARS)}`);
        }
      }
    } finally {
      await closeSession(session);
    }
  }

  if (missing > 0) {
    context.collector.addWarning(
      `${missing} visual capture(s) had no approved baseline. Review them and approve explicitly with: uwqa visual approve --from ${context.runId} --confirm`,
    );
  }

  return {
    status: errors > 0 ? 'partial' : 'completed',
    baselineDir: options.baselineDir,
    threshold: options.threshold,
    checked: captures.length,
    matched,
    mismatched,
    missing,
    errors,
    captures,
  };
}

export async function runCompatibilityPass(
  context: PhaseContext,
  options: CompatibilityPassOptions,
): Promise<CompatibilityReport> {
  const browsers: CompatibilityBrowserResult[] = [];

  for (const browser of options.browsers) {
    let session: BrowserSession | undefined;
    let records: readonly CrawlPageRecord[] = [];
    let status: CompatibilityBrowserResult['status'] = 'completed';
    let errorMessage: string | undefined;
    let version: string | undefined;

    if (browser === context.browser) {
      records = context.pages;
      version = context.browserVersion;
      status = records.some((page) => !pageFailed(page)) ? 'completed' : 'failed';
    } else {
      try {
        session = await context.provider.launch({
          viewport: context.viewport,
          browser,
          ...(context.signal === undefined ? {} : { signal: context.signal }),
        });
        version = session.browserVersion;
        const crawlResult = await crawlSite(session, {
          baseUrl: context.baseUrl,
          maxPages: context.crawl.maxPages,
          maxDepth: context.crawl.maxDepth,
          pageTimeoutMs: context.crawl.pageTimeoutMs,
          excludePatterns: context.crawl.excludePatterns,
          allowExternalDomains: context.crawl.allowExternalDomains,
          ...(context.signal === undefined ? {} : { signal: context.signal }),
        });
        records = crawlResult.pages;
        status = records.some((page) => !pageFailed(page)) ? 'completed' : 'failed';
        if (crawlResult.limitReached) {
          context.collector.addWarning(`Compatibility crawl limit reached for ${browser}; not all pages were visited.`);
        }
      } catch (error) {
        if (isFatalPhaseError(error)) throw error;
        status = isCapabilityFailure(error) ? 'unavailable' : 'failed';
        errorMessage = truncateText(toErrorMessage(error), MAX_ERROR_CHARS);
        context.collector.addWarning(
          `Compatibility checks ${status === 'unavailable' ? 'unavailable' : 'failed'} for ${browser}: ${truncateText(errorMessage, MAX_WARNING_DETAIL_CHARS)}`,
        );
      } finally {
        await closeSession(session);
      }
    }

    const pagesFailed = records.filter(pageFailed).length;
    let evidenceId: string | undefined;
    try {
      const evidence = await context.evidenceStore.write({
        contents: JSON.stringify(
          {
            browser,
            status,
            ...(errorMessage === undefined ? {} : { error: errorMessage }),
            pages: records.map((page) => ({
              url: redactUrlCredentials(page.url),
              ...(page.httpStatus === undefined ? {} : { httpStatus: page.httpStatus }),
              ...(page.error === undefined ? {} : { error: page.error }),
            })),
          },
          null,
          2,
        ),
        kind: 'json',
        extension: 'json',
        description: `Compatibility crawl summary for ${browser}`,
        now: context.now,
      });
      context.collector.addEvidence(evidence);
      evidenceId = evidence.id;
    } catch (error) {
      context.collector.addWarning(
        `Could not write compatibility evidence for ${browser}: ${truncateText(toErrorMessage(error), MAX_WARNING_DETAIL_CHARS)}`,
      );
    }

    if (status !== 'unavailable') {
      for (const page of records) {
        if (!pageFailed(page)) continue;
        const rawUrl = page.finalUrl ?? page.url;
        const finding = mapCompatibilityFailureToFinding({
          browser,
          pageUrl: redactUrlCredentials(rawUrl),
          error: pageError(page),
          ...(evidenceId === undefined ? {} : { evidenceIds: [evidenceId] }),
          now: context.now,
        });
        context.collector.addFinding(finding);
      }
    }

    browsers.push({
      name: browser,
      ...(version === undefined ? {} : { version }),
      status,
      pagesVisited: records.length,
      pagesFailed,
      ...(errorMessage === undefined ? {} : { error: errorMessage }),
    });
  }

  const anyUnavailable = browsers.some((browser) => browser.status === 'unavailable');
  const allUnavailable = browsers.every((browser) => browser.status === 'unavailable');
  const anyFailed = browsers.some((browser) => browser.status === 'failed');
  return {
    status: allUnavailable ? 'unavailable' : anyUnavailable || anyFailed ? 'partial' : 'completed',
    browsers,
  };
}

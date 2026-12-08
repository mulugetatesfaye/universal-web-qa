import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { CapabilityError, ExecutionError, runWithTimeout, toErrorMessage } from '@uwqa/shared';
import type { LighthouseMetrics, LighthouseResult, LighthouseRunOptions, LighthouseScores } from './types.js';

const require = createRequire(import.meta.url);

interface ChromeLauncher {
  launch(options: Record<string, unknown>): Promise<{ port: number; kill(): Promise<void> }>;
}

interface LighthouseModule {
  default?: unknown;
}

type LighthouseFunction = (
  url: string,
  flags: Record<string, unknown>,
  config?: Record<string, unknown>,
) => Promise<{ lhr?: unknown } | undefined>;

function isMissingDependency(error: unknown): boolean {
  const message = toErrorMessage(error).toLowerCase();
  return (
    message.includes('cannot find package') ||
    message.includes('cannot find module') ||
    message.includes('err_module_not_found')
  );
}

function isMissingChrome(error: unknown): boolean {
  const message = toErrorMessage(error).toLowerCase();
  return (
    message.includes('no chrome installations found') ||
    message.includes('chrome not found') ||
    message.includes('could not find chrome')
  );
}

async function loadChromeLauncher(lighthouseEntry: string): Promise<ChromeLauncher> {
  const lighthouseRequire = createRequire(lighthouseEntry);
  let entry: string;
  try {
    entry = lighthouseRequire.resolve('chrome-launcher');
  } catch (error) {
    throw new CapabilityError(
      'Lighthouse is installed but chrome-launcher is not resolvable. Install the optional performance dependencies with: pnpm add -D lighthouse chrome-launcher',
      { cause: error },
    );
  }

  const loaded = (await import(pathToFileURL(entry).href)) as {
    launch?: ChromeLauncher['launch'];
    default?: { launch?: ChromeLauncher['launch'] };
  };
  const launch = loaded.launch ?? loaded.default?.launch;
  if (launch === undefined) {
    throw new CapabilityError('chrome-launcher did not expose a launch function');
  }
  return { launch };
}

function resolveLighthouse(loaded: unknown): LighthouseFunction {
  const candidate =
    typeof loaded === 'function'
      ? loaded
      : typeof (loaded as LighthouseModule).default === 'function'
        ? (loaded as LighthouseModule).default
        : undefined;
  if (typeof candidate !== 'function') {
    throw new CapabilityError('The installed lighthouse package did not expose a runnable API');
  }
  return candidate as LighthouseFunction;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function scoreFrom(categories: Record<string, unknown>, id: string): number | undefined {
  const category = categories[id];
  if (typeof category !== 'object' || category === null) return undefined;
  const score = finiteNumber((category as { score?: unknown }).score);
  return score === undefined ? undefined : Math.round(score * 100);
}

function auditValue(audits: Record<string, unknown>, id: string): number | undefined {
  const audit = audits[id];
  if (typeof audit !== 'object' || audit === null) return undefined;
  return finiteNumber((audit as { numericValue?: unknown }).numericValue);
}

export function normalizeLighthouseResult(raw: unknown): LighthouseResult {
  if (typeof raw !== 'object' || raw === null) {
    throw new ExecutionError('Lighthouse returned an unexpected result');
  }
  const lhr = raw as {
    finalDisplayedUrl?: unknown;
    fetchTime?: unknown;
    lighthouseVersion?: unknown;
    categories?: unknown;
    audits?: unknown;
  };
  if (typeof lhr.categories !== 'object' || lhr.categories === null) {
    throw new ExecutionError('Lighthouse result did not include categories');
  }
  if (typeof lhr.audits !== 'object' || lhr.audits === null) {
    throw new ExecutionError('Lighthouse result did not include audits');
  }

  const categories = lhr.categories as Record<string, unknown>;
  const audits = lhr.audits as Record<string, unknown>;
  const scores: LighthouseScores = {};
  const performance = scoreFrom(categories, 'performance');
  const accessibility = scoreFrom(categories, 'accessibility');
  const bestPractices = scoreFrom(categories, 'best-practices');
  const seo = scoreFrom(categories, 'seo');
  if (performance !== undefined) scores.performance = performance;
  if (accessibility !== undefined) scores.accessibility = accessibility;
  if (bestPractices !== undefined) scores.bestPractices = bestPractices;
  if (seo !== undefined) scores.seo = seo;

  const metrics: LighthouseMetrics = {};
  const lcpMs = auditValue(audits, 'largest-contentful-paint');
  const cls = auditValue(audits, 'cumulative-layout-shift');
  const tbtMs = auditValue(audits, 'total-blocking-time');
  const fcpMs = auditValue(audits, 'first-contentful-paint');
  const speedIndexMs = auditValue(audits, 'speed-index');
  const totalBytes = auditValue(audits, 'total-byte-weight');
  if (lcpMs !== undefined) metrics.lcpMs = Math.round(lcpMs);
  if (cls !== undefined) metrics.cls = cls;
  if (tbtMs !== undefined) metrics.tbtMs = Math.round(tbtMs);
  if (fcpMs !== undefined) metrics.fcpMs = Math.round(fcpMs);
  if (speedIndexMs !== undefined) metrics.speedIndexMs = Math.round(speedIndexMs);
  if (totalBytes !== undefined) metrics.totalBytes = Math.round(totalBytes);

  return {
    ...(typeof lhr.finalDisplayedUrl === 'string' ? { finalUrl: lhr.finalDisplayedUrl } : {}),
    ...(typeof lhr.fetchTime === 'string' ? { fetchedAt: lhr.fetchTime } : {}),
    ...(typeof lhr.lighthouseVersion === 'string' ? { lighthouseVersion: lhr.lighthouseVersion } : {}),
    scores,
    metrics,
    raw: lhr,
  };
}

export async function runLighthouse(url: string, options: LighthouseRunOptions): Promise<LighthouseResult> {
  let lighthouseEntry: string;
  try {
    lighthouseEntry = require.resolve('lighthouse');
  } catch (error) {
    throw new CapabilityError(
      'Lighthouse is not installed. Install the optional performance dependencies with: pnpm add -D lighthouse chrome-launcher',
      { cause: error },
    );
  }

  const chromeLauncher = await loadChromeLauncher(lighthouseEntry);
  let lighthouse: LighthouseFunction;
  try {
    lighthouse = resolveLighthouse(await import(pathToFileURL(lighthouseEntry).href));
  } catch (error) {
    if (error instanceof CapabilityError) throw error;
    if (isMissingDependency(error)) {
      throw new CapabilityError('Unable to load lighthouse. Install it with: pnpm add -D lighthouse chrome-launcher', {
        cause: error,
      });
    }
    throw new ExecutionError(`Unable to load Lighthouse: ${toErrorMessage(error)}`, { cause: error });
  }

  return runWithTimeout(
    async () => {
      let chrome: { port: number; kill(): Promise<void> } | undefined;
      try {
        try {
          chrome = await chromeLauncher.launch({
            chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu'],
          });
        } catch (error) {
          if (isMissingChrome(error)) {
            throw new CapabilityError(
              'Lighthouse could not find a Chrome or Chromium installation. Install Chrome or set CHROME_PATH.',
              { cause: error },
            );
          }
          throw new ExecutionError(`Unable to launch Chrome for Lighthouse: ${toErrorMessage(error)}`, {
            cause: error,
          });
        }

        const flags: Record<string, unknown> = {
          port: chrome.port,
          output: 'json',
          logLevel: 'error',
          onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
          maxWaitForLoad: 45_000,
        };
        const config =
          options.formFactor === 'desktop'
            ? {
                extends: 'lighthouse:default',
                settings: {
                  formFactor: 'desktop',
                  screenEmulation: {
                    mobile: false,
                    width: 1_350,
                    height: 940,
                    deviceScaleFactor: 1,
                    disabled: false,
                  },
                  throttling: {
                    rttMs: 40,
                    throughputKbps: 10_240,
                    cpuSlowdownMultiplier: 1,
                    requestLatencyMs: 0,
                    downloadThroughputKbps: 0,
                    uploadThroughputKbps: 0,
                  },
                },
              }
            : undefined;

        let result: { lhr?: unknown } | undefined;
        try {
          result = await lighthouse(url, flags, config);
        } catch (error) {
          throw new ExecutionError(`Lighthouse failed for ${url}: ${toErrorMessage(error)}`, { cause: error });
        }
        if (result?.lhr === undefined) {
          throw new ExecutionError(`Lighthouse returned no report for ${url}`);
        }
        return normalizeLighthouseResult(result.lhr);
      } finally {
        if (chrome !== undefined) await chrome.kill().catch(() => undefined);
      }
    },
    { timeoutMs: options.timeoutMs, label: 'Lighthouse audit', ...(options.signal === undefined ? {} : { signal: options.signal }) },
  );
}

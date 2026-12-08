import type { BrowserPage, BrowserSession } from '@uwqa/browser';
import {
  redactUrlCredentials,
  throwIfAborted,
  toErrorMessage,
  truncateText,
  UsageError,
} from '@uwqa/shared';
import {
  compileExcludeMatcher,
  extractAnchorHrefs,
  isAllowedCrawlUrl,
  MAX_PAGE_LINKS,
  normalizeCrawlUrl,
} from './url.js';

export interface CrawlPageRecord {
  url: string;
  finalUrl?: string;
  depth: number;
  httpStatus?: number;
  title?: string;
  headers?: Readonly<Record<string, string>>;
  links: string[];
  loadTimeMs: number;
  error?: string;
}

export interface CrawlOptions {
  baseUrl: string;
  maxPages: number;
  maxDepth: number;
  pageTimeoutMs: number;
  excludePatterns?: readonly string[];
  allowExternalDomains?: readonly string[];
  signal?: AbortSignal;
  onPage?: (page: CrawlPageRecord, browserPage: BrowserPage) => Promise<void> | void;
}

export interface CrawlResult {
  baseUrl: string;
  pages: CrawlPageRecord[];
  limitReached: boolean;
}

const MAX_ERROR_CHARS = 1_000;
const MAX_TITLE_CHARS = 512;

interface QueueEntry {
  url: string;
  depth: number;
}

function assertInteger(value: number, name: string, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new UsageError(`${name} must be an integer between ${min} and ${max}`);
  }
}

function sanitizePageError(error: unknown, pageUrl: string): string {
  const message = toErrorMessage(error);
  const redactedUrl = redactUrlCredentials(pageUrl);
  const sanitized = redactedUrl === pageUrl ? message : message.split(pageUrl).join(redactedUrl);
  return truncateText(sanitized, MAX_ERROR_CHARS);
}

function collectLinks(
  hrefs: readonly string[],
  base: URL,
  allowExternalDomains: readonly string[],
  isExcluded: (url: string) => boolean,
): string[] {
  const unique = new Set<string>();
  for (const href of hrefs) {
    const normalized = normalizeCrawlUrl(href);
    if (normalized === undefined) continue;

    let parsed: URL;
    try {
      parsed = new URL(normalized);
    } catch {
      continue;
    }
    if (!isAllowedCrawlUrl(parsed, base, allowExternalDomains)) continue;
    if (isExcluded(normalized)) continue;

    unique.add(normalized);
    if (unique.size >= MAX_PAGE_LINKS) break;
  }
  return [...unique].sort();
}

export async function crawlSite(session: BrowserSession, options: CrawlOptions): Promise<CrawlResult> {
  assertInteger(options.maxPages, 'maxPages', 1, 10_000);
  assertInteger(options.maxDepth, 'maxDepth', 0, 20);
  assertInteger(options.pageTimeoutMs, 'pageTimeoutMs', 1_000, 120_000);

  const baseNormalized = normalizeCrawlUrl(options.baseUrl);
  if (baseNormalized === undefined) {
    throw new UsageError('baseUrl must be an absolute http(s) URL without credentials');
  }
  const base = new URL(baseNormalized);
  const allowExternalDomains = options.allowExternalDomains ?? [];
  const isExcluded = compileExcludeMatcher(options.excludePatterns ?? []);

  const queue: QueueEntry[] = [{ url: baseNormalized, depth: 0 }];
  const visited = new Set<string>([baseNormalized]);
  const pages: CrawlPageRecord[] = [];
  let limitReached = false;

  while (queue.length > 0) {
    if (pages.length >= options.maxPages) {
      limitReached = true;
      break;
    }

    throwIfAborted(options.signal, 'Crawl cancelled');

    const current = queue.shift();
    if (current === undefined) break;

    const record: CrawlPageRecord = {
      url: current.url,
      depth: current.depth,
      links: [],
      loadTimeMs: 0,
    };
    const startedAt = performance.now();
    let browserPage: BrowserPage | undefined;

    try {
      browserPage = await session.newPage();
      const navigation = await browserPage.goto(current.url, { timeoutMs: options.pageTimeoutMs });
      if (navigation.status !== null) {
        record.httpStatus = navigation.status;
        if (navigation.status >= 400) record.error = `HTTP ${navigation.status}`;
      }
      if (navigation.headers !== undefined) record.headers = navigation.headers;

      const finalNormalized = normalizeCrawlUrl(navigation.url);
      if (finalNormalized !== undefined && finalNormalized !== current.url) {
        record.finalUrl = finalNormalized;
        visited.add(finalNormalized);
      }
      const effectiveUrl = finalNormalized === undefined ? new URL(current.url) : new URL(finalNormalized);

      if (!isAllowedCrawlUrl(effectiveUrl, base, allowExternalDomains)) {
        record.error ??= 'Redirected outside the allowed crawl scope';
      } else {
        try {
          const title = (await browserPage.title()).trim();
          if (title.length > 0) record.title = truncateText(title, MAX_TITLE_CHARS);
        } catch (error) {
          record.error ??= `Unable to read page title: ${sanitizePageError(error, current.url)}`;
        }

        try {
          const hrefs = await extractAnchorHrefs(browserPage);
          record.links = collectLinks(hrefs, base, allowExternalDomains, isExcluded);
        } catch (error) {
          record.error ??= `Unable to extract links: ${sanitizePageError(error, current.url)}`;
        }

        if ((record.httpStatus ?? 200) < 400 && options.onPage !== undefined) {
          await options.onPage(record, browserPage);
        }
      }
    } catch (error) {
      record.error = sanitizePageError(error, current.url);
    } finally {
      record.loadTimeMs = Math.round(performance.now() - startedAt);
      if (browserPage !== undefined) {
        await browserPage.close().catch(() => undefined);
      }
    }

    if (record.error !== undefined) record.error = truncateText(record.error, MAX_ERROR_CHARS);
    pages.push(record);

    if (current.depth >= options.maxDepth) continue;

    for (const link of record.links) {
      if (visited.has(link)) continue;
      const remaining = options.maxPages - pages.length - queue.length;
      if (remaining <= 0) {
        limitReached = true;
        break;
      }
      visited.add(link);
      queue.push({ url: link, depth: current.depth + 1 });
    }
  }

  return { baseUrl: baseNormalized, pages, limitReached };
}

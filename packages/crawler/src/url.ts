import type { BrowserPage } from '@uwqa/browser';

export const MAX_CRAWL_URL_LENGTH = 2048;
export const MAX_PAGE_LINKS = 500;

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

export function normalizeCrawlUrl(raw: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return undefined;
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return undefined;
  if (parsed.username !== '' || parsed.password !== '') return undefined;

  parsed.hash = '';
  parsed.searchParams.sort();
  const href = parsed.href;
  return href.length <= MAX_CRAWL_URL_LENGTH ? href : undefined;
}

export function isAllowedCrawlUrl(
  candidate: URL,
  base: URL,
  allowExternalDomains: readonly string[],
): boolean {
  if (!ALLOWED_PROTOCOLS.has(candidate.protocol)) return false;
  if (candidate.username !== '' || candidate.password !== '') return false;
  if (candidate.origin === base.origin) return true;
  const hostname = candidate.hostname.toLowerCase();
  return allowExternalDomains.some((domain) => domain.trim().toLowerCase() === hostname);
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`);
}

export type ExcludeMatcher = (absoluteUrl: string) => boolean;

export function compileExcludeMatcher(patterns: readonly string[]): ExcludeMatcher {
  if (patterns.length === 0) return () => false;
  const matchers = patterns.filter((pattern) => pattern.trim().length > 0).map(globToRegExp);
  if (matchers.length === 0) return () => false;

  return (absoluteUrl: string): boolean => {
    let pathname = absoluteUrl;
    let hostAndPath = absoluteUrl;
    try {
      const parsed = new URL(absoluteUrl);
      pathname = parsed.pathname;
      hostAndPath = `${parsed.hostname}${parsed.pathname}`;
    } catch {
      // Keep the whole string as the match target.
    }
    return matchers.some(
      (matcher) => matcher.test(absoluteUrl) || matcher.test(pathname) || matcher.test(hostAndPath),
    );
  };
}

export async function extractAnchorHrefs(page: BrowserPage): Promise<string[]> {
  return page.evaluate(() => {
    const scope = globalThis as unknown as {
      document: { querySelectorAll(selector: string): Iterable<{ href?: string | null }> };
    };
    return Array.from(scope.document.querySelectorAll('a[href]'), (anchor) => anchor.href ?? '');
  });
}

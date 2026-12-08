import { describe, expect, it } from 'vitest';
import {
  compileExcludeMatcher,
  crawlSite,
  isAllowedCrawlUrl,
  normalizeCrawlUrl,
} from '@uwqa/crawler';
import { FakeBrowserProvider } from '../../../tests/helpers/fake-browser.js';

const BASE = 'http://site.test/';

describe('crawl URL handling', () => {
  it('normalizes fragments and query order and rejects unsupported URLs', () => {
    expect(normalizeCrawlUrl('http://site.test/a#section')).toBe('http://site.test/a');
    expect(normalizeCrawlUrl('http://site.test/a?b=2&a=1')).toBe('http://site.test/a?a=1&b=2');
    expect(normalizeCrawlUrl('ftp://site.test/a')).toBeUndefined();
    expect(normalizeCrawlUrl('http://user:pass@site.test/a')).toBeUndefined();
    expect(normalizeCrawlUrl('not a url')).toBeUndefined();
  });

  it('only allows the base origin, explicitly allowed domains, and safe protocols', () => {
    const base = new URL(BASE);
    expect(isAllowedCrawlUrl(new URL('http://site.test/about'), base, [])).toBe(true);
    expect(isAllowedCrawlUrl(new URL('http://other.test/about'), base, [])).toBe(false);
    expect(isAllowedCrawlUrl(new URL('http://other.test/about'), base, ['other.test'])).toBe(true);
    expect(isAllowedCrawlUrl(new URL('ftp://site.test/about'), base, [])).toBe(false);
  });

  it('matches wildcard exclusions against URLs, paths, and host/path', () => {
    const matcher = compileExcludeMatcher(['*/admin/*', 'http://site.test/private']);
    expect(matcher('http://site.test/admin/users')).toBe(true);
    expect(matcher('http://site.test/private')).toBe(true);
    expect(matcher('http://site.test/public')).toBe(false);
  });
});

describe('crawlSite', () => {
  it('crawls same-origin links breadth-first and closes every page', async () => {
    const provider = new FakeBrowserProvider({
      pages: {
        [BASE]: {
          title: 'Home',
          links: ['/about', '/about#team', '/skip', 'http://external.test/x', 'mailto:test@example.test'],
        },
        'http://site.test/about': { title: 'About', links: [] },
      },
    });

    const session = await provider.launch({ viewport: { label: 'test', width: 800, height: 600 } });
    const visited: string[] = [];
    const result = await crawlSite(session, {
      baseUrl: BASE,
      maxPages: 5,
      maxDepth: 2,
      pageTimeoutMs: 5_000,
      excludePatterns: ['*/skip'],
      onPage: (page, browserPage) => {
        visited.push(page.url);
        expect(browserPage.url()).toBe(page.url);
      },
    });

    expect(result.pages.map((page) => page.url)).toEqual([BASE, 'http://site.test/about']);
    expect(result.pages[0]?.links).toEqual(['http://site.test/about']);
    expect(result.pages[1]?.depth).toBe(1);
    expect(result.limitReached).toBe(false);
    expect(visited).toEqual([BASE, 'http://site.test/about']);
    expect(provider.opened.every((page) => page.closed)).toBe(true);
  });

  it('respects allowed external domains and maximum depth', async () => {
    const provider = new FakeBrowserProvider({
      pages: {
        [BASE]: { links: ['http://external.test/page'] },
        'http://external.test/page': { links: [] },
      },
    });
    const session = await provider.launch({ viewport: { label: 'test', width: 800, height: 600 } });

    const shallow = await crawlSite(session, {
      baseUrl: BASE,
      maxPages: 5,
      maxDepth: 0,
      pageTimeoutMs: 5_000,
    });
    expect(shallow.pages.map((page) => page.url)).toEqual([BASE]);

    const allowed = await crawlSite(session, {
      baseUrl: BASE,
      maxPages: 5,
      maxDepth: 1,
      pageTimeoutMs: 5_000,
      allowExternalDomains: ['external.test'],
    });
    expect(allowed.pages.map((page) => page.url)).toEqual([BASE, 'http://external.test/page']);
  });

  it('stops at maxPages and reports the limit', async () => {
    const provider = new FakeBrowserProvider({
      pages: {
        [BASE]: { links: ['/a', '/b'] },
        'http://site.test/a': { links: [] },
        'http://site.test/b': { links: [] },
      },
    });
    const session = await provider.launch({ viewport: { label: 'test', width: 800, height: 600 } });
    const result = await crawlSite(session, {
      baseUrl: BASE,
      maxPages: 1,
      maxDepth: 2,
      pageTimeoutMs: 5_000,
    });
    expect(result.pages).toHaveLength(1);
    expect(result.limitReached).toBe(true);
  });

  it('records navigation failures and HTTP errors without aborting the crawl', async () => {
    const provider = new FakeBrowserProvider({
      pages: {
        [BASE]: { links: ['/missing', '/broken'] },
        'http://site.test/missing': { status: 404, links: [] },
        'http://site.test/broken': { navigationError: 'net::ERR_CONNECTION_RESET', links: [] },
      },
    });
    const session = await provider.launch({ viewport: { label: 'test', width: 800, height: 600 } });
    const audited: string[] = [];
    const result = await crawlSite(session, {
      baseUrl: BASE,
      maxPages: 5,
      maxDepth: 1,
      pageTimeoutMs: 5_000,
      onPage: (page) => {
        audited.push(page.url);
      },
    });

    const missing = result.pages.find((page) => page.url === 'http://site.test/missing');
    const broken = result.pages.find((page) => page.url === 'http://site.test/broken');
    expect(missing?.httpStatus).toBe(404);
    expect(missing?.error).toBe('HTTP 404');
    expect(broken?.error).toContain('ERR_CONNECTION_RESET');
    expect(audited).toEqual([BASE]);
    expect(provider.opened.every((page) => page.closed)).toBe(true);
  });

  it('does not follow redirects outside the allowed scope', async () => {
    const provider = new FakeBrowserProvider({
      pages: {
        [BASE]: { redirectTo: 'http://evil.test/landing', links: ['/ignored'] },
      },
    });
    const session = await provider.launch({ viewport: { label: 'test', width: 800, height: 600 } });
    const audited: string[] = [];
    const result = await crawlSite(session, {
      baseUrl: BASE,
      maxPages: 5,
      maxDepth: 2,
      pageTimeoutMs: 5_000,
      onPage: (page) => {
        audited.push(page.url);
      },
    });

    expect(result.pages[0]?.error).toBe('Redirected outside the allowed crawl scope');
    expect(result.pages[0]?.links).toEqual([]);
    expect(audited).toEqual([]);
  });

  it('rejects invalid limits and honors cancellation before starting', async () => {
    const provider = new FakeBrowserProvider();
    const session = await provider.launch({ viewport: { label: 'test', width: 800, height: 600 } });

    await expect(
      crawlSite(session, { baseUrl: BASE, maxPages: 0, maxDepth: 1, pageTimeoutMs: 5_000 }),
    ).rejects.toMatchObject({ code: 'USAGE' });

    const controller = new AbortController();
    controller.abort();
    await expect(
      crawlSite(session, {
        baseUrl: BASE,
        maxPages: 5,
        maxDepth: 1,
        pageTimeoutMs: 5_000,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});

import { describe, expect, it, vi } from 'vitest';
import { createPlaywrightBrowserProvider } from '@uwqa/browser';

interface RecordedCalls {
  launch?: Record<string, unknown>;
  context?: Record<string, unknown>;
}

function createFakePlaywrightModule(calls: RecordedCalls) {
  let currentUrl = 'about:blank';
  const page = {
    url: () => currentUrl,
    goto: vi.fn(async (url: string) => {
      currentUrl = url;
      return { status: () => 201 };
    }),
    title: vi.fn(async () => 'Title'),
    evaluate: vi.fn(async (fnOrExpression: unknown, arg?: unknown) =>
      typeof fnOrExpression === 'function'
        ? (fnOrExpression as (value: unknown) => unknown)(arg)
        : 'injected',
    ),
    screenshot: vi.fn(async () => new Uint8Array([1, 2, 3])),
    close: vi.fn(async () => undefined),
  };
  const context = {
    newPage: vi.fn(async () => page),
    close: vi.fn(async () => undefined),
  };
  const browser = {
    version: () => '1.65.2',
    newContext: vi.fn(async (options: Record<string, unknown>) => {
      calls.context = options;
      return context;
    }),
    close: vi.fn(async () => undefined),
  };
  const module = {
    chromium: {
      launch: vi.fn(async (options: Record<string, unknown>) => {
        calls.launch = options;
        return browser;
      }),
    },
  };
  return { module, page, context, browser };
}

describe('Playwright browser provider', () => {
  it('launches headless Chromium and wraps page operations', async () => {
    const calls: RecordedCalls = {};
    const fake = createFakePlaywrightModule(calls);
    const provider = createPlaywrightBrowserProvider({ loader: async () => fake.module });

    const session = await provider.launch({ viewport: { label: 'test', width: 800, height: 600 } });
    expect(session.browserName).toBe('chromium');
    expect(session.browserVersion).toBe('1.65.2');
    expect(calls.launch).toMatchObject({ headless: true });
    expect(calls.context).toMatchObject({ viewport: { width: 800, height: 600 } });
    expect(calls.context).not.toHaveProperty('bypassCSP');

    const page = await session.newPage();
    const navigation = await page.goto('https://example.test/start', { timeoutMs: 5_000 });
    expect(navigation).toEqual({ status: 201, url: 'https://example.test/start' });
    expect(await page.title()).toBe('Title');
    expect(await page.evaluate((value: number) => value + 1, 1)).toBe(2);

    await page.injectScript('window.__uwqa = true');
    expect(fake.page.evaluate).toHaveBeenCalledWith('window.__uwqa = true');
    expect(await page.screenshot()).toEqual(new Uint8Array([1, 2, 3]));

    await page.close();
    expect(fake.page.close).toHaveBeenCalledTimes(1);

    await session.close();
    expect(fake.context.close).toHaveBeenCalledTimes(1);
    expect(fake.browser.close).toHaveBeenCalledTimes(1);
    await session.close();
    expect(fake.context.close).toHaveBeenCalledTimes(1);

    await expect(session.newPage()).rejects.toMatchObject({ code: 'EXECUTION' });
  });

  it('reports a capability error when Playwright is not installed', async () => {
    const provider = createPlaywrightBrowserProvider({
      loader: async () => {
        throw new Error("Cannot find package 'playwright' imported from somewhere");
      },
    });
    await expect(
      provider.launch({ viewport: { label: 'test', width: 800, height: 600 } }),
    ).rejects.toMatchObject({ code: 'CAPABILITY' });
  });

  it('reports a capability error when Chromium is not installed', async () => {
    const provider = createPlaywrightBrowserProvider({
      loader: async () => ({
        chromium: {
          launch: async () => {
            throw new Error("browserType.launch: Executable doesn't exist at C:/fake/chrome.exe");
          },
        },
      }),
    });
    await expect(
      provider.launch({ viewport: { label: 'test', width: 800, height: 600 } }),
    ).rejects.toMatchObject({ code: 'CAPABILITY' });
  });

  it('maps other launch failures to execution errors and honors cancellation', async () => {
    const failing = createPlaywrightBrowserProvider({
      loader: async () => ({
        chromium: {
          launch: async () => {
            throw new Error('sandbox exploded');
          },
        },
      }),
    });
    await expect(
      failing.launch({ viewport: { label: 'test', width: 800, height: 600 } }),
    ).rejects.toMatchObject({ code: 'EXECUTION' });

    const controller = new AbortController();
    controller.abort();
    const provider = createPlaywrightBrowserProvider({ loader: async () => ({}) });
    await expect(
      provider.launch({ viewport: { label: 'test', width: 800, height: 600 }, signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});

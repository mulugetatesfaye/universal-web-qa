import {
  CapabilityError,
  ExecutionError,
  isUwqaError,
  throwIfAborted,
  toErrorMessage,
} from '@uwqa/shared';
import type {
  BrowserPage,
  BrowserProvider,
  BrowserSession,
  LaunchOptions,
  NavigateOptions,
  ScreenshotOptions,
} from './types.js';

interface PwResponse {
  status(): number;
  headers(): Record<string, string>;
}

interface PwPage {
  url(): string;
  goto(url: string, options: { timeout: number; waitUntil: 'domcontentloaded' }): Promise<PwResponse | null>;
  title(): Promise<string>;
  evaluate(expressionOrFunction: unknown, arg?: unknown): Promise<unknown>;
  screenshot(options?: Record<string, unknown>): Promise<Uint8Array>;
  close(options?: Record<string, unknown>): Promise<void>;
}

interface PwContext {
  newPage(): Promise<PwPage>;
  close(): Promise<void>;
}

interface PwBrowser {
  version(): string;
  newContext(options: Record<string, unknown>): Promise<PwContext>;
  close(): Promise<void>;
}

interface PwLauncher {
  launch(options?: Record<string, unknown>): Promise<PwBrowser>;
}

interface PwModule {
  chromium: PwLauncher;
  firefox: PwLauncher;
  webkit: PwLauncher;
}

export type PlaywrightLoader = () => Promise<unknown>;

export interface PlaywrightProviderOptions {
  loader?: PlaywrightLoader;
}

const DEFAULT_LAUNCH_TIMEOUT_MS = 30_000;

function isMissingDependencyError(error: unknown): boolean {
  const message = toErrorMessage(error).toLowerCase();
  return (
    message.includes('cannot find package') ||
    message.includes('cannot find module') ||
    message.includes('err_module_not_found')
  );
}

function isMissingBrowserError(error: unknown): boolean {
  const message = toErrorMessage(error).toLowerCase();
  return (
    message.includes("executable doesn't exist") ||
    message.includes('please run the following command') ||
    message.includes('missing dependencies to run browsers')
  );
}

function wrapPage(page: PwPage): BrowserPage {
  return {
    url: () => page.url(),

    async goto(url: string, options: NavigateOptions) {
      const response = await page.goto(url, {
        timeout: options.timeoutMs,
        waitUntil: 'domcontentloaded',
      });
      if (response === null) return { status: null, url: page.url() };
      let headers: Record<string, string> | undefined;
      try {
        headers = response.headers();
      } catch {
        // Header access is best-effort; the page itself still loaded.
      }
      return { status: response.status(), url: page.url(), ...(headers === undefined ? {} : { headers }) };
    },

    title: () => page.title(),

    async evaluate<R, A = void>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> {
      const result = arg === undefined ? await page.evaluate(fn) : await page.evaluate(fn, arg);
      return result as R;
    },

    async injectScript(source: string): Promise<void> {
      await page.evaluate(source);
    },

    async screenshot(options?: ScreenshotOptions): Promise<Uint8Array> {
      return page.screenshot({ type: 'png', fullPage: options?.fullPage ?? false });
    },

    async close(): Promise<void> {
      await page.close();
    },
  };
}

export function createPlaywrightBrowserProvider(options: PlaywrightProviderOptions = {}): BrowserProvider {
  const loader = options.loader ?? (async () => import('playwright'));

  return {
    id: 'playwright',

    async launch(launchOptions: LaunchOptions): Promise<BrowserSession> {
      throwIfAborted(launchOptions.signal, 'Browser launch cancelled');

      let playwright: PwModule;
      try {
        playwright = (await loader()) as PwModule;
      } catch (error) {
        if (isMissingDependencyError(error)) {
          throw new CapabilityError(
            'Playwright is not installed. Install it with: pnpm add -D playwright && pnpm exec playwright install chromium firefox webkit',
            { cause: error },
          );
        }
        throw new ExecutionError(`Unable to load Playwright: ${toErrorMessage(error)}`, { cause: error });
      }

      const engine = launchOptions.browser ?? 'chromium';
      const launcher = playwright[engine];
      if (launcher === undefined) {
        throw new CapabilityError(`Playwright does not expose the "${engine}" browser engine`);
      }

      let browser: PwBrowser;
      try {
        browser = await launcher.launch({
          headless: true,
          timeout: launchOptions.timeoutMs ?? DEFAULT_LAUNCH_TIMEOUT_MS,
        });
      } catch (error) {
        if (isMissingBrowserError(error)) {
          throw new CapabilityError(
            `Playwright is installed but its ${engine} browser is not. Run: pnpm exec playwright install ${engine}`,
            { cause: error },
          );
        }
        throw new ExecutionError(`Unable to launch ${engine}: ${toErrorMessage(error)}`, { cause: error });
      }

      let context: PwContext;
      try {
        throwIfAborted(launchOptions.signal, 'Browser launch cancelled');
        context = await browser.newContext({
          viewport: { width: launchOptions.viewport.width, height: launchOptions.viewport.height },
        });
      } catch (error) {
        await browser.close().catch(() => undefined);
        if (isUwqaError(error)) throw error;
        throw new ExecutionError(`Unable to create a browser context: ${toErrorMessage(error)}`, { cause: error });
      }

      let closed = false;
      return {
        browserName: engine,
        browserVersion: browser.version(),

        async newPage(): Promise<BrowserPage> {
          if (closed) throw new ExecutionError('Browser session is already closed');
          return wrapPage(await context.newPage());
        },

        async close(): Promise<void> {
          if (closed) return;
          closed = true;
          await context.close().catch(() => undefined);
          await browser.close().catch(() => undefined);
        },
      };
    },
  };
}

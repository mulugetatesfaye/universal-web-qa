import type { AxeCoreBundle } from '@uwqa/accessibility';
import type {
  BrowserPage,
  BrowserProvider,
  BrowserSession,
  LaunchOptions,
} from '@uwqa/browser';

export interface FakePageBehavior {
  status?: number;
  title?: string;
  links?: readonly string[];
  redirectTo?: string;
  navigationError?: string;
  axeResults?: unknown;
  axeError?: string;
  screenshotError?: string;
}

export interface FakeSiteOptions {
  pages?: Record<string, FakePageBehavior>;
  defaultBehavior?: FakePageBehavior;
}

const EMPTY_AXE_RESULTS = { violations: [], incomplete: [] };

export const FAKE_AXE_BUNDLE: AxeCoreBundle = { source: '/* fake axe-core source */', version: '4.14.1' };

export function axeViolationResult(
  pageUrl: string,
  overrides: Partial<{ impact: string | null; id: string; help: string }> = {},
): unknown {
  return {
    url: pageUrl,
    testEngine: { name: 'axe-core', version: '4.14.1' },
    violations: [
      {
        id: overrides.id ?? 'image-alt',
        impact: overrides.impact === undefined ? 'critical' : overrides.impact,
        tags: ['wcag2a', 'wcag111'],
        description: 'Ensures <img> elements have alternate text or a role of none or presentation',
        help: overrides.help ?? 'Images must have alternate text',
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/image-alt',
        nodes: [
          {
            target: ['img.hero'],
            html: '<img class="hero" src="hero.png">',
            failureSummary: 'Fix any of the following: Element does not have an alt attribute',
          },
        ],
      },
    ],
    incomplete: [],
  };
}

export class FakePage implements BrowserPage {
  closed = false;
  injected = false;
  screenshotCalls = 0;
  private currentUrl = 'about:blank';

  constructor(private readonly behaviorFor: (url: string) => FakePageBehavior) {}

  private get behavior(): FakePageBehavior {
    return this.behaviorFor(this.currentUrl);
  }

  url(): string {
    return this.currentUrl;
  }

  async goto(url: string): Promise<{ status: number | null; url: string }> {
    this.currentUrl = url;
    const behavior = this.behaviorFor(url);
    if (behavior.navigationError !== undefined) throw new Error(behavior.navigationError);
    const finalUrl = behavior.redirectTo ?? url;
    this.currentUrl = finalUrl;
    return { status: behavior.status ?? 200, url: finalUrl };
  }

  async title(): Promise<string> {
    return this.behavior.title ?? 'Fake page';
  }

  async evaluate<R, A = void>(_fn: (arg: A) => R | Promise<R>, _arg?: A): Promise<R> {
    const behavior = this.behavior;
    if (this.injected) {
      if (behavior.axeError !== undefined) throw new Error(behavior.axeError);
      return (behavior.axeResults ?? EMPTY_AXE_RESULTS) as R;
    }
    const links = (behavior.links ?? []).map((link) => {
      try {
        return new URL(link, this.currentUrl).href;
      } catch {
        return link;
      }
    });
    return links as unknown as R;
  }

  async injectScript(): Promise<void> {
    this.injected = true;
  }

  async screenshot(): Promise<Uint8Array> {
    this.screenshotCalls += 1;
    if (this.behavior.screenshotError !== undefined) throw new Error(this.behavior.screenshotError);
    return new Uint8Array([137, 80, 78, 71]);
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

export class FakeBrowserProvider implements BrowserProvider {
  readonly id = 'fake-playwright';
  readonly opened: FakePage[] = [];
  launchOptions: LaunchOptions | undefined;
  closed = false;

  constructor(private readonly options: FakeSiteOptions = {}) {}

  async launch(options: LaunchOptions): Promise<BrowserSession> {
    this.launchOptions = options;
    let closed = false;
    return {
      browserName: 'fake-chromium',
      browserVersion: '1.0.0',
      newPage: async () => {
        if (closed) throw new Error('Fake browser session is closed');
        const page = new FakePage((url) => this.behaviorFor(url));
        this.opened.push(page);
        return page;
      },
      close: async () => {
        closed = true;
        this.closed = true;
      },
    };
  }

  private behaviorFor(url: string): FakePageBehavior {
    return this.options.pages?.[url] ?? this.options.defaultBehavior ?? {};
  }
}

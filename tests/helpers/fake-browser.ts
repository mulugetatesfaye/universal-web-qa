import type { AxeCoreBundle } from '@uwqa/accessibility';
import type {
  BrowserPage,
  BrowserProvider,
  BrowserSession,
  LaunchOptions,
} from '@uwqa/browser';
import { CapabilityError } from '@uwqa/shared';

export interface FakeResponsiveBehavior {
  viewportWidth?: number;
  scrollWidth?: number;
  viewportMeta?: string | null;
  offenders?: readonly { selector: string; overflowPx: number }[];
}

export interface FakePageBehavior {
  status?: number;
  title?: string;
  links?: readonly string[];
  redirectTo?: string;
  navigationError?: string;
  headers?: Readonly<Record<string, string>>;
  axeResults?: unknown;
  axeError?: string;
  screenshotError?: string;
  screenshotBytes?: Uint8Array;
  responsive?: FakeResponsiveBehavior;
  security?: unknown;
}

export interface FakeSiteOptions {
  pages?: Record<string, FakePageBehavior>;
  defaultBehavior?: FakePageBehavior;
  failBrowsers?: readonly string[];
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

  async goto(url: string): Promise<{ status: number | null; url: string; headers?: Readonly<Record<string, string>> }> {
    this.currentUrl = url;
    const behavior = this.behaviorFor(url);
    if (behavior.navigationError !== undefined) throw new Error(behavior.navigationError);
    const finalUrl = behavior.redirectTo ?? url;
    this.currentUrl = finalUrl;
    return {
      status: behavior.status ?? 200,
      url: finalUrl,
      ...(behavior.headers === undefined ? {} : { headers: behavior.headers }),
    };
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
    if (typeof _arg === 'object' && _arg !== null && 'mixedContent' in _arg) {
      return (
        behavior.security ?? { metaCsp: false, mixedContent: [], forms: [] }
      ) as unknown as R;
    }
    if (typeof _arg === 'number' && behavior.responsive !== undefined) {
      const viewportWidth = behavior.responsive.viewportWidth ?? 1024;
      return {
        viewportWidth,
        scrollWidth: behavior.responsive.scrollWidth ?? viewportWidth,
        viewportMeta:
          behavior.responsive.viewportMeta === undefined
            ? 'width=device-width, initial-scale=1'
            : behavior.responsive.viewportMeta,
        offenders: behavior.responsive.offenders ?? [],
      } as unknown as R;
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
    return this.behavior.screenshotBytes ?? new Uint8Array([137, 80, 78, 71]);
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

export class FakeBrowserProvider implements BrowserProvider {
  readonly id = 'fake-playwright';
  readonly opened: FakePage[] = [];
  readonly launchOptionsList: LaunchOptions[] = [];
  launchOptions: LaunchOptions | undefined;
  closed = false;

  constructor(private readonly options: FakeSiteOptions = {}) {}

  async launch(options: LaunchOptions): Promise<BrowserSession> {
    this.launchOptions = options;
    this.launchOptionsList.push(options);
    const engine = options.browser ?? 'chromium';
    if (this.options.failBrowsers?.includes(engine) === true) {
      throw new CapabilityError(`Fake browser engine ${engine} is unavailable`);
    }
    let closed = false;
    return {
      browserName: `fake-${engine}`,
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

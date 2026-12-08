import type { BrowserEngine, Viewport } from '@uwqa/schemas';

export interface NavigationResult {
  status: number | null;
  url: string;
  headers?: Readonly<Record<string, string>>;
}

export interface NavigateOptions {
  timeoutMs: number;
}

export interface ScreenshotOptions {
  fullPage?: boolean;
}

export interface BrowserPage {
  url(): string;
  goto(url: string, options: NavigateOptions): Promise<NavigationResult>;
  title(): Promise<string>;
  evaluate<R, A = void>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>;
  injectScript(source: string): Promise<void>;
  screenshot(options?: ScreenshotOptions): Promise<Uint8Array>;
  close(): Promise<void>;
}

export interface BrowserSession {
  readonly browserName: string;
  readonly browserVersion: string;
  newPage(): Promise<BrowserPage>;
  close(): Promise<void>;
}

export interface LaunchOptions {
  viewport: Viewport;
  browser?: BrowserEngine;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface BrowserProvider {
  readonly id: string;
  launch(options: LaunchOptions): Promise<BrowserSession>;
}

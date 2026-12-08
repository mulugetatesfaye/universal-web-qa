import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AxeCoreBundle } from '@uwqa/accessibility';
import type { BrowserProvider } from '@uwqa/browser';
import type { LighthouseResult } from '@uwqa/performance';
import { FakeBrowserProvider } from '../../../tests/helpers/fake-browser.js';
import { solidPng } from '../../../tests/helpers/png.js';
import { runCli } from '../src/cli.js';
import { createStringIo } from '../src/io.js';

const tempDirs: string[] = [];
const SITE = 'http://site.test/';

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-cli-phase4-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

async function run(
  args: readonly string[],
  options: {
    cwd: string;
    browserProvider?: BrowserProvider;
    axeBundle?: AxeCoreBundle;
    lighthouseRunner?: (url: string, runOptions: { formFactor: string }) => Promise<LighthouseResult>;
  },
): Promise<RunResult> {
  const io = createStringIo();
  const code = await runCli(args, {
    io,
    cwd: options.cwd,
    env: {},
    browserProvider: options.browserProvider,
    axeBundle: options.axeBundle,
    lighthouseRunner: options.lighthouseRunner,
  });
  return { code, stdout: io.stdout, stderr: io.stderr };
}

async function writeConfig(dir: string, overrides: Record<string, unknown>): Promise<void> {
  await writeFile(
    path.join(dir, 'uwqa.config.json'),
    JSON.stringify({
      version: 1,
      project: { root: '.', baseUrl: SITE },
      crawl: { maxPages: 1, maxDepth: 0 },
      viewports: [
        { label: 'mobile-360', width: 360, height: 800 },
        { label: 'desktop-1280', width: 1280, height: 800 },
      ],
      reporting: { outputDir: 'reports' },
      ...overrides,
    }),
    'utf8',
  );
}

function visualConfig(): Record<string, unknown> {
  return {
    modules: ['ui'],
    visual: {
      enabled: true,
      baselineDir: '.uwqa/visual-baselines',
      viewports: ['desktop-1280'],
      threshold: 0,
    },
  };
}

describe('uwqa run Phase 4 modules', () => {
  it('runs visual checks, requires --confirm to approve, then matches the approved baseline', async () => {
    const dir = await tempDir();
    await writeConfig(dir, visualConfig());
    const screenshot = solidPng(3, 3, [12, 34, 56, 255]);
    const provider = new FakeBrowserProvider({ pages: { [SITE]: { links: [], screenshotBytes: screenshot } } });

    const firstRun = await run(['run', '--format', 'json'], { cwd: dir, browserProvider: provider });
    expect(firstRun.code).toBe(0);
    const firstReport = (
      JSON.parse(firstRun.stdout) as {
        report: { visual?: { checked: number; missing: number; matched: number }; warnings: string[] };
      }
    ).report;
    expect(firstReport.visual).toMatchObject({ checked: 1, missing: 1, matched: 0 });
    expect(firstReport.warnings.some((warning) => warning.includes('uwqa visual approve'))).toBe(true);
    expect(existsSync(path.join(dir, '.uwqa', 'visual-baselines', 'manifest.json'))).toBe(false);

    const refused = await run(['visual', 'approve', '--latest'], { cwd: dir });
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain('--confirm');
    expect(existsSync(path.join(dir, '.uwqa', 'visual-baselines', 'manifest.json'))).toBe(false);

    const approved = await run(['visual', 'approve', '--latest', '--confirm'], { cwd: dir });
    expect(approved.code).toBe(0);
    expect(approved.stdout).toContain('Approved 1 visual baseline(s)');
    const manifest = JSON.parse(
      await readFile(path.join(dir, '.uwqa', 'visual-baselines', 'manifest.json'), 'utf8'),
    ) as { entries: Array<{ browser: string; viewport: { label: string } }> };
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]?.browser).toBe('chromium');
    expect(manifest.entries[0]?.viewport.label).toBe('desktop-1280');

    const secondRun = await run(['run', '--format', 'json'], { cwd: dir, browserProvider: provider });
    expect(secondRun.code).toBe(0);
    const secondReport = (
      JSON.parse(secondRun.stdout) as {
        report: { visual?: { checked: number; matched: number; mismatched: number; missing: number } };
      }
    ).report;
    expect(secondReport.visual).toMatchObject({ checked: 1, matched: 1, mismatched: 0, missing: 0 });
  });

  it('runs responsive checks and compatibility with CLI overrides', async () => {
    const dir = await tempDir();
    await writeConfig(dir, {
      modules: ['responsive', 'compatibility'],
      responsive: { enabled: true, failOnOverflow: true },
      compatibility: { enabled: true, browsers: ['chromium'] },
    });
    const provider = new FakeBrowserProvider({
      pages: {
        [SITE]: {
          links: [],
          responsive: {
            viewportWidth: 360,
            scrollWidth: 420,
            viewportMeta: null,
            offenders: [{ selector: 'div.wide', overflowPx: 60 }],
          },
        },
      },
    });

    const result = await run(
      ['run', '--format', 'json', '--viewports', 'mobile-360,desktop-1280', '--browsers', 'chromium'],
      { cwd: dir, browserProvider: provider },
    );

    expect(result.code).toBe(0);
    const report = (
      JSON.parse(result.stdout) as {
        report: {
          responsive?: { viewports: Array<{ label: string }>; pages: unknown[]; overflowPages: number };
          compatibility?: { status: string; browsers: Array<{ name: string; status: string }> };
          findings: Array<{ category: string }>;
        };
      }
    ).report;
    expect(report.responsive?.viewports.map((viewport) => viewport.label)).toEqual(['mobile-360', 'desktop-1280']);
    expect(report.responsive?.pages).toHaveLength(2);
    expect(report.responsive?.overflowPages).toBe(2);
    expect(report.compatibility).toEqual({
      status: 'completed',
      browsers: [expect.objectContaining({ name: 'chromium', status: 'completed' })],
    });
    expect(report.findings.filter((finding) => finding.category === 'responsive')).toHaveLength(3);
  });

  it('evaluates performance budgets through an injected Lighthouse runner', async () => {
    const dir = await tempDir();
    await writeConfig(dir, {
      modules: ['performance'],
      performance: {
        enabled: true,
        maxPages: 1,
        formFactor: 'mobile',
        budgets: { performanceScore: 90 },
      },
    });
    const provider = new FakeBrowserProvider({ pages: { [SITE]: { links: [] } } });
    const lighthouseRunner = async (): Promise<LighthouseResult> => ({
      lighthouseVersion: '12.0.0',
      scores: { performance: 40 },
      metrics: {},
      raw: {},
    });

    const result = await run(['run', '--format', 'json'], { cwd: dir, browserProvider: provider, lighthouseRunner });
    expect(result.code).toBe(0);
    const report = (
      JSON.parse(result.stdout) as {
        report: {
          performance?: { status: string; runner: { version?: string }; pages: Array<{ budgets: unknown[] }> };
          findings: Array<{ category: string }>;
        };
      }
    ).report;
    expect(report.performance?.status).toBe('completed');
    expect(report.performance?.runner.version).toBe('12.0.0');
    expect(report.performance?.pages[0]?.budgets).toHaveLength(1);
    expect(report.findings.some((finding) => finding.category === 'performance')).toBe(true);
  });

  it('rejects unknown browser engines and flags with no executable module', async () => {
    const dir = await tempDir();
    await writeConfig(dir, {
      modules: ['compatibility'],
      compatibility: { enabled: true, browsers: ['chromium'] },
    });

    const badBrowser = await run(['run', '--browsers', 'netscape'], {
      cwd: dir,
      browserProvider: new FakeBrowserProvider(),
    });
    expect(badBrowser.code).toBe(2);
    expect(badBrowser.stderr).toContain('accepts only chromium, firefox, and webkit');

    await writeConfig(dir, {
      modules: ['responsive'],
      responsive: { enabled: false },
    });
    const none = await run(['run'], { cwd: dir, browserProvider: new FakeBrowserProvider() });
    expect(none.code).toBe(2);
    expect(none.stderr).toContain('No executable audit modules are enabled');
  });
});

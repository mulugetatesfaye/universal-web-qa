import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AxeCoreBundle } from '@uwqa/accessibility';
import type { BrowserProvider } from '@uwqa/browser';
import type { ToolProbeContext } from '@uwqa/providers';
import {
  FAKE_AXE_BUNDLE,
  FakeBrowserProvider,
  axeViolationResult,
} from '../../../tests/helpers/fake-browser.js';
import { runCli } from '../src/cli.js';
import { createStringIo } from '../src/io.js';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-cli-'));
  tempDirs.push(dir);
  return dir;
}

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

async function run(
  args: readonly string[],
  options: {
    cwd: string;
    probes?: ToolProbeContext;
    env?: NodeJS.ProcessEnv;
    browserProvider?: BrowserProvider;
    axeBundle?: AxeCoreBundle;
  },
): Promise<RunResult> {
  const io = createStringIo();
  const code = await runCli(args, {
    io,
    cwd: options.cwd,
    env: options.env ?? {},
    probes: options.probes,
    browserProvider: options.browserProvider,
    axeBundle: options.axeBundle,
  });
  return { code, stdout: io.stdout, stderr: io.stderr };
}

async function writeScanConfig(dir: string, overrides: Record<string, unknown> = {}): Promise<void> {
  const config = {
    version: 1,
    project: { root: '.', baseUrl: 'http://site.test/' },
    modules: ['accessibility'],
    crawl: { maxPages: 2, maxDepth: 1 },
    reporting: { outputDir: 'reports' },
    ...overrides,
  };
  await writeFile(path.join(dir, 'uwqa.config.json'), JSON.stringify(config), 'utf8');
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('uwqa init', () => {
  it('creates a configuration file and refuses to overwrite without --yes', async () => {
    const dir = await tempDir();

    const first = await run(['init'], { cwd: dir });
    expect(first.code).toBe(0);
    const target = path.join(dir, 'uwqa.config.json');
    expect(existsSync(target)).toBe(true);

    const config = JSON.parse(await readFile(target, 'utf8')) as { version: number; viewports: unknown[] };
    expect(config.version).toBe(1);
    expect(config.viewports.length).toBeGreaterThan(0);

    const second = await run(['init'], { cwd: dir });
    expect(second.code).toBe(2);
    expect(second.stderr).toContain('Refusing to overwrite');

    const third = await run(['init', '--yes'], { cwd: dir });
    expect(third.code).toBe(0);
  });

  it('prints the configuration with --dry-run without writing', async () => {
    const dir = await tempDir();
    const result = await run(['init', '--dry-run'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('"version": 1');
    expect(existsSync(path.join(dir, 'uwqa.config.json'))).toBe(false);
  });

  it('fails cleanly when the project directory does not exist', async () => {
    const dir = await tempDir();
    const result = await run(['init', '--project', 'does-not-exist'], { cwd: dir });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('not found');
  });
});

describe('uwqa config', () => {
  it('prints the merged configuration and redacts URL credentials', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'uwqa.config.json'),
      JSON.stringify({
        version: 1,
        project: { root: '.', baseUrl: 'https://user:pass@example.test/path' },
        logging: { level: 'warn' },
      }),
      'utf8',
    );

    const result = await run(['config', '--format', 'json'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stdout).not.toContain('user:pass');
    expect(result.stdout).not.toContain('pass@example');

    const envelope = JSON.parse(result.stdout) as {
      sourcePath: string;
      config: { logging: { level: string }; viewports: unknown[]; project: { baseUrl?: string } };
    };
    expect(envelope.sourcePath).toContain('uwqa.config.json');
    expect(envelope.config.logging.level).toBe('warn');
    expect(envelope.config.viewports.length).toBe(6);
    expect(envelope.config.project.baseUrl).toBe('https://example.test/path');
  });
});

describe('uwqa tools', () => {
  const probes: ToolProbeContext = {
    probeModule: async () => ({ found: true, version: '9.9.9' }),
    probeCommand: async () => ({ found: false }),
  };

  it('reports tool status as JSON using injected probes', async () => {
    const dir = await tempDir();
    const result = await run(['tools', '--format', 'json'], { cwd: dir, probes });
    expect(result.code).toBe(0);

    const statuses = JSON.parse(result.stdout) as Array<{
      id: string;
      status: string;
      available: boolean;
      version?: string;
    }>;
    expect(statuses.length).toBeGreaterThan(5);

    const playwright = statuses.find((status) => status.id === 'playwright');
    expect(playwright?.available).toBe(true);
    expect(playwright?.version).toBe('9.9.9');

    const zap = statuses.find((status) => status.id === 'zap');
    expect(zap?.status).toBe('missing');
  });

  it('renders a text table with an availability summary', async () => {
    const dir = await tempDir();
    const result = await run(['tools', '--only', 'playwright'], { cwd: dir, probes });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('playwright');
    expect(result.stdout).toContain('available');
  });

  it('rejects unknown tool ids', async () => {
    const dir = await tempDir();
    const result = await run(['tools', '--only', 'nope'], { cwd: dir, probes });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Unknown tool id');
  });
});

describe('uwqa scan', () => {
  function providerWithViolation(): FakeBrowserProvider {
    return new FakeBrowserProvider({
      pages: {
        'http://site.test/': {
          title: 'Home',
          links: ['/about'],
          axeResults: axeViolationResult('http://site.test/'),
        },
        'http://site.test/about': { title: 'About', links: [], axeResults: { violations: [], incomplete: [] } },
      },
    });
  }

  it('writes a validated JSON report and prints it', async () => {
    const dir = await tempDir();
    await writeScanConfig(dir);
    const provider = providerWithViolation();

    const result = await run(['scan', '--format', 'json'], {
      cwd: dir,
      browserProvider: provider,
      axeBundle: FAKE_AXE_BUNDLE,
    });

    expect(result.code).toBe(0);
    const report = JSON.parse(result.stdout) as {
      schemaVersion: number;
      status: string;
      summary: { pages: number; findings: number };
      evidence: unknown[];
    };
    expect(report.schemaVersion).toBe(1);
    expect(report.status).toBe('completed');
    expect(report.summary).toMatchObject({ pages: 2, findings: 1 });
    expect(report.evidence.length).toBeGreaterThan(0);

    const runsDir = path.join(dir, 'reports', 'runs');
    expect(existsSync(runsDir)).toBe(true);
  });

  it('prints a readable summary with findings and the report path', async () => {
    const dir = await tempDir();
    await writeScanConfig(dir);

    const result = await run(['scan'], {
      cwd: dir,
      browserProvider: providerWithViolation(),
      axeBundle: FAKE_AXE_BUNDLE,
    });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Run: run_');
    expect(result.stdout).toContain('Findings: 1');
    expect(result.stdout).toContain('Images must have alternate text');
    expect(result.stdout).toContain('Report: reports/runs/');
  });

  it('runs passive security checks when the security module is enabled', async () => {
    const dir = await tempDir();
    await writeScanConfig(dir, {
      modules: ['security'],
      security: { detectTools: false },
    });
    const provider = new FakeBrowserProvider({
      pages: {
        'http://site.test/': {
          title: 'Home',
          links: [],
          headers: { 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff' },
        },
      },
    });

    const result = await run(['run', '--format', 'json'], { cwd: dir, browserProvider: provider });
    expect(result.code, result.stderr).toBe(0);

    const { report } = JSON.parse(result.stdout) as {
      report: {
        security?: {
          status: string;
          scanMode: string;
          activeScanning: string;
          checked: number;
          integrations: unknown[];
          pages: { url: string; headers: { contentSecurityPolicy: string } }[];
        };
      };
    };
    expect(report.security).toMatchObject({
      status: 'completed',
      scanMode: 'passive',
      activeScanning: 'not-run',
      checked: 1,
      integrations: [],
    });
    expect(report.security?.pages[0]).toMatchObject({
      url: 'http://site.test/',
      headers: { contentSecurityPolicy: 'missing' },
    });
  });

  it('requires a base URL, a known viewport, and the accessibility module', async () => {
    const dir = await tempDir();
    await writeScanConfig(dir, { project: { root: '.' } });
    const noBaseUrl = await run(['scan'], { cwd: dir, axeBundle: FAKE_AXE_BUNDLE });
    expect(noBaseUrl.code).toBe(2);
    expect(noBaseUrl.stderr).toContain('No base URL configured');

    await writeScanConfig(dir);
    const badViewport = await run(['scan', '--viewport', 'watch'], { cwd: dir, axeBundle: FAKE_AXE_BUNDLE });
    expect(badViewport.code).toBe(2);
    expect(badViewport.stderr).toContain('Unknown viewport');

    await writeScanConfig(dir, { modules: ['seo'] });
    const disabled = await run(['scan'], { cwd: dir, axeBundle: FAKE_AXE_BUNDLE });
    expect(disabled.code).toBe(2);
    expect(disabled.stderr).toContain('accessibility module is disabled');
  });

  it('rejects credentialed base URLs', async () => {
    const dir = await tempDir();
    await writeScanConfig(dir);
    const result = await run(['scan', '--base-url', 'http://user:pass@site.test/'], {
      cwd: dir,
      axeBundle: FAKE_AXE_BUNDLE,
    });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('must not contain credentials');
  });

  it('exits with an execution error when no page can be loaded', async () => {
    const dir = await tempDir();
    await writeScanConfig(dir);
    const provider = new FakeBrowserProvider({
      pages: { 'http://site.test/': { navigationError: 'ERR_CONNECTION_REFUSED' } },
    });

    const result = await run(['scan'], { cwd: dir, browserProvider: provider, axeBundle: FAKE_AXE_BUNDLE });

    expect(result.code).toBe(3);
    expect(result.stdout).toContain('Status: failed');
    expect(result.stderr).toContain('Scan failed');
    expect(result.stderr).toContain('Report: reports/runs/');
  });
});

describe('CLI conventions', () => {
  it('shows help and exits successfully', async () => {
    const dir = await tempDir();
    const result = await run(['--help'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Usage: uwqa');
    expect(result.stdout).toContain('inspect');
  });

  it('rejects unknown commands with a configuration exit code', async () => {
    const dir = await tempDir();
    const result = await run(['bogus'], { cwd: dir });
    expect(result.code).toBe(2);
  });

  it('rejects invalid output formats', async () => {
    const dir = await tempDir();
    const result = await run(['inspect', '--format', 'yaml'], { cwd: dir });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('--format must be');
  });
});

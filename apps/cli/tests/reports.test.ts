import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AxeCoreBundle } from '@uwqa/accessibility';
import type { BrowserProvider } from '@uwqa/browser';
import type { Finding, FindingStore, RunReport } from '@uwqa/schemas';
import {
  FAKE_AXE_BUNDLE,
  FakeBrowserProvider,
  axeViolationResult,
} from '../../../tests/helpers/fake-browser.js';
import { runCli } from '../src/cli.js';
import { createStringIo } from '../src/io.js';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-cli-reports-'));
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
  options: { cwd: string; browserProvider?: BrowserProvider; axeBundle?: AxeCoreBundle },
): Promise<RunResult> {
  const io = createStringIo();
  const code = await runCli(args, {
    io,
    cwd: options.cwd,
    env: {},
    ...(options.browserProvider === undefined ? {} : { browserProvider: options.browserProvider }),
    axeBundle: options.axeBundle ?? FAKE_AXE_BUNDLE,
  });
  return { code, stdout: io.stdout, stderr: io.stderr };
}

async function writeConfig(dir: string, formats: readonly string[] = ['json', 'markdown', 'html']): Promise<void> {
  await writeFile(
    path.join(dir, 'uwqa.config.json'),
    JSON.stringify({
      version: 1,
      project: { root: '.', baseUrl: 'http://site.test/' },
      modules: ['accessibility'],
      crawl: { maxPages: 2, maxDepth: 1 },
      reporting: { outputDir: 'reports', formats },
    }),
    'utf8',
  );
}

function providerWithViolation(): FakeBrowserProvider {
  return new FakeBrowserProvider({
    pages: {
      'http://site.test/': {
        title: 'Home <script>alert(1)</script>',
        links: ['/about'],
        axeResults: axeViolationResult('http://site.test/'),
      },
      'http://site.test/about': { title: 'About', links: [], axeResults: { violations: [], incomplete: [] } },
    },
  });
}

function runIdFrom(stdout: string): string {
  const match = /^Run: (run_[A-Za-z0-9_]+)$/m.exec(stdout);
  if (match?.[1] === undefined) throw new Error(`Could not find run id in output: ${stdout}`);
  return match[1];
}

async function readReport(dir: string, runId: string): Promise<RunReport> {
  return JSON.parse(await readFile(path.join(dir, 'reports', 'runs', runId, 'report.json'), 'utf8')) as RunReport;
}

async function readStore(dir: string): Promise<FindingStore> {
  return JSON.parse(await readFile(path.join(dir, 'reports', 'findings.json'), 'utf8')) as FindingStore;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('uwqa run', () => {
  it('audits, reconciles findings, writes the evidence index, and renders configured reports', async () => {
    const dir = await tempDir();
    await writeConfig(dir);

    const result = await run(['run'], { cwd: dir, browserProvider: providerWithViolation() });
    expect(result.code, result.stderr).toBe(0);
    const runId = runIdFrom(result.stdout);
    expect(result.stdout).toContain('Lifecycle: 1 active');
    expect(result.stdout).toContain('Finding store: reports/findings.json');
    expect(result.stdout).toContain('report.md');
    expect(result.stdout).toContain('report.html');

    const runDir = path.join(dir, 'reports', 'runs', runId);
    expect(existsSync(path.join(runDir, 'report.json'))).toBe(true);
    expect(existsSync(path.join(runDir, 'report.md'))).toBe(true);
    expect(existsSync(path.join(runDir, 'report.html'))).toBe(true);
    expect(existsSync(path.join(runDir, 'evidence', 'index.json'))).toBe(true);

    const report = await readReport(dir, runId);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]).toMatchObject({ status: 'open', priority: 'P0' });
    expect(report.summary.byPriority).toEqual({ P0: 1, P1: 0, P2: 0, P3: 0, P4: 0 });

    const store = await readStore(dir);
    expect(store.findings).toHaveLength(1);
    expect(store.findings[0]).toMatchObject({ occurrences: 1 });
    expect(store.findings[0]?.finding.status).toBe('open');

    const index = JSON.parse(await readFile(path.join(runDir, 'evidence', 'index.json'), 'utf8')) as {
      entries: unknown[];
    };
    expect(index.entries.length).toBe(report.evidence.length);

    const html = await readFile(path.join(runDir, 'report.html'), 'utf8');
    expect(html).toContain('<!doctype html>');
    expect(html).not.toContain('<script>');
    const markdown = await readFile(path.join(runDir, 'report.md'), 'utf8');
    expect(markdown).toContain('## Dashboard');
    expect(markdown).toContain('## Evidence');
  });

  it('supports JSON console output and a report-format override', async () => {
    const dir = await tempDir();
    await writeConfig(dir);

    const result = await run(['run', '--format', 'json', '--report-formats', 'markdown'], {
      cwd: dir,
      browserProvider: providerWithViolation(),
    });
    expect(result.code, result.stderr).toBe(0);
    const envelope = JSON.parse(result.stdout) as {
      report: RunReport;
      lifecycle: { active: number };
      findingStore: string;
      artifacts: { format: string; path: string }[];
    };
    expect(envelope.report.runId).toMatch(/^run_/);
    expect(envelope.lifecycle.active).toBe(1);
    expect(envelope.findingStore).toBe('reports/findings.json');
    expect(envelope.artifacts.map((artifact) => artifact.format)).toEqual(['json', 'markdown']);
    expect(existsSync(path.join(dir, 'reports', 'runs', envelope.report.runId, 'report.md'))).toBe(true);
    expect(existsSync(path.join(dir, 'reports', 'runs', envelope.report.runId, 'report.html'))).toBe(false);
  });

  it('persists lifecycle status across runs and reopens regressions', async () => {
    const dir = await tempDir();
    await writeConfig(dir);

    const first = await run(['run'], { cwd: dir, browserProvider: providerWithViolation() });
    expect(first.code, first.stderr).toBe(0);
    const firstRunId = runIdFrom(first.stdout);
    const findingId = (await readReport(dir, firstRunId)).findings[0]?.id ?? '';
    expect(findingId).not.toBe('');

    const update = await run(['findings', 'update', findingId, '--status', 'confirmed', '--note', 'Reproduced'], {
      cwd: dir,
    });
    expect(update.code, update.stderr).toBe(0);
    expect(update.stdout).toContain('Updated');
    expect(update.stdout).toContain('confirmed');

    const second = await run(['run'], { cwd: dir, browserProvider: providerWithViolation() });
    expect(second.code, second.stderr).toBe(0);
    const secondRunId = runIdFrom(second.stdout);
    const secondReport = await readReport(dir, secondRunId);
    expect(secondReport.findings[0]?.status).toBe('confirmed');
    expect((await readStore(dir)).findings[0]).toMatchObject({ occurrences: 2 });
    expect((await readStore(dir)).findings[0]?.finding.status).toBe('confirmed');

    expect((await run(['findings', 'update', findingId, '--status', 'fixed', '--note', 'Added alt'], { cwd: dir })).code).toBe(0);
    expect((await run(['findings', 'update', findingId, '--status', 'verified', '--note', 'Re-checked'], { cwd: dir })).code).toBe(0);

    const third = await run(['run'], { cwd: dir, browserProvider: providerWithViolation() });
    expect(third.code, third.stderr).toBe(0);
    const thirdRunId = runIdFrom(third.stdout);
    const thirdReport = await readReport(dir, thirdRunId);
    expect(thirdReport.findings[0]?.status).toBe('open');
    const store = await readStore(dir);
    expect(store.findings[0]).toMatchObject({ occurrences: 3 });
    expect(store.findings[0]?.history.at(-1)).toMatchObject({ action: 'reopened', from: 'verified', to: 'open' });
  });

  it('exits with an execution error when no page can be audited, but still writes artifacts', async () => {
    const dir = await tempDir();
    await writeConfig(dir);
    const provider = new FakeBrowserProvider({
      pages: { 'http://site.test/': { navigationError: 'ERR_CONNECTION_REFUSED' } },
    });

    const result = await run(['run'], { cwd: dir, browserProvider: provider });
    expect(result.code).toBe(3);
    expect(result.stderr).toContain('Run failed');
    const runs = await readdir(path.join(dir, 'reports', 'runs'));
    expect(runs).toHaveLength(1);
    expect(existsSync(path.join(dir, 'reports', 'runs', runs[0] ?? '', 'report.md'))).toBe(true);
  });
});

describe('uwqa report', () => {
  it('renders the latest run, guards explicit outputs, and supports stdout', async () => {
    const dir = await tempDir();
    await writeConfig(dir);
    const runResult = await run(['run'], { cwd: dir, browserProvider: providerWithViolation() });
    expect(runResult.code, runResult.stderr).toBe(0);
    const runId = runIdFrom(runResult.stdout);

    const markdown = await run(['report', '--format', 'markdown', '--stdout'], { cwd: dir });
    expect(markdown.code, markdown.stderr).toBe(0);
    expect(markdown.stdout).toContain('# Universal Web QA Report');
    expect(markdown.stdout).toContain('Images must have alternate text');

    const explicit = await run(['report', runId, '--format', 'html', '--output', 'out/report.html'], { cwd: dir });
    expect(explicit.code, explicit.stderr).toBe(0);
    expect(existsSync(path.join(dir, 'out', 'report.html'))).toBe(true);

    const withoutForce = await run(['report', runId, '--format', 'html', '--output', 'out/report.html'], { cwd: dir });
    expect(withoutForce.code).toBe(2);
    expect(withoutForce.stderr).toContain('already exists');

    const withForce = await run(['report', runId, '--format', 'html', '--output', 'out/report.html', '--force'], {
      cwd: dir,
    });
    expect(withForce.code, withForce.stderr).toBe(0);

    const json = await run(['report', runId, '--format', 'json', '--stdout'], { cwd: dir });
    expect(json.code, json.stderr).toBe(0);
    expect((JSON.parse(json.stdout) as RunReport).runId).toBe(runId);

    const invalid = await run(['report', '--format', 'pdf'], { cwd: dir });
    expect(invalid.code).toBe(2);

    const missing = await run(['report', 'run_missing'], { cwd: dir });
    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain('was not found');
  });

  it('fails cleanly when no runs exist and when both a run id and --latest are supplied', async () => {
    const dir = await tempDir();
    await writeConfig(dir);

    const noRuns = await run(['report'], { cwd: dir });
    expect(noRuns.code).toBe(2);
    expect(noRuns.stderr).toContain('No runs were found');

    const both = await run(['report', 'run_x', '--latest'], { cwd: dir });
    expect(both.code).toBe(2);
    expect(both.stderr).toContain('either a run id or --latest');
  });

  it('discloses evidence-integrity failures instead of silently trusting artifacts', async () => {
    const dir = await tempDir();
    await writeConfig(dir);
    const runResult = await run(['run'], { cwd: dir, browserProvider: providerWithViolation() });
    expect(runResult.code, runResult.stderr).toBe(0);
    const runId = runIdFrom(runResult.stdout);
    const report = await readReport(dir, runId);
    const evidence = report.evidence.find((ref) => ref.kind === 'screenshot') ?? report.evidence[0];
    expect(evidence).toBeDefined();
    await writeFile(path.join(dir, evidence?.path ?? 'missing'), 'tampered', 'utf8');

    const rendered = await run(['report', runId, '--format', 'html', '--stdout'], { cwd: dir });
    expect(rendered.code, rendered.stderr).toBe(0);
    expect(rendered.stderr).toContain('failed integrity verification');
    expect(rendered.stdout).toContain('integrity-hash-mismatch');
  });
});

describe('uwqa findings', () => {
  it('lists persisted findings, filters by status, and rejects invalid transitions', async () => {
    const dir = await tempDir();
    await writeConfig(dir);
    const runResult = await run(['run'], { cwd: dir, browserProvider: providerWithViolation() });
    expect(runResult.code, runResult.stderr).toBe(0);
    const runId = runIdFrom(runResult.stdout);
    const finding = (await readReport(dir, runId)).findings[0] as Finding;

    const listed = await run(['findings', 'list', '--format', 'json'], { cwd: dir });
    expect(listed.code, listed.stderr).toBe(0);
    const store = JSON.parse(listed.stdout) as FindingStore;
    expect(store.findings[0]?.finding.id).toBe(finding.id);

    const filtered = await run(['findings', 'list', '--status', 'open'], { cwd: dir });
    expect(filtered.code, filtered.stderr).toBe(0);
    expect(filtered.stdout).toContain(finding.id);

    const invalidTransition = await run(['findings', 'update', finding.id, '--status', 'verified'], { cwd: dir });
    expect(invalidTransition.code).toBe(2);
    expect(invalidTransition.stderr).toContain('Cannot transition');

    const invalidStatus = await run(['findings', 'list', '--status', 'nope'], { cwd: dir });
    expect(invalidStatus.code).toBe(2);
    expect(invalidStatus.stderr).toContain('--status must be one of');
  });

  it('renders an empty listing when no finding store exists', async () => {
    const dir = await tempDir();
    await writeConfig(dir);
    const result = await run(['findings', 'list'], { cwd: dir });
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain('No findings');
  });
});

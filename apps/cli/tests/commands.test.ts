import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ToolProbeContext } from '@uwqa/providers';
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
  options: { cwd: string; probes?: ToolProbeContext; env?: NodeJS.ProcessEnv },
): Promise<RunResult> {
  const io = createStringIo();
  const code = await runCli(args, {
    io,
    cwd: options.cwd,
    env: options.env ?? {},
    probes: options.probes,
  });
  return { code, stdout: io.stdout, stderr: io.stderr };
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

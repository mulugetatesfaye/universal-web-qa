import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  TOOL_DESCRIPTORS,
  createSystemProbeContext,
  detectTools,
  isCommandUnavailableError,
  parseVersion,
  resolvePlatformCommand,
  type ToolDescriptor,
  type ToolProbeContext,
} from '@uwqa/providers';

function fakeContext(overrides: {
  modules?: Record<string, string | undefined>;
  commands?: Record<string, { found: boolean; version?: string; error?: string }>;
  throwOnModule?: string;
}): ToolProbeContext {
  return {
    async probeModule(moduleName) {
      if (overrides.throwOnModule === moduleName) throw new Error(`probe exploded for ${moduleName}`);
      if (Object.hasOwn(overrides.modules ?? {}, moduleName)) {
        const version = (overrides.modules ?? {})[moduleName];
        return version === undefined ? { found: true } : { found: true, version };
      }
      return { found: false };
    },
    async probeCommand(command) {
      const result = (overrides.commands ?? {})[command];
      return result ?? { found: false };
    },
  };
}

const fixedNow = (): Date => new Date('2026-01-01T00:00:00.000Z');

const customCommandTool: ToolDescriptor = {
  id: 'fake-cli',
  name: 'Fake CLI',
  category: 'other',
  platforms: ['linux'],
  capabilities: ['demo'],
  command: { args: ['--version'], commands: { other: 'fake-cli' } },
};

describe('tool detection', () => {
  it('marks tools available through project dependencies with their versions', async () => {
    const statuses = await detectTools(
      TOOL_DESCRIPTORS,
      fakeContext({ modules: { '@playwright/test': '1.50.0', 'axe-core': undefined } }),
      { now: fixedNow },
    );

    const playwright = statuses.find((status) => status.id === 'playwright');
    expect(playwright?.status).toBe('available');
    expect(playwright?.available).toBe(true);
    expect(playwright?.version).toBe('1.50.0');
    expect(playwright?.installMethod).toBe('dependency');

    const axe = statuses.find((status) => status.id === 'axe-core');
    expect(axe?.status).toBe('available');
    expect(axe?.version).toBeUndefined();
  });

  it('reports missing tools without inventing versions', async () => {
    const statuses = await detectTools(TOOL_DESCRIPTORS, fakeContext({}), { now: fixedNow });
    const zap = statuses.find((status) => status.id === 'zap');
    expect(zap?.status).toBe('missing');
    expect(zap?.available).toBe(false);
    expect(zap?.version).toBeUndefined();
    expect(zap?.installMethod).toBe('unknown');
    expect(statuses.every((status) => status.checkedAt === '2026-01-01T00:00:00.000Z')).toBe(true);
  });

  it('detects command-line tools and parses their versions', async () => {
    const statuses = await detectTools(
      [customCommandTool],
      fakeContext({ commands: { 'fake-cli': { found: true, version: '2.3.4' } } }),
      { now: fixedNow },
    );
    expect(statuses[0]?.status).toBe('available');
    expect(statuses[0]?.version).toBe('2.3.4');
    expect(statuses[0]?.installMethod).toBe('binary');
  });

  it('reports probe errors as an error status', async () => {
    const statuses = await detectTools(
      [customCommandTool],
      fakeContext({ commands: { 'fake-cli': { found: false, error: 'spawn fake-cli ENOENT' } } }),
      { now: fixedNow },
    );
    expect(statuses[0]?.status).toBe('error');
    expect(statuses[0]?.available).toBe(false);
    expect(statuses[0]?.error).toContain('ENOENT');
  });

  it('treats thrown probe failures as errors instead of crashing', async () => {
    const statuses = await detectTools(
      TOOL_DESCRIPTORS,
      fakeContext({ throwOnModule: '@playwright/test' }),
      { now: fixedNow },
    );
    const playwright = statuses.find((status) => status.id === 'playwright');
    expect(playwright?.status).toBe('error');
  });

  it('filters descriptors with the only option', async () => {
    const statuses = await detectTools(TOOL_DESCRIPTORS, fakeContext({}), {
      now: fixedNow,
      only: ['playwright', 'vitest'],
    });
    expect(statuses.map((status) => status.id)).toEqual(['playwright', 'vitest']);
  });

  it('falls back across multiple module resolution roots', async () => {
    const missingRoot = path.join(os.tmpdir(), 'uwqa-probe-missing', 'package.json');
    const accessibilityPackage = fileURLToPath(new URL('../../accessibility/package.json', import.meta.url));
    const context = createSystemProbeContext({ resolveFrom: [missingRoot, accessibilityPackage] });

    const result = await context.probeModule('axe-core');
    expect(result.found).toBe(true);
    expect(result.path).toContain('axe-core');
    expect(result.version).toMatch(/^4\./);
  });
});

describe('version parsing and platform command resolution', () => {
  it('parses common version output formats', () => {
    expect(parseVersion('Python 3.11.4')).toBe('3.11.4');
    expect(parseVersion('v20.11.0')).toBe('20.11.0');
    expect(parseVersion('semgrep 1.90.0')).toBe('1.90.0');
    expect(parseVersion('no version here')).toBeUndefined();
  });

  it('resolves the platform-specific command with an other fallback', () => {
    expect(resolvePlatformCommand({ win32: 'zap.bat', other: 'zap.sh' }, 'win32')).toBe('zap.bat');
    expect(resolvePlatformCommand({ win32: 'zap.bat', other: 'zap.sh' }, 'linux')).toBe('zap.sh');
  });

  it('classifies shell-less launcher failures as unavailable rather than errors', () => {
    expect(isCommandUnavailableError('ENOENT')).toBe(true);
    expect(isCommandUnavailableError('EINVAL')).toBe(true);
    expect(isCommandUnavailableError('EPERM')).toBe(false);
    expect(isCommandUnavailableError(127)).toBe(false);
    expect(isCommandUnavailableError(undefined)).toBe(false);
  });
});

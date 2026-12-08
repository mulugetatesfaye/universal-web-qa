import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createDefaultConfig,
  deepMerge,
  loadConfig,
  migrateConfig,
  validateConfig,
} from '@uwqa/config';
import { ConfigError } from '@uwqa/shared';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-config-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('deepMerge', () => {
  it('merges nested objects and replaces arrays', () => {
    const base = { a: 1, nested: { x: 1, y: 2 }, list: [1, 2, 3] };
    const merged = deepMerge(base, { nested: { y: 3 }, list: [9] });
    expect(merged).toEqual({ a: 1, nested: { x: 1, y: 3 }, list: [9] });
  });

  it('leaves the base value untouched when the override is undefined', () => {
    expect(deepMerge({ a: 1 }, { a: undefined })).toEqual({ a: 1 });
  });
});

describe('migrateConfig', () => {
  it('reports current-version configurations as already migrated', () => {
    const result = migrateConfig({ version: 1 });
    expect(result.migrated).toBe(false);
    expect(result.warnings).toEqual([]);
  });

  it('migrates legacy top-level keys to the version 1 shape', () => {
    const result = migrateConfig({
      baseUrl: 'https://example.test',
      modules: { seo: true, ui: false },
      outputDir: 'reports',
      logLevel: 'debug',
    });
    expect(result.migrated).toBe(true);
    expect(result.warnings.length).toBe(1);
    expect(result.config.version).toBe(1);
    expect(result.config.project).toEqual({ baseUrl: 'https://example.test' });
    expect(result.config.modules).toEqual(['seo']);
    expect(result.config.logging).toEqual({ level: 'debug' });
    expect(result.config.reporting).toEqual({ outputDir: 'reports' });
  });

  it('rejects configurations from a newer version', () => {
    expect(() => migrateConfig({ version: 99 })).toThrow(ConfigError);
  });

  it('rejects non-object configurations', () => {
    expect(() => migrateConfig([])).toThrow(ConfigError);
  });
});

describe('validateConfig', () => {
  it('rejects unknown keys', () => {
    const config = { ...createDefaultConfig(), bogus: true };
    expect(() => validateConfig(config)).toThrow(ConfigError);
  });

  it('formats validation issues with their paths', () => {
    try {
      validateConfig({ ...createDefaultConfig(), logging: { level: 'loud' } });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as Error).message).toContain('logging.level');
    }
  });
});

describe('Phase 4 configuration', () => {
  it('ships disabled performance, responsive, visual, and compatibility modules by default', () => {
    const config = createDefaultConfig();
    expect(config.performance).toEqual({
      enabled: false,
      maxPages: 10,
      formFactor: 'mobile',
      budgets: { performanceScore: 90, lcpMs: 2_500, cls: 0.1, tbtMs: 200 },
    });
    expect(config.responsive.enabled).toBe(false);
    expect(config.responsive.viewports).toEqual([
      'mobile-360',
      'mobile-390',
      'tablet-768',
      'laptop-1024',
      'desktop-1280',
      'desktop-1440',
    ]);
    expect(config.visual).toEqual({
      enabled: false,
      baselineDir: '.uwqa/visual-baselines',
      viewports: ['mobile-360', 'tablet-768', 'desktop-1280'],
      threshold: 0.01,
    });
    expect(config.compatibility).toEqual({ enabled: false, browsers: ['chromium', 'firefox', 'webkit'] });
  });

  it('validates form factors, engines, viewport lists, and thresholds', () => {
    expect(() =>
      validateConfig({ ...createDefaultConfig(), performance: { ...createDefaultConfig().performance, formFactor: 'watch' } }),
    ).toThrow(/performance\.formFactor/);

    expect(() =>
      validateConfig({ ...createDefaultConfig(), compatibility: { enabled: true, browsers: ['netscape'] } }),
    ).toThrow(/compatibility\.browsers/);

    expect(() =>
      validateConfig({ ...createDefaultConfig(), responsive: { enabled: true, viewports: [], failOnOverflow: true } }),
    ).toThrow(/responsive\.viewports/);

    expect(() =>
      validateConfig({ ...createDefaultConfig(), visual: { ...createDefaultConfig().visual, threshold: 1.5 } }),
    ).toThrow(/visual\.threshold/);

    expect(() =>
      validateConfig({ ...createDefaultConfig(), visual: { ...createDefaultConfig().visual, extra: true } }),
    ).toThrow(/visual/);
  });
});

describe('Phase 5 configuration', () => {
  it('enables passive security by default and leaves API checks disabled', () => {
    const config = createDefaultConfig();
    expect(config.security).toEqual({
      enabled: true,
      passiveOnly: true,
      allowActiveScanning: false,
      allowDestructiveTests: false,
      allowLoadTests: false,
      allowedScanTargets: [],
      maxPages: 100,
      detectTools: true,
    });
    expect(config.api).toEqual({ enabled: false, maxOperations: 25, timeoutMs: 10_000 });
  });

  it('requires authorized scan targets before active scanning and a spec path for API checks', () => {
    const config = createDefaultConfig();
    expect(() =>
      validateConfig({
        ...config,
        security: { ...config.security, allowActiveScanning: true },
      }),
    ).toThrow(/allowedScanTargets/);

    expect(() =>
      validateConfig({
        ...config,
        api: { enabled: true, maxOperations: 10, timeoutMs: 5_000 },
      }),
    ).toThrow(/api\.specPath/);
  });
});

describe('loadConfig', () => {
  it('returns defaults when no configuration file exists', async () => {
    const dir = await tempDir();
    const loaded = await loadConfig({ cwd: dir, env: {} });
    expect(loaded.sourcePath).toBeUndefined();
    expect(loaded.config).toEqual(createDefaultConfig());
  });

  it('merges partial JSON configuration over the defaults', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'uwqa.config.json'),
      JSON.stringify({ version: 1, project: { root: '.' }, logging: { level: 'debug' } }),
      'utf8',
    );
    const loaded = await loadConfig({ cwd: dir, env: {} });
    expect(loaded.config.logging.level).toBe('debug');
    expect(loaded.config.viewports).toHaveLength(6);
    expect(loaded.sourcePath).toBe(path.join(dir, 'uwqa.config.json'));
  });

  it('loads JavaScript configuration modules', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'uwqa.config.mjs'),
      'export default { version: 1, project: { root: "." }, logging: { level: "warn" } };\n',
      'utf8',
    );
    const loaded = await loadConfig({ cwd: dir, env: {} });
    expect(loaded.config.logging.level).toBe('warn');
  });

  it('applies environment overrides', async () => {
    const dir = await tempDir();
    const loaded = await loadConfig({
      cwd: dir,
      env: {
        UWQA_LOG_LEVEL: 'error',
        UWQA_MODULES: 'ui, seo',
        UWQA_BASE_URL: 'https://example.test',
      },
    });
    expect(loaded.config.logging.level).toBe('error');
    expect(loaded.config.modules).toEqual(['ui', 'seo']);
    expect(loaded.config.project.baseUrl).toBe('https://example.test');
  });

  it('rejects invalid environment overrides with a useful message', async () => {
    const dir = await tempDir();
    await expect(loadConfig({ cwd: dir, env: { UWQA_MODULES: 'not-a-module' } })).rejects.toThrow(
      /Invalid configuration/,
    );
  });

  it('migrates legacy configuration files and reports a warning', async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, 'uwqa.config.json'),
      JSON.stringify({ baseUrl: 'https://example.test', modules: { seo: true } }),
      'utf8',
    );
    const loaded = await loadConfig({ cwd: dir, env: {} });
    expect(loaded.warnings).toHaveLength(1);
    expect(loaded.config.project.baseUrl).toBe('https://example.test');
    expect(loaded.config.modules).toEqual(['seo']);
  });

  it('reports invalid JSON with the file path', async () => {
    const dir = await tempDir();
    await writeFile(path.join(dir, 'uwqa.config.json'), '{oops', 'utf8');
    await expect(loadConfig({ cwd: dir, env: {} })).rejects.toThrow(/not valid JSON/);
  });

  it('errors when an explicit configuration path does not exist', async () => {
    const dir = await tempDir();
    await expect(loadConfig({ cwd: dir, env: {}, configPath: 'missing.json' })).rejects.toThrow(
      /Configuration file not found/,
    );
  });
});

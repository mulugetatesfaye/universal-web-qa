import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { UwqaConfig } from '@uwqa/schemas';
import { ConfigError, toErrorMessage } from '@uwqa/shared';
import { createDefaultConfig } from './defaults.js';
import { deepMerge, type DeepPartial } from './merge.js';
import { migrateConfig } from './migrate.js';
import { validateConfig } from './validate.js';

export const CONFIG_FILE_NAMES = [
  'uwqa.config.json',
  'uwqa.config.mjs',
  'uwqa.config.js',
  '.uwqarc.json',
] as const;

export interface LoadConfigOptions {
  cwd: string;
  configPath?: string;
  env?: NodeJS.ProcessEnv;
  overrides?: DeepPartial<UwqaConfig>;
}

export interface LoadedConfig {
  config: UwqaConfig;
  sourcePath: string | undefined;
  warnings: string[];
}

export async function loadConfig(options: LoadConfigOptions): Promise<LoadedConfig> {
  const { cwd, configPath, env = process.env, overrides } = options;
  const warnings: string[] = [];

  let raw: unknown = {};
  let sourcePath: string | undefined;

  if (configPath !== undefined) {
    sourcePath = path.resolve(cwd, configPath);
    if (!existsSync(sourcePath)) {
      throw new ConfigError(`Configuration file not found: ${sourcePath}`);
    }
  } else {
    sourcePath = findConfigFile(cwd);
  }

  if (sourcePath !== undefined) {
    const migration = migrateConfig(await readConfigFile(sourcePath));
    raw = migration.config;
    warnings.push(...migration.warnings);
  }

  let merged: unknown = deepMerge(createDefaultConfig(), raw);
  merged = applyEnvOverrides(merged, env);
  if (overrides !== undefined) {
    merged = deepMerge(merged, overrides);
  }

  return {
    config: validateConfig(merged, sourcePath),
    sourcePath,
    warnings,
  };
}

export function findConfigFile(cwd: string): string | undefined {
  for (const name of CONFIG_FILE_NAMES) {
    const candidate = path.join(cwd, name);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function readConfigFile(file: string): Promise<unknown> {
  if (path.extname(file).toLowerCase() === '.json') {
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      throw new ConfigError(`Unable to read configuration file ${file}: ${toErrorMessage(error)}`);
    }
    try {
      return JSON.parse(text) as unknown;
    } catch (error) {
      throw new ConfigError(`Configuration file ${file} is not valid JSON: ${toErrorMessage(error)}`);
    }
  }

  try {
    const loaded = (await import(pathToFileURL(file).href)) as { default?: unknown };
    if (loaded.default === undefined) {
      throw new ConfigError(`Configuration module ${file} must export a default configuration object`);
    }
    return loaded.default;
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new ConfigError(`Unable to load configuration module ${file}: ${toErrorMessage(error)}`);
  }
}

export function applyEnvOverrides(input: unknown, env: NodeJS.ProcessEnv): unknown {
  const overrides: Record<string, unknown> = {};

  const project: Record<string, unknown> = {};
  if (env.UWQA_PROJECT_ROOT !== undefined && env.UWQA_PROJECT_ROOT !== '') {
    project.root = env.UWQA_PROJECT_ROOT;
  }
  if (env.UWQA_BASE_URL !== undefined && env.UWQA_BASE_URL !== '') {
    project.baseUrl = env.UWQA_BASE_URL;
  }
  if (Object.keys(project).length > 0) overrides.project = project;

  if (env.UWQA_LOG_LEVEL !== undefined && env.UWQA_LOG_LEVEL !== '') {
    overrides.logging = { level: env.UWQA_LOG_LEVEL };
  }
  if (env.UWQA_OUTPUT_DIR !== undefined && env.UWQA_OUTPUT_DIR !== '') {
    overrides.reporting = { outputDir: env.UWQA_OUTPUT_DIR };
  }
  if (env.UWQA_MODULES !== undefined && env.UWQA_MODULES !== '') {
    overrides.modules = env.UWQA_MODULES.split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
  }

  return deepMerge(input, overrides);
}

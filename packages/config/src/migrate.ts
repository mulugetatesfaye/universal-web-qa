import { CONFIG_VERSION } from '@uwqa/schemas';
import { ConfigError } from '@uwqa/shared';

export interface MigrationResult {
  config: Record<string, unknown>;
  warnings: string[];
  migrated: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function migrateConfig(raw: unknown): MigrationResult {
  if (!isPlainObject(raw)) {
    throw new ConfigError('Configuration must be a JSON object');
  }

  const { version } = raw;
  if (version === undefined) {
    return {
      config: migrateLegacy(raw),
      warnings: [
        'Configuration had no "version" field and was migrated from the legacy format to version 1.',
      ],
      migrated: true,
    };
  }

  if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw new ConfigError('Configuration "version" must be an integer');
  }

  if (version > CONFIG_VERSION) {
    throw new ConfigError(
      `Configuration version ${version} is newer than the supported version ${CONFIG_VERSION}. Upgrade Universal Web QA.`,
    );
  }

  if (version < CONFIG_VERSION) {
    throw new ConfigError(`No migration path from configuration version ${version} to ${CONFIG_VERSION}`);
  }

  return { config: raw, warnings: [], migrated: false };
}

function migrateLegacy(raw: Record<string, unknown>): Record<string, unknown> {
  const config: Record<string, unknown> = { ...raw };
  delete config.version;

  const project = isPlainObject(config.project) ? { ...config.project } : {};
  for (const key of ['baseUrl', 'projectRoot', 'root']) {
    const value = config[key];
    if (value === undefined) continue;
    delete config[key];
    const targetKey = key === 'baseUrl' ? 'baseUrl' : 'root';
    if (project[targetKey] === undefined) project[targetKey] = value;
  }
  config.project = project;

  if (config.outputDir !== undefined) {
    const reporting = isPlainObject(config.reporting) ? { ...config.reporting } : {};
    reporting.outputDir ??= config.outputDir;
    config.reporting = reporting;
    delete config.outputDir;
  }

  if (config.logLevel !== undefined) {
    const logging = isPlainObject(config.logging) ? { ...config.logging } : {};
    logging.level ??= config.logLevel;
    config.logging = logging;
    delete config.logLevel;
  }

  if (isPlainObject(config.modules)) {
    config.modules = Object.entries(config.modules)
      .filter(([, enabled]) => enabled === true)
      .map(([id]) => id);
  }

  delete config.format;
  config.version = CONFIG_VERSION;
  return config;
}

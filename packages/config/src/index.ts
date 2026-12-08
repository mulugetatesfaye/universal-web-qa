import type { UwqaConfig } from '@uwqa/schemas';
import type { DeepPartial } from './merge.js';

export function defineConfig(config: DeepPartial<UwqaConfig>): DeepPartial<UwqaConfig> {
  return config;
}

export * from './defaults.js';
export * from './merge.js';
export * from './migrate.js';
export * from './validate.js';
export * from './load.js';

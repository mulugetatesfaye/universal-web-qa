import path from 'node:path';
import { loadConfig } from '@uwqa/config';
import { UsageError, redactRecord, redactUrlCredentials } from '@uwqa/shared';
import type { CliDependencies } from '../types.js';

export interface ConfigOptions {
  project?: string | undefined;
  config?: string | undefined;
  format?: string | undefined;
}

export async function runConfigCommand(deps: CliDependencies, options: ConfigOptions): Promise<void> {
  const format = options.format ?? 'text';
  if (format !== 'text' && format !== 'json') {
    throw new UsageError('--format must be "text" or "json"');
  }

  const projectRoot = path.resolve(deps.cwd, options.project ?? '.');
  const loaded = await loadConfig({
    cwd: projectRoot,
    env: deps.env,
    ...(options.config === undefined ? {} : { configPath: options.config }),
  });

  for (const warning of loaded.warnings) {
    deps.io.err(`uwqa: warning: ${warning}\n`);
  }

  const safe = redactRecord(loaded.config);
  if (safe.project.baseUrl !== undefined) {
    safe.project.baseUrl = redactUrlCredentials(safe.project.baseUrl);
  }
  const envelope = { sourcePath: loaded.sourcePath ?? null, config: safe };
  const payload = `${JSON.stringify(envelope, null, 2)}\n`;

  if (format === 'json') {
    deps.io.out(payload);
    return;
  }

  deps.io.out(`Source: ${loaded.sourcePath ?? '(defaults and environment only)'}\n`);
  deps.io.out(payload);
}

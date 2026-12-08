import { existsSync } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createDefaultConfig } from '@uwqa/config';
import { ConfigError, NotFoundError } from '@uwqa/shared';
import type { CliDependencies } from '../types.js';

export interface InitOptions {
  project?: string | undefined;
  yes?: boolean | undefined;
  dryRun?: boolean | undefined;
}

async function ensureDirectory(directory: string): Promise<void> {
  try {
    const stats = await stat(directory);
    if (!stats.isDirectory()) throw new NotFoundError(`Project path is not a directory: ${directory}`);
  } catch (error) {
    if (error instanceof NotFoundError) throw error;
    throw new NotFoundError(`Project directory not found: ${directory}`);
  }
}

export async function runInitCommand(deps: CliDependencies, options: InitOptions): Promise<void> {
  const projectRoot = path.resolve(deps.cwd, options.project ?? '.');
  await ensureDirectory(projectRoot);

  const target = path.join(projectRoot, 'uwqa.config.json');
  if (existsSync(target) && options.yes !== true) {
    throw new ConfigError(`Refusing to overwrite existing ${target}; re-run with --yes to replace it.`);
  }

  const contents = `${JSON.stringify(createDefaultConfig(), null, 2)}\n`;
  if (options.dryRun === true) {
    deps.io.out(contents);
    return;
  }

  await writeFile(target, contents, 'utf8');
  deps.io.out(`Created ${target}\n`);
  deps.io.out('Next: run "uwqa inspect" for a project profile, or "uwqa tools" to detect available QA tools.\n');
}

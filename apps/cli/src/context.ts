import path from 'node:path';
import type { LoadedConfig } from '@uwqa/config';
import { loadConfig } from '@uwqa/config';
import { createLogger } from '@uwqa/core';
import { resolveWithin } from '@uwqa/shared';
import type { CliDependencies } from './types.js';

type Logger = ReturnType<typeof createLogger>;

export interface ContextOptions {
  project?: string | undefined;
  config?: string | undefined;
  verbose?: boolean | undefined;
}

export interface CommandContext {
  projectRoot: string;
  root: string;
  loaded: LoadedConfig;
  logger: Logger;
}

export async function loadCommandContext(
  deps: CliDependencies,
  options: ContextOptions,
): Promise<CommandContext> {
  const projectRoot = path.resolve(deps.cwd, options.project ?? '.');
  const loaded = await loadConfig({
    cwd: projectRoot,
    env: deps.env,
    ...(options.config === undefined ? {} : { configPath: options.config }),
  });
  const root = resolveWithin(projectRoot, loaded.config.project.root);
  const logger = createLogger({
    level: options.verbose === true ? 'debug' : loaded.config.logging.level,
  });
  return { projectRoot, root, loaded, logger };
}

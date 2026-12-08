import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inspectProject } from '@uwqa/project-detector';
import { UsageError } from '@uwqa/shared';
import { loadCommandContext } from '../context.js';
import { renderProjectProfile } from '../render.js';
import type { CliDependencies } from '../types.js';

export interface InspectOptions {
  project?: string | undefined;
  config?: string | undefined;
  format?: string | undefined;
  output?: string | undefined;
  verbose?: boolean | undefined;
}

export async function runInspectCommand(deps: CliDependencies, options: InspectOptions): Promise<void> {
  const format = options.format ?? 'text';
  if (format !== 'text' && format !== 'json') {
    throw new UsageError('--format must be "text" or "json"');
  }

  const context = await loadCommandContext(deps, options);
  for (const warning of context.loaded.warnings) {
    deps.io.err(`uwqa: warning: ${warning}\n`);
  }

  const profile = await inspectProject({ root: context.root });
  const payload = format === 'json' ? `${JSON.stringify(profile, null, 2)}\n` : renderProjectProfile(profile);

  if (options.output !== undefined) {
    const target = path.resolve(context.projectRoot, options.output);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, payload, 'utf8');
    deps.io.out(`Wrote ${format} project profile to ${target}\n`);
    return;
  }

  deps.io.out(payload);
}

import { createRequire } from 'node:module';
import path from 'node:path';
import { TOOL_DESCRIPTORS, createSystemProbeContext, detectTools } from '@uwqa/providers';
import { UsageError } from '@uwqa/shared';
import { renderToolTable } from '../render.js';
import type { CliDependencies } from '../types.js';

export interface ToolsOptions {
  format?: string | undefined;
  only?: string | undefined;
  timeout?: string | undefined;
  verbose?: boolean | undefined;
}

const DEFAULT_TIMEOUT_MS = 5_000;
const MIN_TIMEOUT_MS = 500;
const MAX_TIMEOUT_MS = 60_000;
const BUNDLED_PACKAGES = ['@uwqa/browser', '@uwqa/accessibility'] as const;

function createDefaultProbeContext(deps: CliDependencies) {
  const resolveFrom: string[] = [path.join(deps.cwd, 'package.json')];
  const require = createRequire(import.meta.url);
  for (const packageName of BUNDLED_PACKAGES) {
    try {
      resolveFrom.push(require.resolve(packageName));
    } catch {
      // The package is unavailable in this build; the project root is still probed.
    }
  }
  return createSystemProbeContext({ resolveFrom, env: deps.env });
}

function parseTimeout(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_TIMEOUT_MS;
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value < MIN_TIMEOUT_MS || value > MAX_TIMEOUT_MS) {
    throw new UsageError(`--timeout must be an integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS} milliseconds`);
  }
  return value;
}

function parseOnly(raw: string | undefined): string[] | undefined {
  if (raw === undefined) return undefined;
  const ids = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (ids.length === 0) throw new UsageError('--only requires at least one tool id');

  const known = new Set(TOOL_DESCRIPTORS.map((descriptor) => descriptor.id));
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new UsageError(`Unknown tool id(s): ${unknown.join(', ')}. Known ids: ${[...known].join(', ')}`);
  }
  return ids;
}

export async function runToolsCommand(deps: CliDependencies, options: ToolsOptions): Promise<void> {
  const format = options.format ?? 'text';
  if (format !== 'text' && format !== 'json') {
    throw new UsageError('--format must be "text" or "json"');
  }

  const timeoutMs = parseTimeout(options.timeout);
  const only = parseOnly(options.only);
  const statuses = await detectTools(
    TOOL_DESCRIPTORS,
    deps.probes ?? createDefaultProbeContext(deps),
    { timeoutMs, ...(only === undefined ? {} : { only }) },
  );

  if (format === 'json') {
    deps.io.out(`${JSON.stringify(statuses, null, 2)}\n`);
    return;
  }
  deps.io.out(renderToolTable(statuses));
  const missing = statuses.filter((status) => !status.available).length;
  if (missing > 0) {
    deps.io.out(`${missing} of ${statuses.length} tools are unavailable; related test modules will report reduced coverage.\n`);
  }
}

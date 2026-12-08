import {
  findingStatusSchema,
  type FindingStatus,
  type FindingStore,
} from '@uwqa/schemas';
import {
  findingStorePath,
  loadFindingStore,
  saveFindingStore,
  updateFindingRecordStatus,
} from '@uwqa/findings';
import { UsageError, resolveWithin, toPosixRelative } from '@uwqa/shared';
import { loadCommandContext } from '../context.js';
import { renderFindingRecord, renderFindingTable } from '../render.js';
import type { CliDependencies } from '../types.js';

export interface FindingsCommonOptions {
  project?: string | undefined;
  config?: string | undefined;
  outputDir?: string | undefined;
  format?: string | undefined;
  verbose?: boolean | undefined;
}

export interface FindingsListOptions extends FindingsCommonOptions {
  status?: string | undefined;
}

export interface FindingsUpdateOptions extends FindingsCommonOptions {
  status?: string | undefined;
  note?: string | undefined;
}

interface ResolvedFindingStore {
  projectRoot: string;
  storePath: string;
}

async function resolveStore(
  deps: CliDependencies,
  options: FindingsCommonOptions,
): Promise<ResolvedFindingStore> {
  const context = await loadCommandContext(deps, options);
  for (const warning of context.loaded.warnings) {
    deps.io.err(`uwqa: warning: ${warning}\n`);
  }
  const outputDir = options.outputDir ?? context.loaded.config.reporting.outputDir;
  const outputRoot = resolveWithin(context.projectRoot, outputDir);
  return {
    projectRoot: context.projectRoot,
    storePath: findingStorePath(outputRoot),
  };
}

function parseStatus(raw: string): FindingStatus {
  const parsed = findingStatusSchema.safeParse(raw);
  if (!parsed.success) {
    throw new UsageError(`--status must be one of: ${findingStatusSchema.options.join(', ')}`);
  }
  return parsed.data;
}

function parseFormat(raw: string | undefined): 'text' | 'json' {
  const format = raw ?? 'text';
  if (format !== 'text' && format !== 'json') {
    throw new UsageError('--format must be "text" or "json"');
  }
  return format;
}

export async function runFindingsListCommand(
  deps: CliDependencies,
  options: FindingsListOptions,
): Promise<void> {
  const format = parseFormat(options.format);
  const status = options.status === undefined ? undefined : parseStatus(options.status);
  const resolved = await resolveStore(deps, options);
  const store = await loadFindingStore(resolved.storePath);
  const filtered: FindingStore =
    status === undefined
      ? store
      : { ...store, findings: store.findings.filter((record) => record.finding.status === status) };

  if (format === 'json') {
    deps.io.out(`${JSON.stringify(filtered, null, 2)}\n`);
    return;
  }

  if (filtered.findings.length === 0) {
    deps.io.out(`No findings${status === undefined ? '' : ` with status "${status}"`} in ${toPosixRelative(resolved.projectRoot, resolved.storePath)}\n`);
    return;
  }

  deps.io.out(renderFindingTable(filtered));
}

export async function runFindingsUpdateCommand(
  deps: CliDependencies,
  findingId: string,
  options: FindingsUpdateOptions,
): Promise<void> {
  const format = parseFormat(options.format);
  if (options.status === undefined) {
    throw new UsageError('--status is required');
  }
  const status = parseStatus(options.status);
  const resolved = await resolveStore(deps, options);
  const now = new Date();
  const store = await loadFindingStore(resolved.storePath, now);
  const updated = updateFindingRecordStatus(store, findingId, status, {
    now,
    ...(options.note === undefined ? {} : { note: options.note }),
  });
  await saveFindingStore(resolved.storePath, updated);

  const record = updated.findings.find((candidate) => candidate.finding.id === findingId);
  if (record === undefined) {
    throw new UsageError(`Finding "${findingId}" disappeared while updating the store`);
  }

  if (format === 'json') {
    deps.io.out(`${JSON.stringify(record, null, 2)}\n`);
  } else {
    deps.io.out(`Updated ${findingId} to ${status} in ${toPosixRelative(resolved.projectRoot, resolved.storePath)}\n`);
    deps.io.out(renderFindingRecord(record));
  }
}

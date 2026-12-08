import { readFile } from 'node:fs/promises';
import { resolveWithin, ExecutionError, toErrorMessage, UsageError } from '@uwqa/shared';
import {
  sha256Bytes,
  visualBaselineDisplayPath,
  writeVisualBaselines,
  type VisualBaselineWrite,
} from '@uwqa/visual';
import { loadCommandContext } from '../context.js';
import { findLatestRun, loadRunById, type LoadedRun } from '../runs.js';
import type { CliDependencies } from '../types.js';

export interface VisualApproveOptions {
  project?: string | undefined;
  config?: string | undefined;
  from?: string | undefined;
  outputDir?: string | undefined;
  baselineDir?: string | undefined;
  latest?: boolean | undefined;
  confirm?: boolean | undefined;
  verbose?: boolean | undefined;
}

async function selectRun(
  outputRoot: string,
  runId: string | undefined,
  options: VisualApproveOptions,
  deps: CliDependencies,
): Promise<LoadedRun> {
  if (runId !== undefined && options.from !== undefined) {
    throw new UsageError('Pass either a positional run id or --from, not both');
  }
  if (options.latest === true && (runId !== undefined || options.from !== undefined)) {
    throw new UsageError('--latest cannot be combined with a run id');
  }
  const selected = runId ?? options.from;
  if (selected !== undefined) return loadRunById(outputRoot, selected);

  const latest = await findLatestRun(outputRoot);
  if (latest.skippedReports > 0) {
    deps.io.err(
      `uwqa: warning: ignored ${latest.skippedReports} unreadable or invalid run report(s) while selecting the latest run\n`,
    );
  }
  return latest;
}

export async function runVisualApproveCommand(
  deps: CliDependencies,
  runId: string | undefined,
  options: VisualApproveOptions,
): Promise<void> {
  if (options.confirm !== true) {
    throw new UsageError(
      'Visual baseline approval requires --confirm. Baselines are never updated automatically.',
    );
  }

  const context = await loadCommandContext(deps, options);
  for (const warning of context.loaded.warnings) {
    deps.io.err(`uwqa: warning: ${warning}\n`);
  }

  const outputDir = options.outputDir ?? context.loaded.config.reporting.outputDir;
  const outputRoot = resolveWithin(context.projectRoot, outputDir);
  const run = await selectRun(outputRoot, runId, options, deps);
  const captures = run.report.visual?.captures ?? [];
  if (captures.length === 0) {
    throw new UsageError(
      `Run ${run.report.runId} has no visual captures. Enable visual checks and run an audit first.`,
    );
  }

  const evidenceById = new Map(run.report.evidence.map((ref) => [ref.id, ref]));
  const inputs: VisualBaselineWrite[] = [];
  for (const capture of captures) {
    if (capture.status === 'error' || capture.status === 'unsupported') continue;
    const evidence = evidenceById.get(capture.evidenceId);
    if (evidence === undefined) {
      throw new ExecutionError(
        `Run ${run.report.runId} is missing evidence ${capture.evidenceId} for visual capture ${capture.key}`,
      );
    }
    if (evidence.kind !== 'screenshot') {
      throw new ExecutionError(`Visual capture ${capture.key} is linked to non-screenshot evidence`);
    }
    const evidencePath = resolveWithin(context.projectRoot, evidence.path);
    let contents: Buffer;
    try {
      contents = await readFile(evidencePath);
    } catch (error) {
      throw new ExecutionError(`Unable to read visual evidence ${evidence.path}: ${toErrorMessage(error)}`);
    }
    if (evidence.sha256 !== undefined && sha256Bytes(contents) !== evidence.sha256) {
      throw new ExecutionError(`Visual evidence ${evidence.path} failed SHA-256 verification`);
    }
    if (evidence.sizeBytes !== undefined && contents.byteLength !== evidence.sizeBytes) {
      throw new ExecutionError(`Visual evidence ${evidence.path} failed size verification`);
    }
    inputs.push({
      url: capture.url,
      viewport: capture.viewport,
      browser: capture.browser,
      contents,
      ...(evidence.sha256 === undefined ? {} : { sha256: evidence.sha256 }),
    });
  }

  if (inputs.length === 0) {
    throw new UsageError(`Run ${run.report.runId} has no approvable visual captures`);
  }

  const baselineDir = options.baselineDir ?? context.loaded.config.visual.baselineDir;
  const written = await writeVisualBaselines({
    projectRoot: context.projectRoot,
    baselineDir,
    inputs,
  });

  deps.io.out(
    `Approved ${written.entries.length} visual baseline(s) from run ${run.report.runId} in ${visualBaselineDisplayPath(context.projectRoot, written.directory)}\n`,
  );
}

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { runReportSchema, type RunReport } from '@uwqa/schemas';
import { ExecutionError, NotFoundError, resolveWithin, toErrorMessage, UsageError } from '@uwqa/shared';

const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export interface LoadedRun {
  report: RunReport;
  runDir: string;
  reportPath: string;
}

export interface LatestRun extends LoadedRun {
  skippedReports: number;
}

async function readRunReport(runDir: string, runId: string): Promise<LoadedRun> {
  const reportPath = path.join(runDir, 'report.json');
  let raw: string;
  try {
    raw = await readFile(reportPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new NotFoundError(`Run "${runId}" was not found (missing report.json)`);
    }
    throw new ExecutionError(`Unable to read report for run "${runId}": ${toErrorMessage(error)}`);
  }

  let json: unknown;
  try {
    json = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new ExecutionError(`Report for run "${runId}" is not valid JSON: ${toErrorMessage(error)}`);
  }

  const parsed = runReportSchema.safeParse(json);
  if (!parsed.success) {
    throw new ExecutionError(`Report for run "${runId}" is invalid`, { cause: parsed.error });
  }
  if (parsed.data.runId !== runId) {
    throw new ExecutionError(`Report for run "${runId}" declares a different runId ("${parsed.data.runId}")`);
  }

  return { report: parsed.data, runDir, reportPath };
}

export async function loadRunById(outputRoot: string, runId: string): Promise<LoadedRun> {
  if (!RUN_ID_PATTERN.test(runId)) {
    throw new UsageError('Run id must be 1-64 characters of letters, digits, underscores, or hyphens');
  }
  const runDir = resolveWithin(outputRoot, path.join('runs', runId));
  return readRunReport(runDir, runId);
}

export async function findLatestRun(outputRoot: string): Promise<LatestRun> {
  const runsDir = resolveWithin(outputRoot, 'runs');
  let entries;
  try {
    entries = await readdir(runsDir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new NotFoundError(`No runs were found in ${runsDir}`);
    }
    throw new ExecutionError(`Unable to list runs in ${runsDir}: ${toErrorMessage(error)}`);
  }

  let latest: LoadedRun | undefined;
  let skippedReports = 0;
  for (const entry of entries) {
    if (!entry.isDirectory() || !RUN_ID_PATTERN.test(entry.name)) continue;
    try {
      const loaded = await readRunReport(resolveWithin(runsDir, entry.name), entry.name);
      if (
        latest === undefined ||
        loaded.report.finishedAt > latest.report.finishedAt ||
        (loaded.report.finishedAt === latest.report.finishedAt && loaded.report.runId > latest.report.runId)
      ) {
        latest = loaded;
      }
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ExecutionError) {
        skippedReports += 1;
        continue;
      }
      throw error;
    }
  }

  if (latest === undefined) {
    throw new NotFoundError(`No valid run reports were found in ${runsDir}`);
  }
  return { ...latest, skippedReports };
}

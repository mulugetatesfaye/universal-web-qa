import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  reportFormatSchema,
  type Finding,
  type FindingStore,
  type ReportFormat,
  type RunReport,
} from '@uwqa/schemas';
import { verifyEvidence } from '@uwqa/evidence';
import { findingStorePath, loadFindingStore, summarizeFindingStore } from '@uwqa/findings';
import { renderHtmlReport, renderJsonReport, renderMarkdownReport } from '@uwqa/reporting';
import { UsageError, resolveWithin, toPosixRelative } from '@uwqa/shared';
import { loadCommandContext } from '../context.js';
import { findLatestRun, loadRunById, type LoadedRun } from '../runs.js';
import type { CliDependencies } from '../types.js';

export interface ReportOptions {
  project?: string | undefined;
  config?: string | undefined;
  format?: string | undefined;
  output?: string | undefined;
  outputDir?: string | undefined;
  latest?: boolean | undefined;
  stdout?: boolean | undefined;
  force?: boolean | undefined;
  verbose?: boolean | undefined;
}

function overlayLifecycle(report: RunReport, store: FindingStore | undefined): RunReport {
  if (store === undefined) return report;
  const records = new Map(store.findings.map((record) => [record.finding.id, record.finding]));
  const findings: Finding[] = report.findings.map((finding) => {
    const current = records.get(finding.id);
    if (current === undefined) return finding;
    return {
      ...finding,
      status: current.status,
      verification: current.verification,
      ...(current.priority === undefined ? {} : { priority: current.priority }),
      ...(current.updatedAt === undefined ? {} : { updatedAt: current.updatedAt }),
    };
  });
  return { ...report, findings };
}

async function selectRun(
  outputRoot: string,
  runId: string | undefined,
  options: ReportOptions,
  deps: CliDependencies,
): Promise<LoadedRun> {
  if (runId !== undefined) {
    if (options.latest === true) {
      throw new UsageError('Pass either a run id or --latest, not both');
    }
    return loadRunById(outputRoot, runId);
  }

  const latest = await findLatestRun(outputRoot);
  if (latest.skippedReports > 0) {
    deps.io.err(
      `uwqa: warning: ignored ${latest.skippedReports} unreadable or invalid run report(s) while selecting the latest run\n`,
    );
  }
  return latest;
}

function defaultFileName(format: ReportFormat): string {
  if (format === 'markdown') return 'report.md';
  if (format === 'html') return 'report.html';
  return 'report.json';
}

export async function runReportCommand(
  deps: CliDependencies,
  runId: string | undefined,
  options: ReportOptions,
): Promise<void> {
  const formatValue = options.format ?? 'markdown';
  const parsedFormat = reportFormatSchema.safeParse(formatValue);
  if (!parsedFormat.success) {
    throw new UsageError('--format must be "markdown", "html", or "json"');
  }
  const format = parsedFormat.data;
  if (options.stdout === true && options.output !== undefined) {
    throw new UsageError('--stdout and --output cannot be used together');
  }

  const context = await loadCommandContext(deps, options);
  for (const warning of context.loaded.warnings) {
    deps.io.err(`uwqa: warning: ${warning}\n`);
  }

  const outputDir = options.outputDir ?? context.loaded.config.reporting.outputDir;
  const outputRoot = resolveWithin(context.projectRoot, outputDir);
  const run = await selectRun(outputRoot, runId, options, deps);
  const storePath = findingStorePath(outputRoot);
  const store = existsSync(storePath) ? await loadFindingStore(storePath) : undefined;
  const report = overlayLifecycle(run.report, store);
  const lifecycle = store === undefined ? undefined : summarizeFindingStore(store);
  const evidenceVerification = await verifyEvidence(context.projectRoot, report.evidence);

  const contents =
    format === 'markdown'
      ? renderMarkdownReport({
          report,
          ...(lifecycle === undefined ? {} : { lifecycle }),
          ...(store === undefined ? {} : { lifecycleRecords: store.findings }),
          evidenceVerification,
        })
      : format === 'html'
        ? renderHtmlReport({
            report,
            ...(lifecycle === undefined ? {} : { lifecycle }),
            ...(store === undefined ? {} : { lifecycleRecords: store.findings }),
            evidenceVerification,
          })
        : renderJsonReport(report);

  const integrityIssues = evidenceVerification.entries.filter(
    (entry) => entry.status !== 'verified' && entry.status !== 'no-hash',
  ).length;
  if (integrityIssues > 0) {
    deps.io.err(`uwqa: warning: ${integrityIssues} evidence artifact(s) failed integrity verification\n`);
  }

  if (options.stdout === true) {
    deps.io.out(contents);
    return;
  }

  const target =
    options.output === undefined
      ? path.join(run.runDir, defaultFileName(format))
      : resolveWithin(context.projectRoot, options.output);
  if (options.output !== undefined && existsSync(target) && options.force !== true) {
    throw new UsageError(`Output file already exists: ${target} (pass --force to overwrite)`);
  }

  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, contents, 'utf8');
  deps.io.out(`Wrote ${format} report for run ${report.runId} to ${toPosixRelative(context.projectRoot, target)}\n`);
}

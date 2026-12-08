import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { reportFormatSchema, type ReportFormat } from '@uwqa/schemas';
import { verifyEvidence } from '@uwqa/evidence';
import {
  findingStorePath,
  loadFindingStore,
  reconcileFindingStore,
  saveFindingStore,
  summarizeFindingStore,
} from '@uwqa/findings';
import { renderHtmlReport, renderMarkdownReport } from '@uwqa/reporting';
import { runAccessibilityAudit, saveRunReport } from '@uwqa/runner';
import { ExecutionError, UsageError, toPosixRelative } from '@uwqa/shared';
import { renderRunSummary } from '../render.js';
import type { CliDependencies } from '../types.js';
import { prepareAuditCommand, type AuditOptions } from './audit-options.js';

export interface RunOptions extends AuditOptions {
  format?: string | undefined;
  reportFormats?: string | undefined;
}

function parseReportFormats(raw: string | undefined, fallback: readonly ReportFormat[]): ReportFormat[] {
  const values =
    raw === undefined
      ? [...fallback]
      : raw
          .split(',')
          .map((value) => value.trim())
          .filter((value) => value.length > 0);

  if (values.length === 0) {
    throw new UsageError('At least one report format is required');
  }

  const formats: ReportFormat[] = [];
  for (const value of values) {
    const parsed = reportFormatSchema.safeParse(value);
    if (!parsed.success) {
      throw new UsageError('--report-formats accepts only json, markdown, and html');
    }
    if (!formats.includes(parsed.data)) formats.push(parsed.data);
  }
  return formats;
}

export async function runRunCommand(deps: CliDependencies, options: RunOptions): Promise<void> {
  const outputFormat = options.format ?? 'text';
  if (outputFormat !== 'text' && outputFormat !== 'json') {
    throw new UsageError('--format must be "text" or "json"');
  }

  const prepared = await prepareAuditCommand(deps, options);
  const formats = parseReportFormats(options.reportFormats, prepared.config.reporting.formats);

  const result = await runAccessibilityAudit({
    projectRoot: prepared.projectRoot,
    outputDir: prepared.outputDir,
    baseUrl: prepared.baseUrl,
    viewport: prepared.viewport,
    crawl: prepared.crawl,
    ...(deps.browserProvider === undefined ? {} : { provider: deps.browserProvider }),
    ...(deps.axeBundle === undefined ? {} : { axe: deps.axeBundle }),
  });

  const now = new Date();
  const storePath = findingStorePath(prepared.outputRoot);
  const store = await loadFindingStore(storePath, now);
  const reconciled = reconcileFindingStore(store, result.report.findings, {
    runId: result.report.runId,
    now,
  });
  const report = await saveRunReport(result.reportPath, {
    ...result.report,
    findings: reconciled.findings,
  });
  await saveFindingStore(storePath, reconciled.store);
  const lifecycle = summarizeFindingStore(reconciled.store);
  const evidenceVerification = await verifyEvidence(prepared.projectRoot, report.evidence);

  const artifacts: { format: ReportFormat; path: string }[] = [
    { format: 'json', path: toPosixRelative(prepared.projectRoot, result.reportPath) },
  ];

  for (const format of formats) {
    if (format === 'json') continue;
    const fileName = format === 'markdown' ? 'report.md' : 'report.html';
    const target = path.join(path.dirname(result.reportPath), fileName);
    const contents =
      format === 'markdown'
        ? renderMarkdownReport({
            report,
            lifecycle,
            lifecycleRecords: reconciled.store.findings,
            evidenceVerification,
            generatedAt: now,
          })
        : renderHtmlReport({
            report,
            lifecycle,
            lifecycleRecords: reconciled.store.findings,
            evidenceVerification,
            generatedAt: now,
          });
    await writeFile(target, contents, 'utf8');
    artifacts.push({ format, path: toPosixRelative(prepared.projectRoot, target) });
  }

  const relativeStorePath = toPosixRelative(prepared.projectRoot, storePath);
  const reportPath = toPosixRelative(prepared.projectRoot, result.reportPath);
  const integrityIssues = evidenceVerification.entries.filter(
    (entry) => entry.status !== 'verified' && entry.status !== 'no-hash',
  ).length;

  if (integrityIssues > 0) {
    deps.io.err(`uwqa: warning: ${integrityIssues} evidence artifact(s) failed integrity verification\n`);
  }

  if (outputFormat === 'json') {
    deps.io.out(`${JSON.stringify({ report, lifecycle, findingStore: relativeStorePath, artifacts }, null, 2)}\n`);
  } else {
    deps.io.out(
      renderRunSummary(report, reportPath, {
        lifecycle,
        findingStorePath: relativeStorePath,
        reports: artifacts,
      }),
    );
  }

  if (report.status === 'failed') {
    throw new ExecutionError(`Run failed: no reachable page was audited. Report: ${reportPath}`);
  }
}

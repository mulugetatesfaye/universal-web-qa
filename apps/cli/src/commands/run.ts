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
import type { SecurityIntegrationInput } from '@uwqa/security';
import { ExecutionError, UsageError, toPosixRelative } from '@uwqa/shared';
import { detectSecurityIntegrations } from '../probes.js';
import { renderRunSummary } from '../render.js';
import type { CliDependencies } from '../types.js';
import { prepareAuditCommand, selectBrowsers, selectViewports, type AuditOptions } from './audit-options.js';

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

  const prepared = await prepareAuditCommand(deps, options, { requireAccessibility: false });
  const formats = parseReportFormats(options.reportFormats, prepared.config.reporting.formats);
  const modules = new Set(prepared.config.modules);

  const accessibilityEnabled = modules.has('accessibility');
  const responsiveEnabled = prepared.config.responsive.enabled && modules.has('responsive');
  const performanceEnabled = prepared.config.performance.enabled && modules.has('performance');
  const visualEnabled = prepared.config.visual.enabled && modules.has('ui');
  const compatibilityEnabled = prepared.config.compatibility.enabled && modules.has('compatibility');
  const securityEnabled = prepared.config.security.enabled && modules.has('security');
  const apiEnabled = prepared.config.api.enabled && modules.has('api');

  if (prepared.config.responsive.enabled && !modules.has('responsive')) {
    deps.io.err('uwqa: warning: responsive.enabled is true but the responsive module is disabled; skipping\n');
  }
  if (prepared.config.performance.enabled && !modules.has('performance')) {
    deps.io.err('uwqa: warning: performance.enabled is true but the performance module is disabled; skipping\n');
  }
  if (prepared.config.visual.enabled && !modules.has('ui')) {
    deps.io.err('uwqa: warning: visual.enabled is true but the ui module is disabled; skipping\n');
  }
  if (prepared.config.compatibility.enabled && !modules.has('compatibility')) {
    deps.io.err('uwqa: warning: compatibility.enabled is true but the compatibility module is disabled; skipping\n');
  }
  if (prepared.config.security.enabled && !modules.has('security')) {
    deps.io.err('uwqa: warning: security.enabled is true but the security module is disabled; skipping\n');
  }
  if (prepared.config.api.enabled && !modules.has('api')) {
    deps.io.err('uwqa: warning: api.enabled is true but the api module is disabled; skipping\n');
  }
  if (
    !accessibilityEnabled &&
    !responsiveEnabled &&
    !performanceEnabled &&
    !visualEnabled &&
    !compatibilityEnabled &&
    !securityEnabled &&
    !apiEnabled
  ) {
    throw new UsageError(
      'No executable audit modules are enabled. Enable accessibility, responsive, performance, ui, compatibility, security, or api in configuration.',
    );
  }
  if (apiEnabled && prepared.config.api.specPath === undefined) {
    throw new UsageError('api.enabled is true but api.specPath is not configured');
  }

  const responsive =
    responsiveEnabled
      ? {
          viewports: selectViewports(
            prepared.config.viewports,
            options.viewports ?? prepared.config.responsive.viewports.join(','),
            'responsive viewports',
          ),
          failOnOverflow: prepared.config.responsive.failOnOverflow,
        }
      : undefined;
  const visual = visualEnabled
    ? {
        baselineDir: prepared.config.visual.baselineDir,
        viewports: selectViewports(
          prepared.config.viewports,
          options.viewports ?? prepared.config.visual.viewports.join(','),
          'visual viewports',
        ),
        threshold: prepared.config.visual.threshold,
      }
    : undefined;
  const compatibility = compatibilityEnabled
    ? {
        browsers: selectBrowsers(
          options.browsers ?? prepared.config.compatibility.browsers.join(','),
          '--browsers',
        ),
      }
    : undefined;
  const performance = performanceEnabled
    ? {
        maxPages: prepared.config.performance.maxPages,
        formFactor: prepared.config.performance.formFactor,
        budgets: prepared.config.performance.budgets,
        ...(deps.lighthouseRunner === undefined ? {} : { runner: deps.lighthouseRunner }),
        timeoutMs: 120_000,
      }
    : undefined;

  let integrations: SecurityIntegrationInput[] | undefined;
  if (securityEnabled && prepared.config.security.detectTools) {
    try {
      integrations = await detectSecurityIntegrations(deps);
    } catch (error) {
      deps.io.err(`uwqa: warning: security tool detection failed: ${error instanceof Error ? error.message : String(error)}\n`);
    }
  }
  const security = securityEnabled
    ? {
        passiveOnly: prepared.config.security.passiveOnly,
        maxPages: prepared.config.security.maxPages,
        ...(integrations === undefined ? {} : { integrations }),
      }
    : undefined;
  const api = apiEnabled
    ? {
        specPath: prepared.config.api.specPath as string,
        maxOperations: prepared.config.api.maxOperations,
        timeoutMs: prepared.config.api.timeoutMs,
      }
    : undefined;

  const result = await runAccessibilityAudit({
    projectRoot: prepared.projectRoot,
    outputDir: prepared.outputDir,
    baseUrl: prepared.baseUrl,
    viewport: prepared.viewport,
    crawl: prepared.crawl,
    accessibility: accessibilityEnabled,
    ...(deps.browserProvider === undefined ? {} : { provider: deps.browserProvider }),
    ...(deps.axeBundle === undefined || !accessibilityEnabled ? {} : { axe: deps.axeBundle }),
    ...(responsive === undefined ? {} : { responsive }),
    ...(visual === undefined ? {} : { visual }),
    ...(compatibility === undefined ? {} : { compatibility }),
    ...(performance === undefined ? {} : { performance }),
    ...(security === undefined ? {} : { security }),
    ...(api === undefined ? {} : { api }),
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

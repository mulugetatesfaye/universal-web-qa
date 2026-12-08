import { runAccessibilityAudit } from '@uwqa/runner';
import { ExecutionError, UsageError, toPosixRelative } from '@uwqa/shared';
import { renderRunSummary } from '../render.js';
import type { CliDependencies } from '../types.js';
import { prepareAuditCommand, type AuditOptions } from './audit-options.js';

export interface ScanOptions extends AuditOptions {
  format?: string | undefined;
}

export async function runScanCommand(deps: CliDependencies, options: ScanOptions): Promise<void> {
  const format = options.format ?? 'text';
  if (format !== 'text' && format !== 'json') {
    throw new UsageError('--format must be "text" or "json"');
  }

  const prepared = await prepareAuditCommand(deps, options);
  const result = await runAccessibilityAudit({
    projectRoot: prepared.projectRoot,
    outputDir: prepared.outputDir,
    baseUrl: prepared.baseUrl,
    viewport: prepared.viewport,
    crawl: prepared.crawl,
    ...(deps.browserProvider === undefined ? {} : { provider: deps.browserProvider }),
    ...(deps.axeBundle === undefined ? {} : { axe: deps.axeBundle }),
  });

  const reportPath = toPosixRelative(prepared.projectRoot, result.reportPath);
  if (format === 'json') {
    deps.io.out(`${JSON.stringify(result.report, null, 2)}\n`);
  } else {
    deps.io.out(renderRunSummary(result.report, reportPath));
  }

  if (result.report.status === 'failed') {
    throw new ExecutionError(`Scan failed: no reachable page was audited. Report: ${reportPath}`);
  }
}

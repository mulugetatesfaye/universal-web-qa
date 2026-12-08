import type { FindingRecord, FindingStore, ProjectProfile, RunReport, ToolStatus } from '@uwqa/schemas';
import type { FindingLifecycleSummary } from '@uwqa/findings';
import { truncateText } from '@uwqa/shared';

export interface RunSummaryExtras {
  lifecycle?: FindingLifecycleSummary;
  findingStorePath?: string;
  reports?: readonly { format: string; path: string }[];
}

export function renderProjectProfile(profile: ProjectProfile): string {
  const lines: string[] = [
    `Project: ${profile.name ?? '(unnamed)'}`,
    `Root: ${profile.root}`,
    `Framework: ${profile.framework.id} (confidence: ${profile.framework.confidence})`,
    `Languages: ${profile.languages.join(', ') || 'none detected'}`,
    `Runtime: ${profile.runtime ?? 'unknown'}`,
    `Package manager: ${profile.packageManager ?? 'unknown'}`,
    `Route hints: ${profile.routeHints.length}${profile.routeInventoryComplete ? '' : ' (incomplete inventory)'}`,
    `Scripts: ${Object.keys(profile.scripts).length}`,
    `Environment variable names: ${profile.envVarNames.length}`,
    `API specs: ${profile.apiSpecs.length}`,
    `CI workflows: ${profile.ciWorkflows.length}`,
    `Test frameworks: ${profile.testFrameworks.join(', ') || 'none detected'}`,
  ];

  if (profile.framework.evidence.length > 0) {
    lines.push(`Framework evidence: ${profile.framework.evidence.join('; ')}`);
  }

  if (profile.routeHints.length > 0) {
    lines.push('', 'Route hints (static heuristics):');
    for (const hint of profile.routeHints.slice(0, 20)) {
      lines.push(`  [${hint.kind}] ${hint.path}`);
    }
    if (profile.routeHints.length > 20) {
      lines.push(`  … ${profile.routeHints.length - 20} more (use --format json)`);
    }
  }

  if (profile.warnings.length > 0) {
    lines.push('', 'Warnings:');
    for (const warning of profile.warnings) lines.push(`  - ${warning}`);
  }

  return `${lines.join('\n')}\n`;
}

export function renderRunSummary(report: RunReport, reportPath: string, extras: RunSummaryExtras = {}): string {
  const { summary, crawl } = report;
  const lines: string[] = [
    `Run: ${report.runId}`,
    `Status: ${report.status}`,
    `Base URL: ${report.baseUrl}`,
    `Viewport: ${report.viewport.label} (${report.viewport.width}x${report.viewport.height})`,
    `Browser: ${report.browser.name} ${report.browser.version}${report.axeCoreVersion === undefined ? '' : `, axe-core ${report.axeCoreVersion}`}`,
    `Pages: ${summary.pages} visited, ${crawl.pagesFailed} failed, ${summary.audited} audited${crawl.limitReached ? ' (crawl limit reached)' : ''}`,
    `Findings: ${summary.findings} (critical ${summary.bySeverity.critical}, high ${summary.bySeverity.high}, medium ${summary.bySeverity.medium}, low ${summary.bySeverity.low}, informational ${summary.bySeverity.informational})`,
    `Evidence: ${report.evidence.length} artifact(s)`,
    `Report: ${reportPath}`,
  ];

  if (report.performance !== undefined) {
    const unavailable =
      report.performance.unavailableReason === undefined ? '' : ` — ${report.performance.unavailableReason}`;
    lines.push(
      `Performance: Lighthouse ${report.performance.status} (${report.performance.formFactor}, ${report.performance.pages.length} page(s))${unavailable}`,
    );
  }
  if (report.responsive !== undefined) {
    lines.push(
      `Responsive: ${report.responsive.pages.length} check(s) across ${report.responsive.viewports.map((viewport) => viewport.label).join(', ')}, ${report.responsive.overflowPages} overflowing`,
    );
  }
  if (report.visual !== undefined) {
    lines.push(
      `Visual: ${report.visual.matched} matched, ${report.visual.mismatched} mismatched, ${report.visual.missing} missing baseline(s), ${report.visual.errors} error(s)`,
    );
  }
  if (report.compatibility !== undefined) {
    lines.push(
      `Compatibility: ${report.compatibility.browsers.map((browser) => `${browser.name} ${browser.status}`).join(', ')}`,
    );
  }
  if (report.security !== undefined) {
    const available = report.security.integrations.filter((tool) => tool.available).length;
    lines.push(
      `Security: ${report.security.checked} page(s) checked passively, ${report.security.pagesWithIssues} with issues; active scanning not run; ${available} of ${report.security.integrations.length} detection-only tool(s) available`,
    );
  }
  if (report.api !== undefined) {
    lines.push(
      `API: ${report.api.status}, ${report.api.checked} checked (${report.api.passed} passed, ${report.api.failed} failed), ${report.api.skipped} skipped${report.api.unavailableReason === undefined ? '' : ` — ${report.api.unavailableReason}`}`,
    );
  }

  if (extras.lifecycle !== undefined) {
    const lifecycle = extras.lifecycle;
    lines.push(
      `Lifecycle: ${lifecycle.active} active, ${lifecycle.fixedPendingVerification} fixed awaiting verification, ${lifecycle.verified} verified, ${lifecycle.falsePositive} false positive`,
    );
  }
  if (extras.findingStorePath !== undefined) lines.push(`Finding store: ${extras.findingStorePath}`);
  if (extras.reports !== undefined && extras.reports.length > 0) {
    lines.push(`Reports: ${extras.reports.map((entry) => `${entry.format} ${entry.path}`).join(', ')}`);
  }

  if (report.warnings.length > 0) {
    lines.push('', 'Warnings:');
    for (const warning of report.warnings) lines.push(`  - ${warning}`);
  }

  if (summary.audited === 0 && report.findings.length === 0) {
    lines.push('', 'No pages were audited; no quality conclusions can be drawn.');
  } else if (report.findings.length === 0) {
    lines.push('', 'No automated findings were detected by the enabled modules.');
  } else {
    lines.push('', 'Findings (automated checks only):');
    for (const finding of report.findings.slice(0, 20)) {
      const url = finding.url === undefined ? '' : ` — ${finding.url}`;
      lines.push(`  [${finding.severity}] ${finding.title}${url}`);
    }
    if (report.findings.length > 20) {
      lines.push(`  … ${report.findings.length - 20} more (see the JSON report)`);
    }
  }

  return `${lines.join('\n')}\n`;
}

export function renderFindingTable(store: FindingStore): string {
  const headers = ['ID', 'STATUS', 'SEVERITY', 'PRIORITY', 'OCC', 'TITLE', 'URL'];
  const rows = store.findings.map((record) => [
    record.finding.id,
    record.finding.status,
    record.finding.severity,
    record.finding.priority ?? '-',
    String(record.occurrences),
    truncateText(record.finding.title, 60),
    truncateText(record.finding.url ?? '-', 80),
  ]);
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const renderRow = (cells: readonly string[]): string =>
    cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join('  ').trimEnd();

  const separator = widths.map((width) => '-'.repeat(width)).join('  ');
  return `${[renderRow(headers), separator, ...rows.map(renderRow)].join('\n')}\n`;
}

export function renderFindingRecord(record: FindingRecord): string {
  const lines = [
    `Finding: ${record.finding.id}`,
    `Status: ${record.finding.status}`,
    `Severity: ${record.finding.severity}${record.finding.priority === undefined ? '' : ` (${record.finding.priority})`}`,
    `Title: ${record.finding.title}`,
    `Occurrences: ${record.occurrences}`,
    `First seen: ${record.firstSeenAt}`,
    `Last seen: ${record.lastSeenAt}`,
    'History:',
  ];
  for (const entry of record.history.slice(-10)) {
    const from = entry.from === undefined ? '' : `${entry.from} -> `;
    const note = entry.note === undefined ? '' : `: ${entry.note}`;
    lines.push(`  ${entry.at} ${entry.action} ${from}${entry.to} (${entry.actor})${note}`);
  }
  return `${lines.join('\n')}\n`;
}

export function renderToolTable(statuses: readonly ToolStatus[]): string {
  const headers = ['ID', 'STATUS', 'VERSION', 'CATEGORY', 'LICENSE'];
  const rows = statuses.map((status) => [
    status.id,
    status.status,
    status.version ?? '-',
    status.category,
    status.license ?? '-',
  ]);
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const renderRow = (cells: readonly string[]): string =>
    cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join('  ').trimEnd();

  const separator = widths.map((width) => '-'.repeat(width)).join('  ');
  return `${[renderRow(headers), separator, ...rows.map(renderRow)].join('\n')}\n`;
}
